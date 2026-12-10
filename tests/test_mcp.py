# -*- coding: utf-8 -*-
"""MCP stdio 服务端测试 (packerlib/mcp.py): 协议层 + 工具层 + 子进程端到端。

运行: python -m pytest tests/test_mcp.py -v
协议与工具层直调 MCPServer.handle()(不起进程, 沿用 test_store 直调处理函数的惯例);
另有一条子进程 stdio 端到端。无需 Docker / 仓库物料(monkeypatch 跳过物料检查),
打包用 stub, 不真打包; 打包记录走临时库, 不碰仓库 mw_packer.db。
"""
import json
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from packerlib import store  # noqa: E402
from packerlib.catalog import load_catalog  # noqa: E402
from packerlib import mcp as packer_mcp  # noqa: E402
from packerlib.mcp import MCPServer, build_tool_specs  # noqa: E402
from packerlib import web as packer_web  # noqa: E402


@pytest.fixture(autouse=True)
def tmp_db(tmp_path, monkeypatch):
    """打包记录写临时库(与 test_store 同口径), 用例结束恢复默认路径"""
    orig = store.DB_PATH
    store.set_db_path(tmp_path / "mcp_test.db")
    monkeypatch.setattr(store, "DIST_DIR", tmp_path / "dist")
    yield
    store.set_db_path(orig)


@pytest.fixture(autouse=True)
def _no_warehouse_check(monkeypatch):
    """跳过物料存在性检查(与 test_packer 同口径); 补丁打到使用方 packerlib.mcp"""
    monkeypatch.setattr("packerlib.mcp.check_warehouse", lambda cfg, catalog: [])


@pytest.fixture(autouse=True)
def _reset_pack_state():
    """打包任务是进程级单例(web.PACK_STATE), 用例结束先等后台打包线程退出再清场;
    否则僵尸线程会在下一个用例的临时库路径上继续读写(store 建表标记是全局的,
    跨线程切换库路径时未初始化的新文件会被误判为已建表)"""
    yield
    prog = packer_web.PACK_STATE["prog"]
    deadline = time.time() + 10
    while prog is not None and prog.running and time.time() < deadline:
        time.sleep(0.05)
    packer_web.PACK_STATE["prog"] = None


@pytest.fixture(scope="module")
def catalog():
    return load_catalog()


@pytest.fixture()
def server(catalog):
    return MCPServer(catalog=catalog)


def _req(_id, method, params=None):
    return {"jsonrpc": "2.0", "id": _id, "method": method, "params": params or {}}


def _notify(method, params=None):
    return {"jsonrpc": "2.0", "method": method, "params": params or {}}


def _call_tool(server, name, arguments=None):
    """tools/call 快捷方式: 返回 (isError, text, result_dict|None)"""
    resp = server.handle(_req(1, "tools/call", {"name": name, "arguments": arguments or {}}))
    assert resp is not None and "result" in resp, resp
    result = resp["result"]
    assert result["content"] and result["content"][0]["type"] == "text"
    return result.get("isError", False), result["content"][0]["text"]


def _tool_data(server, name, arguments=None):
    """tools/call 且断言成功, 返回解析后的 JSON 数据"""
    err, text = _call_tool(server, name, arguments)
    assert not err, text
    return json.loads(text)


def _mini_cfg(**kw):
    cfg = {"project": "demo", "arch": "amd64", "services": ["nginx"]}
    cfg.update(kw)
    return cfg


# ---------------------------------------------------------------- 协议层

def test_initialize_echoes_supported_protocol_version(server):
    resp = server.handle(_req(1, "initialize",
                              {"protocolVersion": "2024-11-05",
                               "capabilities": {}, "clientInfo": {"name": "t", "version": "0"}}))
    assert resp["result"]["protocolVersion"] == "2024-11-05"
    assert resp["result"]["serverInfo"]["name"] == "middleware-offline-packer"
    assert "tools" in resp["result"]["capabilities"]
    assert "list_services" in resp["result"]["instructions"]


def test_initialize_unknown_version_falls_back_to_latest(server):
    resp = server.handle(_req(1, "initialize", {"protocolVersion": "1999-01-01"}))
    assert resp["result"]["protocolVersion"] == "2025-06-18"


def test_ping(server):
    resp = server.handle(_req(1, "ping"))
    assert resp["result"] == {}


def test_notification_returns_none(server):
    assert server.handle(_notify("notifications/initialized")) is None
    # 未知通知按规范静默忽略
    assert server.handle(_notify("notifications/whatever")) is None


def test_unknown_method_returns_32601(server):
    resp = server.handle(_req(9, "resources/list"))
    assert resp["error"]["code"] == -32601


def test_parse_error_returns_32700(server):
    resp = server.handle_line("{not json")
    assert resp["error"]["code"] == -32700


def test_invalid_request_and_client_response(server):
    assert server.handle({})["error"]["code"] == -32600
    assert server.handle({"jsonrpc": "2.0", "id": 1, "method": ""})["error"]["code"] == -32600
    # 客户端对服务端请求的响应(带 id 无 method)直接忽略
    assert server.handle({"jsonrpc": "2.0", "id": 1, "result": {}}) is None


def test_batch_messages(server):
    resp = server.handle([_req(1, "ping"), _notify("notifications/initialized"), _req(2, "ping")])
    assert isinstance(resp, list) and [r["id"] for r in resp] == [1, 2]


def test_tools_list_complete(server):
    resp = server.handle(_req(1, "tools/list"))
    names = [t["name"] for t in resp["result"]["tools"]]
    assert names == ["list_services", "get_example_config", "preview_pack",
                     "start_pack", "get_pack_status", "cancel_pack", "list_bundles"]
    for t in resp["result"]["tools"]:
        assert t["description"] and t["inputSchema"]["type"] == "object"
    # build_tool_specs 每次新建, 防调用方改坏共享结构
    build_tool_specs()[0]["name"] = "tampered"
    assert server.handle(_req(2, "tools/list"))["result"]["tools"][0]["name"] == "list_services"


# ---------------------------------------------------------------- 工具层: 只读工具

def test_tool_get_example_config(server):
    err, text = _call_tool(server, "get_example_config")
    assert not err
    data = json.loads(text)
    assert data["config"]["project"] == "demo"
    assert "mysql8" in data["config"]["services"]


def test_tool_list_services(server):
    data = _tool_data(server, "list_services")
    assert "nginx" in data["services"]
    assert data["services"]["nginx"]["supported_arch"]
    assert "mysql8" in data["materials_ready"]
    assert set(data["materials_ready"]["nginx"]) == {"amd64", "arm64"}
    assert isinstance(data["secrets"], list) and data["secrets"]
    assert data["defaults"]["deploy_dir"]


def test_tool_preview_pack_ok(server):
    data = _tool_data(server, "preview_pack", {"config": _mini_cfg()})
    assert data["ok"] is True
    assert isinstance(data["warnings"], list)
    assert data["summary_lines"] and data["materials"]["total"] >= 1


def test_tool_preview_pack_missing_config(server):
    err, text = _call_tool(server, "preview_pack", {})
    assert err and "config" in text


def test_tool_preview_pack_invalid_config(server):
    # 带 arch 不带 services: 跳过架构校验, 命中「至少选一个中间件」
    err, text = _call_tool(server, "preview_pack", {"config": {"project": "demo", "arch": "amd64"}})
    assert err and "至少选择一个中间件" in text


def test_tool_get_status_and_cancel_when_idle(server):
    data = _tool_data(server, "get_pack_status")
    assert data["running"] is False and "note" in data
    err, text = _call_tool(server, "cancel_pack")
    assert err and "没有进行中的打包任务" in text


def test_tool_list_bundles(server, tmp_path, monkeypatch):
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "demo-amd64-20260101-offline.tar.gz").write_bytes(b"x" * 1024)
    (dist / "demo-amd64-20260101-offline.tar.gz.sha256").write_text("ab " * 2, encoding="utf-8")
    # web.list_bundles 与 mcp 拼产物绝对路径各持有同名绑定, 两处都要指到临时目录
    monkeypatch.setattr(packer_web, "DIST_DIR", dist)
    monkeypatch.setattr(packer_mcp, "DIST_DIR", dist)
    data = _tool_data(server, "list_bundles", {"limit": 10})
    assert data["bundles"][0]["name"] == "demo-amd64-20260101-offline.tar.gz"
    assert data["bundles"][0]["sha256"].startswith("ab")
    assert str(dist) in data["bundles"][0]["path"]


# ---------------------------------------------------------------- 工具层: 打包任务生命周期

def _stub_pack_result():
    return {"path": str(ROOT / "dist" / "demo-amd64-x-offline.tar.gz"),
            "name": "demo-amd64-x-offline", "size_mb": 12, "sha256": "a" * 64,
            "images": 3, "cluster": False, "warnings": ["提示|tip"]}


def _wait_done(timeout=10):
    prog = packer_web.PACK_STATE["prog"]
    deadline = time.time() + timeout
    while prog is not None and prog.running and time.time() < deadline:
        time.sleep(0.05)
    return prog


def _wait_record_status(pred, timeout=5):
    """worker 线程在 prog.finish/fail 之后才写 record_finish/record_fail,
    轮询等落库完成(避免读到的还是 running 状态)"""
    deadline = time.time() + timeout
    rows = []
    while time.time() < deadline:
        rows = store.history()["records"]
        if rows and pred(rows[0]):
            return rows[0]
        time.sleep(0.05)
    return rows[0] if rows else None


def test_start_pack_success_flow(server, monkeypatch):
    seen = {}

    def fake_pack(cfg, cat, out_dir=None, progress=None):
        seen["out_dir"] = out_dir
        progress.finish(_stub_pack_result())
        return _stub_pack_result()

    monkeypatch.setattr(packer_web, "pack", fake_pack)
    data = _tool_data(server, "start_pack", {"config": _mini_cfg()})
    assert data["started"] is True
    prog = _wait_done()
    assert prog is not None and not prog.running
    # store 打包记录落库(临时库): status=success
    row = _wait_record_status(lambda r: r["status"] == "success")
    assert row is not None and row["status"] == "success"
    # 状态查询: result 齐全 + 部署提示
    status = _tool_data(server, "get_pack_status")
    assert status["done"] is True
    assert status["result"]["path"] == _stub_pack_result()["path"]
    assert status["result"]["warnings"] == ["提示"]   # 双语警告已按 zh 取半边
    assert str(_stub_pack_result()["path"]) in status["hint"]
    assert seen["out_dir"] is None


def test_start_pack_out_dir_passthrough(server, monkeypatch):
    seen = {}

    def fake_pack(cfg, cat, out_dir=None, progress=None):
        seen["out_dir"] = out_dir
        progress.finish(_stub_pack_result())
        return _stub_pack_result()

    monkeypatch.setattr(packer_web, "pack", fake_pack)
    _tool_data(server, "start_pack", {"config": _mini_cfg(), "out_dir": "dist/.mcp"})
    _wait_done()   # pack 在后台线程执行, 等它跑完再断言透传(也避免用例结束残留僵尸线程)
    assert seen["out_dir"] == "dist/.mcp"


def test_start_pack_rejects_invalid_config_before_thread(server, monkeypatch):
    def boom(cfg, cat, out_dir=None, progress=None):
        raise AssertionError("校验不过不应进入打包线程")

    monkeypatch.setattr(packer_web, "pack", boom)
    err, text = _call_tool(server, "start_pack", {"config": {"project": "demo", "arch": "amd64"}})
    assert err and "至少选择一个中间件" in text


def test_start_pack_busy_then_cancel(server, monkeypatch):
    release = threading.Event()

    def blocking_pack(cfg, cat, out_dir=None, progress=None):
        release.wait(10)
        try:
            progress.check()   # 取消后与真实 builder 同路径: 抛「打包已取消」
        except Exception:
            progress.fail("打包已取消")
            raise
        progress.finish(_stub_pack_result())
        return _stub_pack_result()

    monkeypatch.setattr(packer_web, "pack", blocking_pack)
    assert _tool_data(server, "start_pack", {"config": _mini_cfg()})["started"] is True
    # 任务进行中: 二次启动被拒
    err, text = _call_tool(server, "start_pack", {"config": _mini_cfg()})
    assert err and "已有打包任务" in text
    # 取消 → 释放 → 状态里能看到失败原因
    assert _tool_data(server, "cancel_pack") == {"cancelled": True}
    release.set()
    prog = _wait_done()
    assert not prog.running
    status = _tool_data(server, "get_pack_status")
    assert "打包已取消" in (status.get("error") or "")
    row = _wait_record_status(lambda r: r["status"] == "failed")
    assert row is not None and row["status"] == "failed"


# ---------------------------------------------------------------- 子进程 stdio 端到端

def test_subprocess_stdio_roundtrip():
    lines = "\n".join([
        json.dumps(_req(1, "initialize",
                        {"protocolVersion": "2024-11-05", "capabilities": {},
                         "clientInfo": {"name": "t", "version": "0"}})),
        json.dumps(_notify("notifications/initialized")),
        json.dumps(_req(2, "tools/list")),
        "",
    ])
    proc = subprocess.run(
        [sys.executable, str(ROOT / "mcp_server.py")],
        input=lines.encode("utf-8"), stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        timeout=120,
    )
    assert proc.returncode == 0, proc.stderr.decode("utf-8", "replace")
    out = proc.stdout.decode("utf-8").splitlines()
    # stdout 只有协议消息(启动日志走 stderr): 通知不回复, 恰好 2 行且都可解析
    assert len(out) == 2
    r1, r2 = (json.loads(x) for x in out)
    assert r1["id"] == 1 and r1["result"]["serverInfo"]["name"] == "middleware-offline-packer"
    assert r2["id"] == 2 and len(r2["result"]["tools"]) == 7
    assert "MCP" in proc.stderr.decode("utf-8", "replace")
