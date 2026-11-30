# -*- coding: utf-8 -*-
"""打包端 SQLite 存储层测试 (packerlib/store.py): 打包记录/日志/配置模板。

覆盖: 记录生命周期(成功/失败/库不可用降级)、历史查询过滤与 dist/ 遗留文件合并、
记录删除级联日志、保留条数裁剪、模板增删改查与校验、LoggedProgress 代理落库、
多线程并发写入、Web 接口请求处理函数。
"""
import sys
import threading
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from packerlib import store  # noqa: E402
from packerlib.builder import cfg_for_record  # noqa: E402
from packerlib.catalog import load_catalog  # noqa: E402
from packerlib.contract import canonical_config_sha  # noqa: E402
from packerlib.progress import PackProgress  # noqa: E402
from packerlib.util import PackError  # noqa: E402
from packerlib.validate import validate_config  # noqa: E402
from packerlib import web as packer_web  # noqa: E402


@pytest.fixture(autouse=True)
def tmp_db(tmp_path, monkeypatch):
    """每个用例独享临时库文件与空 dist 目录(仓库真实 dist/ 有历史产物, 不能混入统计),
    用例结束恢复默认路径"""
    orig = store.DB_PATH
    store.set_db_path(tmp_path / "test.db")
    monkeypatch.setattr(store, "DIST_DIR", tmp_path / "dist")
    yield
    store.set_db_path(orig)   # 还原为 paths.DB_FILE(字符串路径)


def _cfg(**kw):
    cfg = {"project": "demo", "arch": "amd64",
           "services": ["nginx", "mysql8", "redis"],
           "cluster": {"enabled": False},
           "secrets": {"MYSQL_ROOT_PASSWORD": "S3cretPW!"}}
    cfg.update(kw)
    return cfg


# ---------------------------------------------------------------- 打包记录

def test_record_lifecycle_success(tmp_path):
    cfg = _cfg()
    pid = store.record_start(cfg)
    assert pid == 1
    result = {"name": "demo-x86-20260101-1200-offline", "size_mb": 100,
              "sha256": "a" * 64, "images": 3, "warnings": ["w1", "w2"]}
    store.record_finish(pid, result, 12.34)
    d = store.history(dist_dir=tmp_path)   # 空 dist 目录: 纯库记录
    assert d["total"] == 1
    row = d["records"][0]
    assert row["status"] == "success"
    assert row["name"] == result["name"]
    assert row["file_name"] == result["name"] + ".tar.gz"
    assert row["size_mb"] == 100 and row["sha256"] == "a" * 64
    assert row["images"] == 3 and row["warn_count"] == 2
    assert row["duration_s"] == 12.3   # round(…,1)
    assert row["finished_at"]
    # 配置指纹与契约同源: 密码只进带盐摘要
    assert row["config_sha"] == canonical_config_sha(cfg)
    import json
    assert json.loads(row["services"]) == ["mysql8", "nginx", "redis"]
    assert row["source"] == "db"
    # 过程日志: 阶段行 + 完成行(由代理写入; 此处手动补两条验证查询)
    store.log_add(pid, "info", "收集物料", "nacos.tar")
    logs = store.logs_for(pid)
    assert any(x["stage"] == "收集物料" and x["message"] == "nacos.tar" for x in logs)


def test_record_fail_keeps_running_visible():
    pid = store.record_start(_cfg())
    store.record_fail(pid, "集群物料不全", 3.2)
    row = store.history()["records"][0]
    assert row["status"] == "failed"
    assert row["error"] == "集群物料不全"
    assert row["duration_s"] == 3.2
    assert row["name"] == ""   # 失败时包名未知, 前端以项目名兜底


def test_record_stores_masked_config_snapshot(tmp_path):
    """打包记录内嵌脱敏配置快照: 机密打码/非机密保留/原配置不动/指纹同源;
    列表接口(history)不携带快照正文, 全文走 record_get"""
    cfg = _cfg(secrets={"MYSQL_ROOT_PASSWORD": "S3cretPW!", "MINIO_ROOT_USER": "admin"},
               servers=[{"name": "n1", "ip": "10.0.0.1", "ssh": 22, "user": "root",
                         "password": "SshPass!", "auth": "password"}])
    pid = store.record_start(cfg)
    d = store.record_get(pid)
    snap = d["config"]
    assert snap["secrets"]["MYSQL_ROOT_PASSWORD"] == "******"
    assert snap["secrets"]["MINIO_ROOT_USER"] == "******"   # secrets 区整体打码
    assert snap["servers"][0]["password"] == "******"       # SSH 密码按键名命中打码
    assert snap["servers"][0]["ip"] == "10.0.0.1"           # 非机密字段原样保留
    assert snap["project"] == "demo" and snap["arch"] == "amd64"
    assert cfg["secrets"]["MYSQL_ROOT_PASSWORD"] == "S3cretPW!"   # 深拷贝, 原配置不动
    row = store.history(dist_dir=tmp_path)["records"][0]
    assert row["config_sha"] == canonical_config_sha(cfg)   # 指纹仍按原配置计算
    assert "config_json" not in row   # 列表轻量: 不携带快照正文


def test_record_materials_and_get_full():
    """物料快照落库/查询/级联: record_get 聚合记录+配置+物料三段"""
    pid = store.record_start(_cfg())
    rows = [{"service": "nginx", "ref": "nginx:1.31.5", "file": "warehouse/images/nginx/amd64.tar",
             "size_mb": 165.7, "sha256": "a" * 64},
            {"service": "cluster", "ref": "cluster/kk", "file": "warehouse/cluster/kk-amd64",
             "size_mb": 120.5, "sha256": ""}]
    assert store.record_materials(pid, rows) == 2
    d = store.record_get(pid)
    assert [m["service"] for m in d["materials"]] == ["nginx", "cluster"]
    assert d["materials"][0]["size_mb"] == 165.7 and d["materials"][0]["sha256"] == "a" * 64
    assert d["status"] == "running" and d["config"]["project"] == "demo"
    assert store.record_materials(pid, []) is None   # 空快照不写行
    store.record_delete(pid)
    with pytest.raises(PackError):
        store.record_get(pid)
    with store._LOCK:
        conn = store.connect()
        try:
            assert conn.execute("SELECT COUNT(*) FROM pack_material").fetchone()[0] == 0
        finally:
            conn.close()


def test_record_get_corrupt_snapshot_and_missing():
    pid = store.record_start(_cfg())
    with store._LOCK:
        conn = store.connect()
        try:
            conn.execute("UPDATE pack_record SET config_json='not-json' WHERE id=?", (pid,))
            conn.commit()
        finally:
            conn.close()
    assert store.record_get(pid)["config"] is None   # 损坏快照按「未存」展示, 不抛
    with pytest.raises(PackError):
        store.record_get(424242)


def test_record_snapshot_trimmed_to_services():
    """入库配置先经 cfg_for_record 规范化(打包入口同口径): 只勾 nginx 时快照
    只留 nginx 的端口、密码键为空 —— 浏览器表单攒下的其他服务默认值不入库"""
    catalog = load_catalog()
    nginx_keys = {p["key"] for p in catalog["services"]["nginx"]["ports"]}
    cfg = _cfg(services=["nginx"],
               ports={"nginx_http": "80", "mysql8": "13307", "redis": "16379",
                      "kafka": "19092"},
               secrets={"MYSQL_ROOT_PASSWORD": "S3cretPW!", "REDIS_PASSWORD": "p",
                        "KAFKA_PASSWORD": "x"})
    pid = store.record_start(cfg_for_record(cfg, catalog))
    snap = store.record_get(pid)["config"]
    assert snap["services"] == ["nginx"]
    assert set(snap["ports"]) == nginx_keys
    assert snap["secrets"] == {}   # nginx 不涉及任何密码键
    # 指纹按规范化后的配置计算, 与包内 contract 同口径
    norm, _w = validate_config(dict(cfg), catalog)
    row = store.history()["records"][0]
    assert row["config_sha"] == canonical_config_sha(norm)
    # 校验不过的配置原样入库: 失败的打包留原始提交才好排查
    bad = _cfg(ports={"nginx_http": "abc"})
    assert cfg_for_record(bad, catalog) is bad


def test_old_db_without_config_json_migrates(tmp_path):
    """旧库(v1 无 config_json 列)首连自动 ALTER 补列: 旧行可读(config=None), 新写入带快照"""
    import sqlite3
    old = tmp_path / "old.db"
    conn = sqlite3.connect(old)
    conn.execute(
        "CREATE TABLE pack_record (id INTEGER PRIMARY KEY AUTOINCREMENT,"
        " name TEXT NOT NULL DEFAULT '', file_name TEXT NOT NULL DEFAULT '',"
        " project TEXT NOT NULL DEFAULT '', arch TEXT NOT NULL DEFAULT '',"
        " services TEXT NOT NULL DEFAULT '[]', cluster INTEGER NOT NULL DEFAULT 0,"
        " config_sha TEXT NOT NULL DEFAULT '', size_mb INTEGER NOT NULL DEFAULT 0,"
        " sha256 TEXT NOT NULL DEFAULT '', images INTEGER NOT NULL DEFAULT 0,"
        " warn_count INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'running',"
        " error TEXT NOT NULL DEFAULT '', duration_s REAL NOT NULL DEFAULT 0,"
        " created_at TEXT NOT NULL, finished_at TEXT NOT NULL DEFAULT '')")
    conn.execute("INSERT INTO pack_record(project, arch, services, status, created_at)"
                 " VALUES ('legacy', 'amd64', '[]', 'success', '2026-01-01 00:00:00')")
    conn.commit()
    conn.close()
    store.set_db_path(old)
    d = store.record_get(1)
    assert d["project"] == "legacy" and d["config"] is None
    assert store.record_start(_cfg()) == 2
    assert store.record_get(2)["config"]["project"] == "demo"


def test_snapshot_migration_trims_history(tmp_path):
    """v3 旧库升级(v4): 历史配置快照按所选服务裁剪, 损坏行保留原文不动"""
    import json
    p = tmp_path / "old.db"
    store.set_db_path(p)
    store.connect().close()   # 先建库到当前版本
    bloated = {"project": "maotiao", "arch": "amd64", "lang": "zh",
               "services": ["nginx"], "cluster": {"enabled": False},
               "ports": {"nginx_http": 80, "mysql8": 13307, "redis": 16379},
               "secrets": {"MYSQL_ROOT_PASSWORD": "******", "REDIS_PASSWORD": "******"}}
    with store._LOCK:
        conn = store.connect()
        try:
            conn.execute(
                "INSERT INTO pack_record(project, arch, services, config_json,"
                " config_sha, status, created_at) VALUES (?,?,?,?,?,?,?)",
                ("maotiao", "amd64", "[\"nginx\"]", json.dumps(bloated, ensure_ascii=False),
                 "", "success", "2026-11-29 17:53:08"))
            conn.execute(
                "INSERT INTO pack_record(project, arch, services, config_json,"
                " config_sha, status, created_at) VALUES (?,?,?,?,?,?,?)",
                ("broken", "amd64", "[]", "not-json", "", "failed", "2026-11-29 17:52:00"))
            conn.execute("PRAGMA user_version=3")   # 回拨版本号模拟旧库
            conn.commit()
        finally:
            conn.close()
    store.set_db_path(p)   # 复位初始化标记重走 init -> 触发迁移
    d = store.record_get(1)
    catalog = load_catalog()
    assert set(d["config"]["ports"]) == {pk["key"] for pk in catalog["services"]["nginx"]["ports"]}
    assert d["config"]["secrets"] == {}
    norm, _w = validate_config(dict(bloated), catalog)
    assert d["config_sha"] == canonical_config_sha(norm)
    assert store.record_get(2)["config"] is None   # not-json: 保留原文, 按「未存」展示


def test_record_start_survives_broken_db(tmp_path):
    """库不可用(目录当库文件)时 record_* 静默降级, 绝不打断打包"""
    store.set_db_path(tmp_path)   # 目录路径: sqlite 连接必失败
    assert store.record_start(_cfg()) is None
    assert store.record_finish(1, {"name": "x"}, 1.0) is None
    assert store.record_fail(1, "e", 1.0) is None
    assert store.log_add(1, "info", "s", "m") is None


def test_history_filters_and_paging(tmp_path):
    for i, (proj, arch) in enumerate([("a", "amd64"), ("b", "amd64"), ("c", "arm64")]):
        pid = store.record_start(_cfg(project=proj, arch=arch))
        if i == 2:
            store.record_fail(pid, "boom", 1)
        else:
            store.record_finish(pid, {"name": "%s-x86-offline" % proj, "size_mb": 1,
                                      "sha256": "", "images": 0, "warnings": []}, 1)
    # 失败过滤
    d = store.history(status="failed", dist_dir=tmp_path)
    assert d["total"] == 1 and d["records"][0]["project"] == "c"
    # 架构过滤
    d = store.history(arch="arm64", dist_dir=tmp_path)
    assert d["total"] == 1
    # 名称模糊
    d = store.history(q="b-x86", dist_dir=tmp_path)
    assert d["total"] == 1 and d["records"][0]["project"] == "b"
    # 分页
    d = store.history(limit=2, offset=1, dist_dir=tmp_path)
    assert d["total"] == 3 and len(d["records"]) == 2


def test_history_merges_disk_only_bundles(tmp_path):
    """功能上线前的 dist/ 遗留包(无库记录)合并进历史, 标记 source=disk"""
    pid = store.record_start(_cfg())
    store.record_finish(pid, {"name": "demo-x86-offline", "size_mb": 5, "sha256": "f" * 64,
                              "images": 0, "warnings": []}, 1)
    legacy = tmp_path / "legacy-x86-offline.tar.gz"
    legacy.write_bytes(b"x" * (3 * 1048576))
    (tmp_path / "legacy-x86-offline.tar.gz.sha256").write_text(
        "%s  %s\n" % ("e" * 64, legacy.name), encoding="utf-8")
    d = store.history(dist_dir=tmp_path)
    assert d["total"] == 2
    rows = {r["name"]: r for r in d["records"]}
    assert rows["legacy-x86-offline"]["source"] == "disk"
    assert rows["legacy-x86-offline"]["sha256"] == "e" * 64
    assert rows["legacy-x86-offline"]["size_mb"] == 3
    assert rows["demo-x86-offline"]["file_exists"] is False   # 库记录但文件已被清理
    # 磁盘遗留行恒为 success: 与库里的 success 记录一起命中 success 过滤;
    # running/failed 过滤下磁盘行不出现
    assert store.history(status="success", dist_dir=tmp_path)["total"] == 2
    assert store.history(q="legacy", dist_dir=tmp_path)["total"] == 1
    assert store.history(status="running", dist_dir=tmp_path)["total"] == 0


def test_record_delete_cascades_logs():
    pid = store.record_start(_cfg())
    store.log_add(pid, "info", "s1", "")
    store.log_add(pid, "warn", "s2", "")
    store.record_delete(pid)
    assert store.history()["total"] == 0
    assert store.logs_for(pid) == []
    with pytest.raises(PackError):
        store.record_delete(999)


def test_prune_history_keeps_newest():
    for i in range(5):
        store.record_start(_cfg(project="p%d" % i))
    store.prune_history(keep=3)
    d = store.history(limit=100)
    assert d["total"] == 3
    assert [r["project"] for r in d["records"]] == ["p4", "p3", "p2"]


def test_concurrent_record_writes():
    """ThreadingHTTPServer + 后台打包线程: 并发写不丢行不串号"""
    ids, errs = [], []

    def w(i):
        try:
            pid = store.record_start(_cfg(project="t%d" % i))
            store.record_finish(pid, {"name": "t%d-offline" % i, "size_mb": i,
                                      "sha256": "", "images": 0, "warnings": []}, i)
            store.log_add(pid, "info", "阶段", "m%d" % i)
            ids.append(pid)
        except Exception as e:   # pragma: no cover - 失败要让用例红
            errs.append(e)

    ts = [threading.Thread(target=w, args=(i,)) for i in range(8)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert not errs
    assert len(set(ids)) == 8   # id 全部唯一
    d = store.history(limit=100)
    assert d["total"] == 8
    assert all(r["status"] == "success" for r in d["records"])


# ---------------------------------------------------------------- LoggedProgress 代理

def test_logged_progress_logs_stages_and_finish():
    """代理透传全部行为给真实进度对象, 且阶段/完成/失败各落一行日志"""
    pid = store.record_start(_cfg())
    inner = PackProgress()
    prog = store.LoggedProgress(inner, pid)
    prog.start()
    prog.begin(100)
    prog.stage("收集物料")
    prog.stage("收集物料")   # 同阶段重复: 只落一行
    prog.stage("压缩打包")
    prog.file("demo.tar", 1024)
    prog.add(50)
    prog.check()   # 未取消: 正常返回(透传验证)
    prog.finish({"name": "x-offline", "size_mb": 1})
    logs = store.logs_for(pid)
    stages = [x["stage"] for x in logs]
    assert stages.count("收集物料") == 1 and "压缩打包" in stages
    assert "x-offline" in logs[-1]["message"]
    assert prog.snapshot()["running"] is False   # snapshot 透传
    # 失败路径
    pid2 = store.record_start(_cfg())
    prog2 = store.LoggedProgress(PackProgress(), pid2)
    prog2.fail("端口冲突")
    logs2 = store.logs_for(pid2)
    assert logs2[-1]["level"] == "error" and "端口冲突" in logs2[-1]["message"]


# ---------------------------------------------------------------- 配置模板

def _clear_seeds():
    """首启预置模板是种子数据, 模板用例只关心自己保存的行, 先清场"""
    for t in store.template_list():
        store.template_delete(t["id"])


def test_seed_templates_builtin():
    """首启灌入常用配置模板: 数量/内容口径/删除后不复活(只写一次)"""
    lst = store.template_list()
    assert len(lst) >= 5
    names = {t["name"] for t in lst}
    assert any("常用后端栈" in n for n in names)
    assert any("最小验证包" in n for n in names)
    # 种子配置: 密码一律留空(不夹带明文密码), 端口取自目录默认值
    by_name = {t["name"]: t for t in lst}
    cfg = store.template_get(by_name["常用后端栈 · MySQL+Redis+Nacos+XXL-Job"]["id"])["config"]
    assert cfg["secrets"] == {}
    assert cfg["services"] == ["mysql8", "redis", "nacos", "xxljob"]
    assert cfg["ports"]["mysql8"] == 13307 and cfg["ports"]["redis"] == 16379
    assert cfg["db"]["nacos"] == {"mode": "local", "local_svc": "mysql8", "schema": "nacos"}
    # 用户删光模板后模拟重启(复位建表标记重走 init): 种子不复活
    _clear_seeds()
    assert store.template_list() == []
    path = store.DB_PATH
    store.set_db_path(path)
    store.connect().close()
    assert store.template_list() == []


def test_template_crud_and_upsert():
    _clear_seeds()
    cfg = _cfg()
    tid = store.template_save("门户生产", cfg, "第一次")
    assert tid >= 1
    full = store.template_get(tid)
    assert full["name"] == "门户生产"
    assert full["config"] == cfg
    assert full["remark"] == "第一次"
    assert full["config_sha"] == canonical_config_sha(cfg)
    # 同名覆盖: 不新增行, 配置/备注/指纹更新
    cfg2 = _cfg(project="portal-prod")
    tid2 = store.template_save("门户生产", cfg2, "改项目名")
    assert tid2 == tid
    lst = store.template_list()
    assert len(lst) == 1 and lst[0]["remark"] == "改项目名"
    assert store.template_get(tid)["config"]["project"] == "portal-prod"
    store.template_delete(tid)
    assert store.template_list() == []
    with pytest.raises(PackError):
        store.template_get(tid)
    with pytest.raises(PackError):
        store.template_delete(tid)


def test_template_validation_errors():
    with pytest.raises(PackError):
        store.template_save("  ", {})
    with pytest.raises(PackError):
        store.template_save("x" * 65, {})
    with pytest.raises(PackError):
        store.template_save("notjson", [1, 2])   # 配置必须是对象
    with pytest.raises(PackError):
        store.template_save("big", {"k": "x" * (512 * 1024)})


# ---------------------------------------------------------------- Web 接口处理函数

def test_web_history_response_param_parsing(tmp_path):
    pid = store.record_start(_cfg(project="demo"))
    store.record_finish(pid, {"name": "demo-x86-offline", "size_mb": 1, "sha256": "",
                              "images": 0, "warnings": []}, 1)
    # parse_qs 形态: 全部为列表值; 非法数字回退默认
    d = packer_web.history_response({"limit": ["1"], "offset": ["0"]})
    assert d["total"] == 1 and len(d["records"]) == 1
    d = packer_web.history_response({"limit": ["abc"]})   # 非法 limit -> 默认 50
    assert len(d["records"]) == 1
    d = packer_web.history_response({"status": ["failed"]})
    assert d["total"] == 0
    d = packer_web.history_response({})
    assert d["total"] == 1
    # 库不可用(不存在的目录): 查询接口转译为 PackError, 由 API 层返回 400
    store.set_db_path(tmp_path / "nope" / "x.db")
    with pytest.raises(PackError):
        packer_web.history_response({})


def test_web_template_and_history_handlers():
    catalog = load_catalog()
    body = {"name": "tpl-a", "remark": "r",
            "config": _cfg(services=["nginx"],
                           ports={"nginx_http": "80", "redis": "16379"},
                           secrets={"REDIS_PASSWORD": "p"})}
    r = packer_web.template_save_request(body, catalog)
    assert isinstance(r["id"], int)
    full = packer_web.template_get_request({"id": r["id"]})
    assert full["name"] == "tpl-a" and full["config"]["project"] == "demo"
    # 模板入库同样按所选服务裁剪: 只留 nginx 的端口, 其他服务密码不带
    assert set(full["config"]["ports"]) == {
        p["key"] for p in catalog["services"]["nginx"]["ports"]}
    assert full["config"]["secrets"] == {}
    assert packer_web.template_delete_request({"id": r["id"]}) == {"ok": True}
    with pytest.raises(PackError):
        packer_web.template_get_request({"id": 424242})
    # 坏请求体: 缺 name/缺 config
    with pytest.raises(PackError):
        packer_web.template_save_request({"name": "", "config": {}}, catalog)
    with pytest.raises(PackError):
        packer_web.template_save_request({"name": "only-name"}, catalog)
    # 打包记录删除接口
    pid = store.record_start(_cfg())
    assert packer_web.history_delete_request({"id": pid}) == {"ok": True}
    with pytest.raises(PackError):
        packer_web.history_delete_request({"id": pid})   # 二次删除: 不存在
    with pytest.raises((PackError, TypeError)):
        packer_web.history_delete_request({})


def test_web_history_get_request():
    """GET /api/history/get 处理函数: parse_qs 形态取 id; 非法/缺失/不存在均报 PackError"""
    pid = store.record_start(_cfg())
    d = packer_web.history_get_request({"id": [str(pid)]})
    assert d["id"] == pid and d["config"]["project"] == "demo"
    assert isinstance(d["materials"], list)
    with pytest.raises(PackError):
        packer_web.history_get_request({"id": ["abc"]})
    with pytest.raises(PackError):
        packer_web.history_get_request({})
    with pytest.raises(PackError):
        packer_web.history_get_request({"id": ["424242"]})


def test_routes_registered_in_handler_source():
    """路由必须挂在 HTTP 处理器上: 防止改路由时漏挂(源码级断言, 与现有测试风格一致)"""
    src = (ROOT / "packerlib" / "web.py").read_text(encoding="utf-8")
    for route in ("/api/history", "/api/history/get", "/api/templates", "/api/templates/get",
                  "/api/templates/delete", "/api/history/delete"):
        assert route in src, "缺少路由: %s" % route
    # 旧的 /api/bundles 必须保留(历史产物文件级接口, e2e 与文档引用)
    assert "/api/bundles" in src
    # /api/history/get 必须挂在 startswith("/api/history") 之前(前缀匹配次序)
    assert src.index("/api/history/get") < src.index('self.path.startswith("/api/history")')
