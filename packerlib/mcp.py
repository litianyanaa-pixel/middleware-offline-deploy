# -*- coding: utf-8 -*-
"""MCP stdio 服务端: 把打包器暴露为 MCP 工具, 供本机数字员工(Agent 客户端)调用

协议: Model Context Protocol stdio 传输 —— JSON-RPC 2.0, 每条消息一行 UTF-8 JSON,
stdin/stdout 专用协议通道(日志一律走 stderr), 纯标准库, 不监听任何端口。

用法:
  python mcp_server.py                    # MCP stdio 服务(供 Agent 客户端以子进程拉起)
  python mcp_server.py --log-file mcp.log # 附加日志文件(日志不进 stdout, 不污染协议)

工具链路(与 Web 界面同一套打包内核):
  list_services 查可用中间件 -> get_example_config 拿配置模板 -> preview_pack 校验
  -> start_pack 后台打包 -> get_pack_status 轮询 -> list_bundles 查产物
"""
import argparse
import json
import logging
import sys

from .builder import materials_preview
from .cli import EXAMPLE_CONFIG
from .manifest import build_summary_lines, gen_images_txt
from .multinode import gen_nodes
from .paths import DIST_DIR, log
from .util import PackError, tr
from .validate import check_warehouse, validate_config
from . import web


# ---------------------------------------------------------------- 协议常量

# 支持的 MCP 协议版本(新->旧); initialize 时回显客户端请求的版本, 都不认识则回最新
MCP_PROTOCOL_VERSIONS = ("2025-06-18", "2025-03-26", "2024-11-05")

SERVER_INFO = {
    "name": "middleware-offline-packer",
    "title": "中间件离线包打包器",
    "version": "1.0.0",
}

INSTRUCTIONS = (
    "中间件离线包打包器: 在打包机本地把选定的中间件打成免交互离线部署包"
    "(tar.gz, 服务器解压后 ./deploy.sh 一条命令完成部署)。"
    "典型流程: 1) list_services 查看可打包的中间件与物料就绪状态; "
    "2) get_example_config 获取配置模板; "
    "3) preview_pack 校验配置、查看缺料与部署摘要; "
    "4) start_pack 启动打包(后台执行, 同一时刻只能有一个任务); "
    "5) 轮询 get_pack_status 直到结束, 从 result.path 取产物路径(含 sha256 与体积); "
    "6) list_bundles 查看历史产物。"
)


# ---------------------------------------------------------------- 工具入参 schema

_CONFIG_DESC = ("打包配置对象, 结构同 example-config.json: project(项目名, 小写字母开头 2-41 位)"
                "/arch(amd64|arm64)/services(中间件 key 列表, 见 list_services)"
                "/ports(端口覆盖)/secrets(密码覆盖)/deploy_dir/docker_data_root"
                "/backup(备份策略)/db(nacos、xxljob 数据库来源)/java/K8s cluster 等; "
                "未提供的键取默认值, 密码默认 Change_Me_123 建议覆盖")

_NO_ARGS_SCHEMA = {"type": "object", "properties": {}, "additionalProperties": True}


def build_tool_specs():
    """tools/list 的工具描述(每次新建, 防调用方改坏共享结构)"""
    return [
        {
            "name": "list_services",
            "title": "查询可打包的中间件",
            "description": "列出服务目录: 每个中间件的 key/名称/支持架构/端口定义/可选版本/依赖关系, "
                           "物料(镜像 tar)在仓库的就绪状态 materials_ready, 需要设置的密钥定义 secrets, "
                           "常用组合 suites 与默认目录 defaults。开始组装打包配置前先调这个。",
            "inputSchema": _NO_ARGS_SCHEMA,
            "annotations": {"readOnlyHint": True},
        },
        {
            "name": "get_example_config",
            "title": "获取配置模板",
            "description": "返回一份可直接修改的打包配置模板 JSON(get_example_config 不需要参数), "
                           "照着改 services/ports/secrets 即可作为 start_pack 的 config 传入。",
            "inputSchema": _NO_ARGS_SCHEMA,
            "annotations": {"readOnlyHint": True},
        },
        {
            "name": "preview_pack",
            "title": "校验打包配置",
            "description": "校验打包配置并做物料齐套检查, 不打包。返回: warnings(配置告警), "
                           "missing_materials(缺失物料清单, 缺失镜像打包时会自动 docker pull 补齐, 需打包机 Docker 可用), "
                           "summary_lines(部署摘要), materials(物料缓存命中统计), images(镜像清单)。"
                           "建议 start_pack 之前先调一遍。",
            "inputSchema": {
                "type": "object",
                "properties": {"config": {"type": "object", "description": _CONFIG_DESC,
                                          "additionalProperties": True}},
                "required": ["config"],
            },
            "annotations": {"readOnlyHint": True},
        },
        {
            "name": "start_pack",
            "title": "启动打包",
            "description": "校验通过后在后台线程开始打包(产物写入 dist/), 立即返回, "
                           "之后用 get_pack_status 轮询直到 running=false。同一时刻只能有一个打包任务, "
                           "占用中会报错; 缺失镜像会自动拉取(需打包机 Docker 可用), 打包耗时通常数分钟。",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "config": {"type": "object", "description": _CONFIG_DESC,
                               "additionalProperties": True},
                    "out_dir": {"type": "string",
                                "description": "产物输出目录(可选, 默认 dist/)"},
                },
                "required": ["config"],
            },
        },
        {
            "name": "get_pack_status",
            "title": "查询打包进度",
            "description": "查询当前/最近一次打包任务的进度: stage 阶段, percent 百分比, speed 速度(MB/s), "
                           "elapsed 已耗时秒, eta 预计剩余秒; 结束后 result 含产物 path/name/size_mb/sha256/"
                           "images/warnings(成功)或 error(失败)。轮询建议间隔 3-5 秒。",
            "inputSchema": _NO_ARGS_SCHEMA,
            "annotations": {"readOnlyHint": True},
        },
        {
            "name": "cancel_pack",
            "title": "取消打包",
            "description": "取消当前进行中的打包任务。",
            "inputSchema": _NO_ARGS_SCHEMA,
        },
        {
            "name": "list_bundles",
            "title": "查看历史产物",
            "description": "列出 dist/ 下已有的离线包: 名称/大小/时间/sha256/绝对路径。",
            "inputSchema": {
                "type": "object",
                "properties": {"limit": {"type": "integer",
                                         "description": "最多返回条数, 默认 20"}},
            },
            "annotations": {"readOnlyHint": True},
        },
    ]


# ---------------------------------------------------------------- 工具实现

class MCPServer:
    """MCP 协议核心: handle() 处理单条消息返回响应 dict(通知返回 None), 与传输解耦便于测试"""

    def __init__(self, catalog=None, lang="zh"):
        self.lang = lang if lang in ("zh", "en") else "zh"
        self.catalog = catalog if catalog is not None else _load_catalog_quiet()
        self._started = False   # 已收到 initialized 通知(宽松模式: 未初始化也照常服务)

    # ---- 协议层 ----

    def handle_line(self, line):
        """处理一行 stdin 文本; 解析失败返回 -32700, 其余转 handle()"""
        try:
            msg = json.loads(line)
        except ValueError as e:
            return self._error(None, -32700, "Parse error: %s" % e)
        return self.handle(msg)

    def handle(self, msg):
        """处理一条解码后的 JSON-RPC 消息; 请求返回响应 dict, 通知/客户端响应返回 None"""
        if isinstance(msg, list):   # 批量消息(2025-03-26 及以前允许): 逐条处理后合并
            out = [r for r in (self.handle(m) for m in msg) if r is not None]
            if len(out) > 1:
                return out
            return out[0] if out else None
        if not isinstance(msg, dict):
            return self._error(None, -32600, "Invalid Request: not an object")
        method = msg.get("method")
        has_id = "id" in msg
        if "method" not in msg:
            if has_id:
                return None   # 客户端对服务端请求的响应(本服务端不主动发请求), 忽略
            return self._error(None, -32600, "Invalid Request: missing method")
        if not isinstance(method, str) or not method.strip():
            return self._error(msg["id"] if has_id else None, -32600,
                               "Invalid Request: bad method")
        if not has_id:
            # 通知不回复; 已知通知无副作用, 未知的按规范静默忽略
            if method == "notifications/initialized":
                self._started = True
            return None
        try:
            result = self._dispatch(method, msg.get("params") or {})
            return {"jsonrpc": "2.0", "id": msg["id"], "result": result}
        except _RPCError as e:
            return self._error(msg["id"], e.code, e.message)
        except PackError as e:
            # 业务错误按 MCP 惯例作为工具结果(isError)而非协议错误 —— 数字员工能把
            # 可读文本直接转述给用户
            return {"jsonrpc": "2.0", "id": msg["id"], "result": self._error_result(str(e))}
        except Exception as e:   # noqa: BLE001 - 兜底: 打包线程外的任何异常都不能砸掉协议循环
            log.exception("MCP 请求处理异常: %s", method)
            return {"jsonrpc": "2.0", "id": msg["id"],
                    "result": self._error_result("内部错误: %s|internal error: %s" % (e, e))}

    def _dispatch(self, method, params):
        if method == "initialize":
            client_ver = str(params.get("protocolVersion") or "")
            ver = client_ver if client_ver in MCP_PROTOCOL_VERSIONS else MCP_PROTOCOL_VERSIONS[0]
            return {"protocolVersion": ver, "capabilities": {"tools": {"listChanged": False}},
                    "serverInfo": SERVER_INFO, "instructions": INSTRUCTIONS}
        if method == "ping":
            return {}
        if method == "tools/list":
            return {"tools": build_tool_specs()}
        if method == "tools/call":
            name = params.get("name")
            args = params.get("arguments")
            if not name or not isinstance(name, str):
                raise _RPCError(-32602, "Invalid params: missing tool name")
            if args is None:
                args = {}
            if not isinstance(args, dict):
                raise _RPCError(-32602, "Invalid params: arguments must be an object")
            if name not in _TOOL_HANDLERS:
                raise _RPCError(-32602, "未知工具: %s|unknown tool: %s" % (name, name))
            data = _TOOL_HANDLERS[name](self, args)
            text = json.dumps(data, ensure_ascii=False, indent=2)
            return {"content": [{"type": "text", "text": text}], "isError": False}
        raise _RPCError(-32601, "Method not found: %s" % method)

    def _error(self, _id, code, message):
        return {"jsonrpc": "2.0", "id": _id, "error": {"code": code, "message": message}}

    def _error_result(self, text):
        return {"content": [{"type": "text", "text": tr(text, self.lang)}], "isError": True}

    # ---- 工具层 ----

    def _lang_of(self, cfg):
        return cfg.get("lang") if cfg.get("lang") in ("zh", "en") else self.lang

    def tool_list_services(self, _args):
        resp = web.catalog_response(self.catalog)
        # 给数字员工的精简就绪视图: 每服务×架构的镜像 tar 是否已在仓库
        ready = {}
        for s in resp["services"]:
            ready[s] = {a: bool(resp["files_present"].get("img_%s_%s" % (s, a)))
                        for a in ("amd64", "arm64")}
        resp["materials_ready"] = ready
        resp["docker_compose_packages"] = {
            "docker_%s" % a: bool(resp["files_present"].get("docker_" + a))
            for a in ("amd64", "arm64")}
        resp["docker_compose_packages"].update({
            "compose_%s" % a: bool(resp["files_present"].get("compose_" + a))
            for a in ("amd64", "arm64")})
        return resp

    def tool_get_example_config(self, _args):
        return {"config": EXAMPLE_CONFIG,
                "notes": "services 取值见 list_services; ports/secrets 只需覆盖想改的键; "
                         "nacos/xxljob 选择 db 来源(local=用本次部署的 MySQL)。"}

    def _cfg_arg(self, args):
        cfg = args.get("config")
        if not isinstance(cfg, dict):
            raise PackError("缺少 config 对象(结构见 get_example_config)"
                            "|missing config object (see get_example_config)")
        return cfg

    def tool_preview_pack(self, args):
        cfg = self._cfg_arg(args)
        lang = self._lang_of(cfg)
        cfg2, warns = validate_config(dict(cfg), self.catalog)
        missing = check_warehouse(cfg2, self.catalog)
        if missing:
            warns.append("物料缺失(打包时缺失镜像将自动拉取, 需打包机 Docker 可用): %s"
                         "|Missing materials (missing image tars auto-pull at pack time, "
                         "Docker required): %s" % (", ".join(missing), ", ".join(missing)))
        _nodes = gen_nodes(cfg2, self.catalog)
        mat = materials_preview(cfg2, self.catalog, _nodes)
        return {
            "ok": True,
            "warnings": [tr(w, lang) for w in warns],
            "missing_materials": missing,
            "summary_lines": [tr(s, lang) for s in build_summary_lines(cfg2, self.catalog)],
            "materials": {"cached_n": mat["cached_n"], "total": mat["total"],
                          "rows": mat["rows"]},
            "images": [short for _fn, _rel, short in gen_images_txt(cfg2, self.catalog)],
        }

    def tool_start_pack(self, args):
        cfg = self._cfg_arg(args)
        out_dir = str(args.get("out_dir") or "").strip() or None
        # 先做纯校验(与 Web /api/pack 同口径), 通过后再交给后台线程
        validate_config(dict(cfg), self.catalog)
        if not web.start_pack_async(cfg, self.catalog, out_dir=out_dir):
            raise PackError("已有打包任务正在进行中, 请先用 get_pack_status 查看进度"
                            "|a pack job is already running; check get_pack_status first")
        return {"started": True,
                "hint": "打包在后台执行, 请轮询 get_pack_status 直到 running=false; "
                        "缺失镜像会自动拉取, 打包耗时通常数分钟。"}

    def tool_get_pack_status(self, _args):
        prog = web.PACK_STATE["prog"]
        snap = prog.snapshot() if prog is not None else {"running": False}
        result = snap.get("result")
        if result:
            snap["done"] = True
            result["warnings"] = [tr(w, self.lang) for w in (result.get("warnings") or [])]
            snap["hint"] = ("产物已生成: %s (%s MB)。传输到服务器后: tar -xzf %s && cd %s && ./deploy.sh"
                            "(多机包自动分发安装 nodes/ 各节点, 未免密节点会提示输入一次 SSH 密码)"
                            % (result.get("path"), result.get("size_mb"),
                               result.get("name") or "<包名>.tar.gz",
                               result.get("name") or "<包名>"))
        elif not snap.get("running") and not snap.get("error"):
            snap["note"] = "当前没有打包任务(尚未启动或服务刚重启)"
        return snap

    def tool_cancel_pack(self, _args):
        prog = web.PACK_STATE["prog"]
        if prog is not None and prog.running:
            prog.cancel()
            return {"cancelled": True}
        raise PackError("当前没有进行中的打包任务|no running pack job")

    def tool_list_bundles(self, args):
        try:
            limit = int(args.get("limit") or 20)
        except (TypeError, ValueError):
            limit = 20
        limit = max(1, min(limit, 200))
        items = web.list_bundles(limit)
        for it in items:
            it["path"] = str(DIST_DIR / it["name"])
        return {"dist_dir": str(DIST_DIR), "bundles": items}


_TOOL_HANDLERS = {
    "list_services": MCPServer.tool_list_services,
    "get_example_config": MCPServer.tool_get_example_config,
    "preview_pack": MCPServer.tool_preview_pack,
    "start_pack": MCPServer.tool_start_pack,
    "get_pack_status": MCPServer.tool_get_pack_status,
    "cancel_pack": MCPServer.tool_cancel_pack,
    "list_bundles": MCPServer.tool_list_bundles,
}


class _RPCError(Exception):
    """协议层错误(带 JSON-RPC 错误码)"""

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code
        self.message = message


def _load_catalog_quiet():
    """load_catalog 对加载失败的插件只 log.error, 这里再兜一层: 启动失败要说明白原因"""
    try:
        return web.load_catalog()
    except Exception as e:
        log.exception("服务目录加载失败")
        raise PackError("服务目录加载失败(versions.json 或 plugins/ 异常): %s|"
                        "failed to load catalog: %s" % (e, e))


# ---------------------------------------------------------------- stdio 主循环

def run_stdio(server):
    """stdio 传输循环: 每行一条 JSON-RPC 消息, 响应写回一行; EOF 优雅退出"""
    # MCP stdio 规范要求 UTF-8; Windows 管道默认跟随本地代码页(GBK), 必须显式指定。
    # pytest 捕获流等无 reconfigure 的场景按原样使用(测试内已是 UTF-8 环境)。
    for stream, kw in ((sys.stdin, {"encoding": "utf-8", "errors": "replace"}),
                       (sys.stdout, {"encoding": "utf-8", "newline": "\n"}),
                       (sys.stderr, {"encoding": "utf-8", "errors": "replace"})):
        try:
            stream.reconfigure(**kw)
        except (AttributeError, ValueError):
            pass
    log.info("MCP 服务已启动(stdio), 等待客户端指令")
    for line in iter(sys.stdin.readline, ""):
        if not line.strip():
            continue
        resp = server.handle_line(line)
        if resp is not None:
            sys.stdout.write(json.dumps(resp, ensure_ascii=False) + "\n")
            sys.stdout.flush()
    log.info("stdin 已关闭, MCP 服务退出")


def main():
    parser = argparse.ArgumentParser(
        description="中间件离线包 MCP 服务端(stdio)|Middleware offline bundle packer MCP server (stdio)")
    parser.add_argument("--lang", default="zh", choices=("zh", "en"),
                        help="工具返回消息的语言|Message language for tool results")
    parser.add_argument("--log-file", default=None, help="日志文件路径|Log file path")
    args = parser.parse_args()

    # 协议走 stdout, 日志只能进 stderr/文件, 绝不能混
    handlers = [logging.StreamHandler(sys.stderr)]
    if args.log_file:
        handlers.append(logging.FileHandler(args.log_file, encoding="utf-8"))
    logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s",
                        handlers=handlers)
    try:
        run_stdio(MCPServer(lang=args.lang))
        return 0
    except KeyboardInterrupt:
        log.info("已退出")
        return 0
    except PackError as e:
        log.error("%s", tr(str(e), args.lang))
        return 1
    except Exception:
        log.exception("失败")
        return 1


if __name__ == "__main__":
    sys.exit(main())
