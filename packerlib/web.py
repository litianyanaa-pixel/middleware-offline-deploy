# -*- coding: utf-8 -*-
"""本地 Web 界面: HTTP 服务 / 打包任务管理 / 配置预览接口"""
import json
import os
import platform
import re
import shutil
import subprocess
import tarfile
import tempfile
import threading
import time
import webbrowser
from datetime import datetime
from pathlib import Path

from .catalog import PLUGINS, load_catalog
from .cluster import cluster_materials, gen_cluster_config, gen_cluster_inventory
from .compose import (backup_crons, gen_compose, gen_env, resolve_db,
                      validate_compose_with_docker)
from .manifest import (build_summary_lines, gen_images_txt, gen_manifest_sh,
                       material_snapshot)
from .multinode import gen_nodes, gen_proxysql_conf
import prepare_java   # 顶层导入: 仓库状态需要 java 物料就绪判定(自身无重依赖)
from .builder import (cfg_for_record, gen_pull_script, gen_retag_mirrors_sh,
                      materials_preview, missing_materials, pack,
                      set_material_sources)
from .paths import BASE_DIR, CATALOG_FILE, DIST_DIR, HTML_FILE, LOGOS_JS, log
from .progress import PackProgress
from . import store
from .util import PackError, bash_quote, proxysql_name, tr
from .validate import check_warehouse, validate_config


# ---------------------------------------------------------------- Web 界面

PACK_STATE = {"prog": None}   # 当前打包进度对象


def env_probe():
    """只读探测本机 Docker，给前端引导框用。

    只跑 --version / compose version / info，每条带超时；失败一律当成「不可用」，
    不阻断打包。目标服务器的 Docker 由 deploy.sh 从离线包安装，跟这里无关。
    """
    exe = shutil.which("docker")
    dc = {"found": bool(exe), "path": exe or "", "version": "",
          "compose": False, "daemon": False}

    def _read(args, timeout=4):
        try:
            r = subprocess.run([exe] + args, capture_output=True, text=True,
                               timeout=timeout, encoding="utf-8", errors="replace")
            return (r.stdout or "").strip() if r.returncode == 0 else ""
        except Exception:
            return ""

    if exe:
        ver = _read(["--version"])
        dc["version"] = ver.splitlines()[0] if ver else ""
        dc["compose"] = bool(_read(["compose", "version"]))
        dc["daemon"] = bool(_read(["info", "--format", "{{.ServerVersion}}"], timeout=5))
    return {"platform": platform.system(), "docker": dc}


def proxysql_preview(cfg):
    """预览用 ProxySQL 配置: 每个启用的主从集群一段(带实例名注释); 未启用返回空串"""
    blocks = []
    for s in ("mysql8", "mysql57"):
        if (cfg.get("features") or {}).get("proxysql_" + s):
            blocks.append("# 实例 %s (MySQL %s 主从)\n%s" % (
                proxysql_name(cfg, s), "8.0" if s == "mysql8" else "5.7",
                gen_proxysql_conf(cfg, s)))
    return "\n\n".join(blocks)


def start_pack_async(cfg, catalog, out_dir=None):
    """后台线程打包, 避免大包时 HTTP 请求挂住; 返回是否成功启动
    (out_dir: 产物输出目录, 默认 dist/; MCP 接口透传, Web 界面不传)"""
    prog = PACK_STATE["prog"]
    if prog is not None and prog.running:
        return False
    prog = PackProgress()
    prog.start()   # 线程未 begin() 前先置 running, 避免 /api/progress 短暂返回未运行导致前端误判结束
    PACK_STATE["prog"] = prog

    def worker():
        # 打包记录生命周期入库(存储层自身吞数据库异常, 打包不受影响):
        # 日志经 LoggedProgress 代理随阶段切换落库, /api/progress 轮询仍读原对象。
        # 入库配置先规范化: 快照只含所选服务的端口/密码, 不带表单攒下的全套默认值
        pack_id = store.record_start(cfg_for_record(cfg, catalog))
        rec_prog = store.LoggedProgress(prog, pack_id) if pack_id else prog
        t0 = time.time()
        try:
            result = pack(cfg, catalog, out_dir=out_dir, progress=rec_prog)
            if pack_id:
                store.record_finish(pack_id, result, time.time() - t0)
                # 物料快照: 打包成功后定格「用了仓库里哪些文件」; helper 内部逐段
                # 尽力而为, 这里再兜一层, 绝不因快照影响打包结果本身
                try:
                    store.record_materials(pack_id, material_snapshot(cfg, catalog))
                except Exception as e:
                    log.warning("物料快照失败(不影响打包): %s", e)
        except PackError as e:
            prog.fail(str(e))
            if pack_id:
                store.record_fail(pack_id, str(e), time.time() - t0)
        except Exception as e:
            log.exception("打包线程异常")
            prog.fail("内部错误: %s" % e)
            if pack_id:
                store.record_fail(pack_id, "内部错误: %s" % e, time.time() - t0)

    threading.Thread(target=worker, daemon=True).start()
    return True


def list_bundles(limit=20):
    """dist/ 下已有产物, 按时间倒序"""
    items = []
    if DIST_DIR.is_dir():
        for p in sorted(DIST_DIR.glob("*.tar.gz"), key=lambda x: x.stat().st_mtime, reverse=True)[:limit]:
            sha_file = p.with_suffix(p.suffix + ".sha256")
            sha = ""
            if sha_file.is_file():
                first = sha_file.read_text(encoding="utf-8").split()
                if first:
                    sha = first[0]
            items.append({
                "name": p.name,
                "size_mb": round(p.stat().st_size / 1048576),
                "mtime": datetime.fromtimestamp(p.stat().st_mtime).strftime("%Y-%m-%d %H:%M"),
                "sha256": sha,
            })
    return items


def open_output_folder(sub=None):
    """在系统文件管理器中打开产物目录(dist/), 方便拷贝制品; 打包完成后前端调用。

    只允许打开 dist/ 及其子目录: sub 必须是 dist 内的相对路径(防目录穿越),
    服务器只监听 127.0.0.1 且接口有 token/host 双防护, 但仍不向浏览器暴露任意路径打开能力。
    """
    target = DIST_DIR.resolve()
    if sub:
        sub = str(sub)
        if os.path.isabs(sub) or ".." in Path(sub).parts:
            raise PackError("仅允许打开 dist 目录内的相对路径|only relative paths inside dist/ are allowed")
        target = (DIST_DIR / sub).resolve()
        if target != DIST_DIR and DIST_DIR not in target.parents:
            raise PackError("路径越界: %s|path escapes dist/: %s" % (sub, sub))
    if not target.is_dir():
        raise PackError("目录不存在: %s|directory not found: %s" % (target, target))
    system = platform.system()
    try:
        if system == "Windows":
            os.startfile(str(target))   # noqa: S606 - 打开目录是用户请求的动作, 参数已收敛为 dist 内路径
        elif system == "Darwin":
            subprocess.Popen(["open", str(target)])
        else:
            subprocess.Popen(["xdg-open", str(target)])
    except OSError as e:
        raise PackError("打开目录失败: %s|failed to open folder: %s" % (e, e))
    return {"ok": True, "path": str(target)}


def _fsize_mb(rel):
    try:
        return round((BASE_DIR / rel).stat().st_size / 1048576)
    except OSError:
        return 0


# ---------------------------------------------------------------- 存储接口(打包记录 / 配置模板)

def history_response(qs):
    """GET /api/history 查询参数解析: limit/offset/status/arch/q"""
    def _get(name, dft=""):
        return str((qs.get(name) or [dft])[0] or "").strip() if hasattr(qs, "get") else dft

    def _int(name, dft, lo, hi):
        try:
            return max(lo, min(hi, int(_get(name, dft) or dft)))
        except (TypeError, ValueError):
            return dft
    return store.history(limit=_int("limit", 50, 0, 500), offset=_int("offset", 0, 0, 100000),
                         status=_get("status") or None, arch=_get("arch") or None,
                         q=_get("q") or None)


def history_get_request(qs):
    """GET /api/history/get: 单条记录全文(含脱敏配置快照与物料清单) ?id=N"""
    try:
        rid = int((qs.get("id") or ["0"])[0])
    except (TypeError, ValueError, IndexError):
        raise PackError("无效的记录 id|invalid record id")
    return store.record_get(rid)


def template_save_request(body, catalog):
    """POST /api/templates: 按名称保存/覆盖模板 {name, config, remark}。
    配置先按所选服务规范化(与打包记录快照同口径), 只留涉及到的端口/密码;
    不是合法 dict 或校验不过的半成品配置原样保存 —— 保存不该被校验卡住"""
    cfg = body.get("config")
    if isinstance(cfg, dict):
        cfg = cfg_for_record(cfg, catalog)
    return {"id": store.template_save(body.get("name"), cfg,
                                      body.get("remark") or "")}


def template_get_request(body):
    """POST /api/templates/get: 取模板全文(含配置 JSON) {id}"""
    return store.template_get(body.get("id"))


def template_delete_request(body):
    """POST /api/templates/delete: 删除模板 {id}"""
    store.template_delete(body.get("id"))
    return {"ok": True}


def history_delete_request(body):
    """POST /api/history/delete: 删除一条打包记录(日志级联清除) {id}"""
    store.record_delete(body.get("id"))
    return {"ok": True}


_CATALOG_RESP_CACHE = {"key": None, "resp": None, "at": 0.0}


def catalog_response(catalog, ttl=2.0):
    """目录信息 + 缺料检查 + 物料体积 (含插件集群形态物料)。
    结果做短 TTL 缓存: 全仓扫描(cluster 组件目录递归 glob + 每服务×arch×版本 stat)
    在页面每次刷新时重复执行, 仓库越大越卡; 连续的 catalog/preview 请求 2s 内只扫一次,
    外部手工放料最多延迟 2s 可见; versions.json 被换源接口改写时 mtime 变化立即失效。"""
    try:
        gen_key = CATALOG_FILE.stat().st_mtime_ns
    except OSError:
        gen_key = 0
    key = (id(catalog), gen_key)
    now = time.monotonic()
    if _CATALOG_RESP_CACHE["key"] == key and (ttl <= 0 or now - _CATALOG_RESP_CACHE["at"] < ttl):
        return _CATALOG_RESP_CACHE["resp"]
    resp = _catalog_response_scan(catalog)
    _CATALOG_RESP_CACHE.update(key=key, resp=resp, at=now)
    return resp


def _catalog_response_scan(catalog):
    """catalog_response 的实际扫描逻辑(无缓存)"""
    present = {}
    sizes = {"docker": {}, "compose": {}, "images": {}, "cluster": {}}
    for arch in ("amd64", "arm64"):
        present["docker_" + arch] = (BASE_DIR / catalog["docker"]["packages"][arch]).is_file()
        present["compose_" + arch] = (BASE_DIR / catalog["compose"]["packages"][arch]).is_file()
        sizes["docker"][arch] = _fsize_mb(catalog["docker"]["packages"][arch])
        sizes["compose"][arch] = _fsize_mb(catalog["compose"]["packages"][arch])
        for s, meta in catalog["services"].items():
            for a, rel in meta["images"].items():
                present["img_%s_%s" % (s, a)] = (BASE_DIR / rel).is_file()
                sizes["images"].setdefault(s, {})[a] = _fsize_mb(rel)
            # 多版本服务: 每个可选版本的物料状态与体积(卡片按所选版本取数)
            for ver, vmeta in (meta.get("versions") or {}).items():
                for a, rel in (vmeta.get("images") or {}).items():
                    present["img_%s_%s_%s" % (s, ver, a)] = (BASE_DIR / rel).is_file()
                    sizes.setdefault("images_ver", {}).setdefault(s, {}).setdefault(ver, {})[a] = _fsize_mb(rel)
    services = {}
    for s, meta in catalog["services"].items():
        mod = PLUGINS.get(s)
        cl = getattr(mod, "CLUSTER", None) if mod else None
        if cl and cl.get("images"):
            meta = dict(meta)
            meta["cluster"] = cl
            services[s] = meta
            for a, rel in cl["images"].items():
                present["img_%s_cluster_%s" % (s, a)] = (BASE_DIR / rel).is_file()
                sizes["cluster"].setdefault(s, {})[a] = _fsize_mb(rel)
        else:
            services[s] = meta
    # ---- K8s 集群物料状态(kk / artifact / cache 组件 / OS 包) ----
    ccat = catalog.get("cluster") or {}
    if ccat:
        sizes["cluster_k8s"] = {}
        for arch in ("amd64", "arm64"):
            kk_rel = (ccat.get("kk") or {}).get("binaries", {}).get(arch)
            present["cluster_kk_" + arch] = bool(kk_rel) and (BASE_DIR / kk_rel).is_file()
            art_size = 0
            for ver in (ccat.get("versions") or {}):
                fname = ccat["artifact"]["filename_pattern"].format(kube_version=ver, arch=arch)
                rel = "%s/%s" % (ccat["artifact"]["warehouse_dir"], fname)
                present["cluster_artifact_%s_%s" % (ver, arch)] = (BASE_DIR / rel).is_file()
                if ver == max(ccat.get("versions") or {}):
                    art_size = _fsize_mb(rel)
            sizes["cluster_k8s"][arch] = art_size if art_size else _fsize_mb(kk_rel) if kk_rel else 0
        # cache 组件就绪状态(按版本聚合, 页面卡片状态点用); 集群当前仅开放 amd64
        for ver, vmeta in (ccat.get("versions") or {}).items():
            comps = vmeta.get("components") or {}
            all_ok = True
            for _key, comp in comps.items():
                wdir_rel = comp.get("warehouse_dir")
                if not wdir_rel:
                    continue
                wdir = BASE_DIR / wdir_rel.format(arch="amd64")
                if not (wdir.is_dir() and any(
                        f for f in wdir.glob("**/*")
                        if f.is_file() and not re.search(r"\.(p\d+|part\d*|tmp)$", f.name))):
                    all_ok = False
            present["cluster_cache_ready_%s" % ver] = all_ok
            # 纯离线镜像包就绪状态(值为已收集的 CNI 列表, 页面按选中 CNI 精确校验);
            # CNI 段 = 文件名剥掉 k8s-<ver>- 前缀与 -amd64-images.tar 后缀(不依赖 CNI 名无短横线)
            img_dir = BASE_DIR / "warehouse" / "cluster" / "images"
            cnis = []
            if img_dir.is_dir():
                prefix, suffix = "k8s-%s-" % ver.lstrip("v"), "-amd64-images.tar"
                cnis = sorted(t.name[len(prefix):-len(suffix)]
                              for t in img_dir.glob("*%s" % suffix) if t.name.startswith(prefix))
            present["cluster_images_%s_amd64" % ver] = cnis
        # OS 依赖包就绪状态(按发行版×amd64; arm64 暂不开放集群)
        for distro in (ccat.get("distros") or {}):
            d_dir = BASE_DIR / ccat["os_packages_dir"].format(distro=distro, arch="amd64")
            present["cluster_os_%s" % distro] = d_dir.is_dir() and any(d_dir.iterdir())
        # Java 运行时(Temurin JDK)物料就绪状态: 已 resolve 且 tar 在仓库
        for major in (catalog.get("java") or {}).get("majors") or []:
            for arch in ("amd64", "arm64"):
                meta = prepare_java.resolved_of(catalog, str(major), arch)
                present["java_%s_%s" % (major, arch)] = bool(meta) and (
                    prepare_java.java_dir(arch) / meta["filename"]).is_file()
    # java 字段必须随响应下发: 前端 Java 版本选择读 CATALOG.java.majors, 缺失时永远走
    # 硬编码 ['8','17','21'] 兜底, versions.json 增删 majors 后本地 UI 不反映(静态演示站反而对)
    return {"services": services, "secrets": catalog["secrets"],
            "cluster": ccat, "java": catalog.get("java") or {},
            "defaults": catalog["defaults"], "files_present": present, "sizes": sizes,
            "suites": catalog.get("suites", [])}


def make_handler(catalog, token="", port=8765):
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            log.debug("%s %s", self.address_string(), fmt % args)

        def _guard_host(self):
            """DNS rebinding 防护: Host 必须是本机回环(rebinding 攻击的 Host 是恶意域名)"""
            host = (self.headers.get("Host") or "").lower()
            ok = host.rstrip(":") in ("127.0.0.1:%d" % port, "localhost:%d" % port,
                                      "[::1]:%d" % port, "127.0.0.1", "localhost", "[::1]")
            if not ok:
                self._send_json({"error": "forbidden host"}, 403)
            return ok

        def _guard_token(self):
            """drive-by 防护: 跨站简单请求带不了自定义头(强制 CORS 预检且预检必败),
            校验由页面注入的一次性 token, 挡住恶意网页调本地打包 API"""
            if not token or (self.headers.get("X-Packer-Token") or "") != token:
                self._send_json({"error": "forbidden"}, 403)
                return False
            return True

        def _send_json(self, obj, code=200):
            data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _read_body(self):
            ctype = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
            if ctype and ctype != "application/json":
                raise PackError("不支持的 Content-Type: %s (需 application/json)" % ctype)
            length = int(self.headers.get("Content-Length", 0) or 0)
            if length <= 0:
                return {}
            raw = self.rfile.read(length)
            return json.loads(raw.decode("utf-8"))

        def do_GET(self):
            if not self._guard_host():
                return
            if self.path in ("/", "/index.html"):
                html = HTML_FILE.read_bytes()
                inject = b'<script>window.PACKER_TOKEN="%s"</script>' % token.encode()
                if b"<head>" in html:
                    html = html.replace(b"<head>", b"<head>" + inject, 1)
                else:
                    html = inject + b"\n" + html
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(html)))
                self.end_headers()
                self.wfile.write(html)
            elif self.path == "/api/catalog":
                self._send_json(catalog_response(catalog))
            elif self.path == "/api/env":
                self._send_json(env_probe())
            elif self.path == "/logos.js":
                data = LOGOS_JS.read_bytes() if LOGOS_JS.is_file() else b"const LOGOS={};"
                self.send_response(200)
                self.send_header("Content-Type", "application/javascript; charset=utf-8")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            elif self.path == "/versions.js":
                # build_webui.py 生成的静态演示目录(页面在 file:// 下打开时的兜底数据源)
                vjs = BASE_DIR / "versions.js"
                data = vjs.read_bytes() if vjs.is_file() else b"window.PACKER_VERSIONS={};\n"
                self.send_response(200)
                self.send_header("Content-Type", "application/javascript; charset=utf-8")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            elif self.path == "/api/progress":
                prog = PACK_STATE["prog"]
                self._send_json(prog.snapshot() if prog else {"running": False})
            elif self.path == "/api/bundles":
                self._send_json({"bundles": list_bundles()})
            elif self.path.startswith("/api/history/get"):
                from urllib.parse import urlparse, parse_qs
                self._send_json(history_get_request(parse_qs(urlparse(self.path).query)))
            elif self.path.startswith("/api/history"):
                from urllib.parse import urlparse, parse_qs
                self._send_json(history_response(parse_qs(urlparse(self.path).query)))
            elif self.path == "/api/templates":
                self._send_json({"templates": store.template_list()})
            elif self.path.startswith("/api/pull_script"):
                from urllib.parse import urlparse, parse_qs
                q = parse_qs(urlparse(self.path).query)
                a = (q.get("arch") or ["both"])[0]
                archs = (a,) if a in ("amd64", "arm64") else ("amd64", "arm64")
                script, items = gen_pull_script(catalog, archs)
                if not items:
                    self._send_json({"ok": True, "missing": 0,
                                     "message": "物料仓库无缺失, 无需补料|No missing materials"})
                else:
                    data = script.encode("utf-8")
                    self.send_response(200)
                    self.send_header("Content-Type", "text/x-shellscript; charset=utf-8")
                    self.send_header("Content-Disposition", 'attachment; filename="pull_missing_images.sh"')
                    self.send_header("Content-Length", str(len(data)))
                    self.end_headers()
                    self.wfile.write(data)
            else:
                self._send_json({"error": "not found"}, 404)

        def do_POST(self):
            if not self._guard_host() or not self._guard_token():
                return
            try:
                cfg = self._read_body()
                if self.path == "/api/preview":
                    cfg2, warns = validate_config(dict(cfg), catalog)
                    _mw_miss = check_warehouse(cfg2, catalog)
                    if _mw_miss:
                        warns = warns + ["物料缺失(打包时缺失镜像将自动拉取, 需打包机 Docker 可用): "
                                         + ", ".join(_mw_miss)
                                         + "|Missing materials (missing image tars auto-pull at pack time, Docker required): "
                                         + ", ".join(_mw_miss)]
                    compose = gen_compose(cfg2, catalog) if cfg2["services"] else ""
                    env = gen_env(cfg2, catalog) if cfg2["services"] else ""
                    _nodes = gen_nodes(cfg2, catalog)
                    _cl_inv = gen_cluster_inventory(cfg2) if (cfg2.get("cluster") or {}).get("enabled") else ""
                    _cl_cfg = gen_cluster_config(cfg2, catalog) if (cfg2.get("cluster") or {}).get("enabled") else ""
                    _cl_warns = []
                    if (cfg2.get("cluster") or {}).get("enabled"):
                        _miss, _items = cluster_materials(cfg2, catalog)
                        if _miss:
                            auto_ok = any(("二进制缓存" in m) or ("缺 kubeadm" in m) or ("缺 kubelet" in m) or ("缺 kubectl" in m) for m in _miss)
                            for m in _miss:
                                _cl_warns.append("集群物料缺失: " + m)
                            if auto_ok:
                                _cl_warns.append("缺失的二进制组件将在点击「开始打包」时自动从国内可达源下载"
                                                 "(dl.k8s.io / 华为云镜像 / GitHub 镜像), 请保持打包机网络可用"
                                                 "|Missing binaries will be auto-downloaded when packing starts")
                    _summary = build_summary_lines(cfg2, catalog)
                    self._send_json({
                        "compose": compose,
                        "env": env,
                        "cluster_inventory": _cl_inv,
                        "cluster_config": _cl_cfg,
                        "manifest": gen_manifest_sh(cfg2, catalog,
                                                    resolve_db(cfg2)[1],
                                                    _summary, nodes=_nodes),
                        "summary_lines": _summary,
                        "images": [i[0] for i in gen_images_txt(cfg2, catalog)],
                        "nodes": [{"name": n["name"], "ip": n["server"]["ip"],
                                   "user": n["server"]["user"], "ssh": n["server"]["ssh"],
                                   "auth": "password" if n["server"].get("password") else "key",
                                   "roles": n["roles"],
                                   "images": [i[0] for i in n["images"]]} for n in _nodes],
                        "proxysql_conf": proxysql_preview(cfg2),
                        "backup_crons": ["%s %s" % (cron, eng) for eng, cron in backup_crons(cfg2.get("backup") or {})],
                        "materials": materials_preview(cfg2, catalog, _nodes),
                        "warnings": warns + _cl_warns + (validate_compose_with_docker(compose, env) if compose else []),
                    })
                elif self.path == "/api/pack":
                    # 先做纯校验, 通过后再交给后台线程
                    validate_config(dict(cfg), catalog)
                    if not start_pack_async(cfg, catalog):
                        self._send_json({"error": "已有打包任务正在进行中"}, 409)
                    else:
                        self._send_json({"started": True})
                elif self.path == "/api/material_sources":
                    # 预览页行内换源: 校验并写回 versions.json, 下次打包/预览即生效
                    self._send_json(set_material_sources(str(cfg.get("scope") or ""),
                                                         str(cfg.get("key") or ""),
                                                         cfg.get("sources")))
                elif self.path == "/api/cancel":
                    prog = PACK_STATE["prog"]
                    if prog is not None and prog.running:
                        prog.cancel()
                        self._send_json({"cancelled": True})
                    else:
                        self._send_json({"error": "当前没有进行中的打包任务"}, 400)
                elif self.path == "/api/open_folder":
                    # 打包完成/历史产物: 在系统文件管理器中打开 dist/ 目录
                    sub = cfg.get("path") if isinstance(cfg, dict) else None
                    self._send_json(open_output_folder(sub))
                elif self.path == "/api/templates":
                    self._send_json(template_save_request(cfg, catalog))
                elif self.path == "/api/templates/get":
                    self._send_json(template_get_request(cfg))
                elif self.path == "/api/templates/delete":
                    self._send_json(template_delete_request(cfg))
                elif self.path == "/api/history/delete":
                    self._send_json(history_delete_request(cfg))
                else:
                    self._send_json({"error": "not found"}, 404)
            except PackError as e:
                self._send_json({"error": str(e)}, 400)
            except Exception as e:
                log.exception("接口异常")
                self._send_json({"error": "服务器内部错误: %s" % e}, 500)

    return Handler, ThreadingHTTPServer


def run_web(port, no_browser=False):
    import secrets
    token = secrets.token_hex(16)   # 每次启动重新生成, 经页面注入给前端 API 调用
    catalog = load_catalog()
    handler_cls, server_cls = make_handler(catalog, token, port)
    httpd = server_cls(("127.0.0.1", port), handler_cls)
    url = "http://127.0.0.1:%d" % port
    log.info("打包器已启动: %s  (Ctrl+C 退出)", url)
    if not no_browser:
        threading.Timer(0.5, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        log.info("已退出")
