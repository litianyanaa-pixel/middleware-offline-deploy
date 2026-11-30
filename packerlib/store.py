# -*- coding: utf-8 -*-
"""打包端 SQLite 存储: 打包记录 / 打包日志 / 配置模板。

为什么选 SQLite: Python 标准库自带(sqlite3), 零安装零服务, 单文件即库,
与工具"轻依赖、可离线"的总体设计原则一致 —— 打包机无须为存几条记录引入
MySQL 这类需要安装与运维的 C/S 数据库。落库范围(打包记录/过程日志/物料快照/
配置模板)都是打包过程产生的运行状态: 此前打包历史只是 dist/ 目录扫描(与配置
无关联, 无成败与耗时), 打包过程日志随页面关闭即丢, 配置复用只靠浏览器
localStorage(换机即失)。中间件目录(versions.json + plugins)不落库: 文件本身
就是唯一事实来源, 入库反而制造第二份需要同步的目录; pack_material 只存
"打包时刻用了仓库里哪些文件"的定格快照, 不与物料目录互为副本。

线程模型: Web 服务是 ThreadingHTTPServer, 打包跑在后台线程; 这里每次操作
独立建连接(WAL + busy_timeout), 库级写串行锁兜底, 无共享连接句柄。
失败语义: 写入类接口(record_*/log_add)吞掉数据库异常仅告警 —— 存储出问题
不能影响打包本身; 查询类接口(history/templates)抛 PackError 由 API 层转
400 返回给前端提示。

隐私边界: 配置模板按原样保存整套配置 JSON(含服务密码), 与既有「导出配置」
行为一致 —— 模板的价值就在于完整还原配置; 数据库文件位于打包机本地
(mw_packer.db), 打包记录不落任何明文密码 —— 密码只进带盐指纹(config_sha),
另存一份脱敏配置快照(config_json, contract.mask_secrets 打码)用于回看
"当时用了什么配置"。
"""
import json
import sqlite3
import threading
from datetime import datetime
from pathlib import Path

from .contract import canonical_config_sha, mask_secrets
from .paths import DB_FILE, DIST_DIR, log
from .util import PackError

DB_PATH = str(DB_FILE)   # 测试经 set_db_path() 指到临时文件
# 写串行: WAL 已允许并发读, 这里保证单写者语义。用 RLock 而非 Lock:
# write 类接口在持有 _LOCK 的状态下调用 connect(), 首次建表时 connect()
# 也要拿这把锁 —— 非重入锁会自死锁(测试套件挂死暴露, RLock 同线程重入放行)。
_LOCK = threading.RLock()
_INITED = False

# 保留的打包记录条数上限: 打包记录含服务清单与告警计数, 200 条足够回溯,
# 超出自动裁剪最旧的, 避免长期使用后无界增长
HISTORY_KEEP = 200
TEMPLATE_MAX_BYTES = 512 * 1024   # 单个模板配置体积上限(整套配置 JSON 远小于此)
# 库结构代数(PRAGMA user_version): v3 = 首启预置常用配置模板; v4 = 历史配置快照
# 按所选服务裁剪(旧记录存的是浏览器整套表单状态, 端口/密码键远超实际所用)。
# 只在该值以下时执行一次, 用户此后删掉种子模板不会被重新灌回
SEED_VERSION = 4

_SCHEMA = """
CREATE TABLE IF NOT EXISTS pack_record (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL DEFAULT '',      -- 产物包名(不含 .tar.gz), 打包成功后回填
    file_name   TEXT NOT NULL DEFAULT '',      -- 产物文件名 xxx.tar.gz
    project     TEXT NOT NULL DEFAULT '',      -- compose 项目名
    arch        TEXT NOT NULL DEFAULT '',      -- 目标架构 amd64|arm64
    services    TEXT NOT NULL DEFAULT '[]',    -- 所选中间件清单(JSON 数组)
    cluster     INTEGER NOT NULL DEFAULT 0,    -- 是否含 K8s 集群 0|1
    config_sha  TEXT NOT NULL DEFAULT '',      -- 配置指纹(契约 canonical_config_sha, 密码只进带盐摘要)
    config_json TEXT NOT NULL DEFAULT '',      -- 脱敏配置快照(contract.mask_secrets, 机密值为 ******), 空串=未存
    size_mb     INTEGER NOT NULL DEFAULT 0,
    sha256      TEXT NOT NULL DEFAULT '',
    images      INTEGER NOT NULL DEFAULT 0,    -- 包内镜像数
    warn_count  INTEGER NOT NULL DEFAULT 0,    -- 打包告警条数
    status      TEXT NOT NULL DEFAULT 'running',  -- running|success|failed
    error       TEXT NOT NULL DEFAULT '',
    duration_s  REAL NOT NULL DEFAULT 0,       -- 打包总耗时(秒)
    created_at  TEXT NOT NULL,
    finished_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_pack_record_created ON pack_record(created_at DESC, id DESC);
CREATE TABLE IF NOT EXISTS pack_log (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    pack_id INTEGER NOT NULL REFERENCES pack_record(id) ON DELETE CASCADE,
    ts      TEXT NOT NULL,
    level   TEXT NOT NULL DEFAULT 'info',      -- info|warn|error
    stage   TEXT NOT NULL DEFAULT '',          -- 阶段名(与进度条 stage 一致)
    message TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_pack_log_pack ON pack_log(pack_id, id);
CREATE TABLE IF NOT EXISTS pack_material (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    pack_id INTEGER NOT NULL REFERENCES pack_record(id) ON DELETE CASCADE,
    service TEXT NOT NULL DEFAULT '',     -- 归属: 服务名 / docker / compose / cluster
    ref     TEXT NOT NULL DEFAULT '',     -- 镜像短名 image:tag 或物料说明(如 cluster/kk)
    file    TEXT NOT NULL DEFAULT '',     -- 仓库相对路径(打包时刻实际用到的物料文件)
    size_mb REAL NOT NULL DEFAULT 0,
    sha256  TEXT NOT NULL DEFAULT ''      -- 有 .sha256 边车文件时读取, 否则留空(不做全量哈希)
);
CREATE INDEX IF NOT EXISTS idx_pack_material_pack ON pack_material(pack_id, id);
CREATE TABLE IF NOT EXISTS config_template (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL UNIQUE,          -- 模板名(用户可读, 唯一)
    config_json TEXT NOT NULL,                 -- 整套配置 JSON 原文(含服务密码, 见模块头隐私边界)
    config_sha  TEXT NOT NULL DEFAULT '',      -- 配置指纹, 与打包记录同源, 可互相归并追溯
    remark      TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);
"""


def set_db_path(p):
    """测试专用: 存储切换到临时库文件, 并复位建表标记"""
    global DB_PATH, _INITED
    DB_PATH = str(p)
    _INITED = False


def _now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _normalize_snapshots(conn):
    """一次性迁移(v3→v4): 早期打包记录的配置快照存的是浏览器整套表单状态,
    端口/密码键远超本次实际所用(只勾 nginx 也会带上全部 21 个密码键), 回看时
    徒增困惑。这里按当前打包器口径逐条重写为规范化后的生效参数(与 record_start
    新行为一致); 校验不过/目录缺失的行保留原文不动。任何失败只告警, 不挡建库。"""
    try:
        from .catalog import load_catalog
        from .validate import validate_config
        catalog = load_catalog()
        rows = conn.execute(
            "SELECT id, config_json FROM pack_record WHERE config_json != ''").fetchall()
        fixed = 0
        for r in rows:
            try:
                norm, _warns = validate_config(dict(json.loads(r["config_json"])), catalog)
                conn.execute(
                    "UPDATE pack_record SET config_json=?, config_sha=? WHERE id=?",
                    (json.dumps(mask_secrets(norm), ensure_ascii=False),
                     canonical_config_sha(norm), r["id"]))
                fixed += 1
            except Exception:   # 单条损坏/非法配置: 保留原文, 不影响其余记录
                continue
        conn.commit()
        if fixed:
            log.info("已按所选服务裁剪 %d 条历史打包记录的配置快照", fixed)
    except Exception as e:   # noqa: BLE001 - 迁移是锦上添花, 不能挡住建库与打包
        log.warning("历史配置快照迁移失败(不影响使用): %s", e)


def connect():
    """独立连接(WAL + 忙等 5s), 首次使用自动建表; 调用方负责 close"""
    conn = sqlite3.connect(DB_PATH, timeout=5)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    conn.execute("PRAGMA busy_timeout=5000")
    global _INITED
    if not _INITED:
        with _LOCK:
            if not _INITED:
                conn.executescript(_SCHEMA)
                # 旧库迁移: v1 的 pack_record 无 config_json 列(CREATE IF NOT EXISTS
                # 不会补列), 用 PRAGMA 探测后 ALTER 补齐, 老记录该列为空串即「未存快照」
                cols = {r["name"] for r in conn.execute("PRAGMA table_info(pack_record)")}
                if cols and "config_json" not in cols:
                    conn.execute("ALTER TABLE pack_record ADD COLUMN config_json TEXT NOT NULL DEFAULT ''")
                # 一次性数据迁移(SEED_VERSION 门控): 种子模板灌入 + 历史快照裁剪,
                # 现有同名模板不覆盖, 各段失败只告警
                uv = conn.execute("PRAGMA user_version").fetchone()[0]
                if uv < SEED_VERSION:
                    from .seed_templates import seed_templates
                    seed_templates(conn)
                    _normalize_snapshots(conn)
                    conn.execute("PRAGMA user_version=%d" % SEED_VERSION)
                conn.commit()
                _INITED = True
    return conn


# ---------------------------------------------------------------- 打包记录

def record_start(cfg):
    """打包开始登记一条 running 记录, 返回记录 id; 失败仅告警返回 None(不影响打包)。

    包名此刻未知(pack() 内部按分钟时间戳生成), 由 record_finish 回填;
    失败的打包保留空包名, 前端以「项目名 · 架构」兜底展示。
    """
    try:
        cfg = cfg if isinstance(cfg, dict) else {}
        services = sorted(str(s) for s in (cfg.get("services") or []))
        # 脱敏配置快照: 机密值打码后随记录入库(失败的打包也留得住配置现场);
        # 快照写不出来(不可序列化/超限)只影响可读性, 不影响指纹与打包
        try:
            snap = json.dumps(mask_secrets(cfg), ensure_ascii=False)
            if len(snap.encode("utf-8")) > TEMPLATE_MAX_BYTES:
                snap = ""
        except (TypeError, ValueError):
            snap = ""
        with _LOCK:
            conn = connect()
            try:
                cur = conn.execute(
                    "INSERT INTO pack_record(project, arch, services, cluster, config_sha,"
                    " config_json, status, created_at) VALUES (?,?,?,?,?,?,?,?)",
                    (str(cfg.get("project") or ""), str(cfg.get("arch") or ""),
                     json.dumps(services, ensure_ascii=False),
                     1 if (cfg.get("cluster") or {}).get("enabled") else 0,
                     canonical_config_sha(cfg), snap, "running", _now()))
                conn.commit()
                return cur.lastrowid
            finally:
                conn.close()
    except sqlite3.Error as e:
        log.warning("打包记录写入失败(不影响打包): %s", e)
        return None


def record_finish(pack_id, result, duration_s):
    """打包成功: 回填产物信息与耗时; 失败仅告警"""
    try:
        with _LOCK:
            conn = connect()
            try:
                conn.execute(
                    "UPDATE pack_record SET name=?, file_name=?, size_mb=?, sha256=?,"
                    " images=?, warn_count=?, status='success', duration_s=?, finished_at=?"
                    " WHERE id=?",
                    (str(result.get("name") or ""), str(result.get("name") or "") + ".tar.gz",
                     int(result.get("size_mb") or 0), str(result.get("sha256") or ""),
                     int(result.get("images") or 0), len(result.get("warnings") or []),
                     round(float(duration_s or 0), 1), _now(), int(pack_id)))
                conn.commit()
            finally:
                conn.close()
        prune_history()
    except (sqlite3.Error, TypeError, ValueError) as e:
        log.warning("打包记录更新失败(不影响打包): %s", e)


def record_fail(pack_id, error, duration_s):
    """打包失败(含取消): 记录错误与耗时; 失败仅告警"""
    try:
        with _LOCK:
            conn = connect()
            try:
                conn.execute(
                    "UPDATE pack_record SET status='failed', error=?, duration_s=?,"
                    " finished_at=? WHERE id=?",
                    (str(error or "")[:2000], round(float(duration_s or 0), 1),
                     _now(), int(pack_id)))
                conn.commit()
            finally:
                conn.close()
    except (sqlite3.Error, TypeError, ValueError) as e:
        log.warning("打包失败记录写入失败(不影响打包): %s", e)


def record_materials(pack_id, rows):
    """物料快照落库(manifest.material_snapshot 的输出): 记录本次打包用到的离线
    物料文件(镜像 tar / 安装包 / 集群物料)。随 record 级联删除; 失败仅告警"""
    try:
        rows = [r for r in (rows or []) if isinstance(r, dict)]
        if not rows:
            return None
        with _LOCK:
            conn = connect()
            try:
                conn.executemany(
                    "INSERT INTO pack_material(pack_id, service, ref, file, size_mb, sha256)"
                    " VALUES (?,?,?,?,?,?)",
                    [(int(pack_id), str(r.get("service") or ""), str(r.get("ref") or ""),
                      str(r.get("file") or ""), round(float(r.get("size_mb") or 0), 1),
                      str(r.get("sha256") or "")) for r in rows])
                conn.commit()
            finally:
                conn.close()
        return len(rows)
    except (sqlite3.Error, TypeError, ValueError) as e:
        log.warning("物料快照写入失败(不影响打包): %s", e)
        return None


def record_get(pack_id):
    """单条打包记录全文: 记录字段 + 脱敏配置快照(config, 可能为 None) + 物料清单
    (materials); 记录不存在抛 PackError, 数据库异常抛 PackError 由 API 转 400"""
    try:
        conn = connect()
        try:
            row = conn.execute("SELECT * FROM pack_record WHERE id=?", (int(pack_id),)).fetchone()
            mats = [dict(r) for r in conn.execute(
                "SELECT service, ref, file, size_mb, sha256 FROM pack_material"
                " WHERE pack_id=? ORDER BY id", (int(pack_id),))]
        finally:
            conn.close()
    except (sqlite3.Error, TypeError, ValueError) as e:
        raise PackError("打包记录读取失败: %s|failed to load record: %s" % (e, e))
    if row is None:
        raise PackError("记录不存在|record not found")
    out = dict(row)
    try:
        out["config"] = json.loads(out.pop("config_json")) if out.get("config_json") else None
    except (TypeError, ValueError):
        out["config"] = None   # 旧记录/损坏快照: 前端按「未存快照」展示
    out["materials"] = mats
    return out


def _history_disk_rows(dist_dir, known_names):
    """dist/ 里没有库记录的历史产物(功能上线前/CLI 旧包): 以文件事实合成 success 行"""
    rows = []
    if dist_dir.is_dir():
        for p in sorted(dist_dir.glob("*.tar.gz"), key=lambda x: x.stat().st_mtime, reverse=True):
            if p.name in known_names:
                continue
            sha = ""
            sha_file = p.with_suffix(p.suffix + ".sha256")
            if sha_file.is_file():
                first = sha_file.read_text(encoding="utf-8").split()
                if first:
                    sha = first[0]
            rows.append({
                "id": None, "name": p.name[:-len(".tar.gz")], "file_name": p.name,
                "project": "", "arch": "", "services": "[]", "cluster": 0,
                "config_sha": "", "size_mb": round(p.stat().st_size / 1048576),
                "sha256": sha, "images": 0, "warn_count": 0, "status": "success",
                "error": "", "duration_s": 0,
                "created_at": datetime.fromtimestamp(p.stat().st_mtime).strftime("%Y-%m-%d %H:%M"),
                "finished_at": "", "source": "disk",
            })
    return rows


def history(limit=50, offset=0, status=None, arch=None, q=None, dist_dir=None):
    """打包记录查询: 库记录为主, dist/ 遗留文件合并, 按时间倒序分页。

    返回 {total, records}; 每行附 file_exists(产物可能已被手工清理)与 source
    (db|disk)。q 对包名/项目名模糊匹配; 数据库异常抛 PackError 由 API 转 400。
    """
    dist_dir = Path(dist_dir) if dist_dir else DIST_DIR
    try:
        conn = connect()
        try:
            # 不过 SQL LIMIT: total 必须是过滤后的全量行数(库行经 prune 上限
            # HISTORY_KEEP, dist/ 遗留文件也有限), 合并磁盘行后再在 Python 侧分页
            sql = ("SELECT id, name, file_name, project, arch, services, cluster, config_sha,"
                   " size_mb, sha256, images, warn_count, status, error, duration_s,"
                   " created_at, finished_at FROM pack_record WHERE 1=1")
            args = []
            if status:
                sql += " AND status=?"
                args.append(str(status))
            if arch:
                sql += " AND arch=?"
                args.append(str(arch))
            if q:
                sql += " AND (name LIKE ? OR project LIKE ?)"
                args.extend(["%" + str(q) + "%"] * 2)
            sql += " ORDER BY created_at DESC, id DESC"
            db_rows = [dict(r) for r in conn.execute(sql, args)]
        finally:
            conn.close()
    except (sqlite3.Error, TypeError, ValueError) as e:
        raise PackError("打包记录读取失败: %s|failed to read pack history: %s" % (e, e))

    known = {r["file_name"] for r in db_rows if r["file_name"]}
    all_rows = db_rows + _history_disk_rows(dist_dir, known)
    all_rows.sort(key=lambda r: (r.get("created_at") or "", r.get("id") or 0), reverse=True)
    if status:   # 磁盘遗留行恒为 success, 与库行同口径过滤
        all_rows = [r for r in all_rows if r["status"] == status]
    if q:        # 磁盘遗留行无项目名, 只按包名过滤
        all_rows = [r for r in all_rows if str(q).lower() in (r["name"] or "").lower()]
    for r in all_rows:
        r.setdefault("source", "db")
        r["file_exists"] = bool(r.get("file_name")) and (dist_dir / r["file_name"]).is_file()
    total = len(all_rows)
    off = max(0, int(offset or 0))
    return {"total": total, "records": all_rows[off:off + max(0, min(500, int(limit or 50)))]}


def record_delete(pack_id):
    """删除一条打包记录(日志随外键级联清除); 记录不存在时报错"""
    try:
        with _LOCK:
            conn = connect()
            try:
                cur = conn.execute("DELETE FROM pack_record WHERE id=?", (int(pack_id),))
                conn.commit()
            finally:
                conn.close()
        if cur.rowcount <= 0:
            raise PackError("记录不存在|record not found")
    except (sqlite3.Error, TypeError, ValueError) as e:
        raise PackError("打包记录删除失败: %s|failed to delete record: %s" % (e, e))


def prune_history(keep=HISTORY_KEEP):
    """裁剪最旧的打包记录(正常由 record_finish 触发); 失败仅告警"""
    try:
        with _LOCK:
            conn = connect()
            try:
                conn.execute(
                    "DELETE FROM pack_record WHERE id NOT IN"
                    " (SELECT id FROM pack_record ORDER BY created_at DESC, id DESC LIMIT ?)",
                    (max(1, int(keep)),))
                conn.commit()
            finally:
                conn.close()
    except sqlite3.Error as e:
        log.warning("打包记录裁剪失败: %s", e)


# ---------------------------------------------------------------- 打包日志

def log_add(pack_id, level, stage, message):
    """追加一条打包过程日志; 失败仅告警"""
    try:
        with _LOCK:
            conn = connect()
            try:
                conn.execute(
                    "INSERT INTO pack_log(pack_id, ts, level, stage, message) VALUES (?,?,?,?,?)",
                    (int(pack_id), _now(), str(level or "info"),
                     str(stage or "")[:100], str(message or "")[:2000]))
                conn.commit()
            finally:
                conn.close()
    except (sqlite3.Error, TypeError, ValueError) as e:
        log.warning("打包日志写入失败(不影响打包): %s", e)


def logs_for(pack_id):
    """一次打包的全部过程日志(时间正序); 数据库异常抛 PackError"""
    try:
        conn = connect()
        try:
            return [dict(r) for r in conn.execute(
                "SELECT id, ts, level, stage, message FROM pack_log WHERE pack_id=?"
                " ORDER BY id", (int(pack_id),))]
        finally:
            conn.close()
    except (sqlite3.Error, TypeError, ValueError) as e:
        raise PackError("打包日志读取失败: %s|failed to read pack logs: %s" % (e, e))


class LoggedProgress:
    """PackProgress 代理: 阶段切换 / 压缩文件 / 完成 / 失败同步落 pack_log,
    其余属性与方法全部透传给真实进度对象(打包核心不感知存储层存在)。
    注意 /api/progress 轮询读的仍是原始进度对象, 本代理只加写入不拦读取。"""

    def __init__(self, inner, pack_id):
        self._inner = inner
        self._pid = pack_id
        self._stage = None

    def stage(self, s):
        self._inner.stage(s)
        if s != self._stage:   # 同阶段重复调用不重复落行
            self._stage = s
            log_add(self._pid, "info", s, "")

    def file(self, name, size):
        self._inner.file(name, size)
        log_add(self._pid, "info", "压缩打包", str(name))

    def finish(self, result):
        self._inner.finish(result)
        log_add(self._pid, "info", "完成", "打包完成: %s (%s MB)" % (
            result.get("name", ""), result.get("size_mb", "")))

    def fail(self, err):
        self._inner.fail(err)
        log_add(self._pid, "error", "失败", str(err))

    def __getattr__(self, name):
        return getattr(self._inner, name)


# ---------------------------------------------------------------- 配置模板

def template_save(name, config, remark=""):
    """按名称保存/覆盖整套配置模板, 返回模板 id; 名称与体积校验抛 PackError"""
    name = str(name or "").strip()
    if not name:
        raise PackError("模板名称不能为空|template name is required")
    if len(name) > 64:
        raise PackError("模板名称过长(不超过 64 字符)|template name too long (max 64)")
    if not isinstance(config, dict):
        raise PackError("配置必须是 JSON 对象|config must be a JSON object")
    try:
        body = json.dumps(config, ensure_ascii=False)
    except (TypeError, ValueError) as e:
        raise PackError("配置无法序列化为 JSON: %s|config not JSON-serializable: %s" % (e, e))
    if len(body.encode("utf-8")) > TEMPLATE_MAX_BYTES:
        raise PackError("配置体积超过 512KB 上限|config exceeds 512KB limit")
    try:
        sha = canonical_config_sha(config)
    except Exception:
        sha = ""   # 指纹算不出来不影响保存(配置缺关键字段时), 指纹留空即可
    now = _now()
    try:
        with _LOCK:
            conn = connect()
            try:
                row = conn.execute("SELECT id FROM config_template WHERE name=?",
                                   (name,)).fetchone()
                if row:   # 手动 upsert: 兼容旧版 SQLite(无 ON CONFLICT)
                    conn.execute(
                        "UPDATE config_template SET config_json=?, config_sha=?, remark=?,"
                        " updated_at=? WHERE id=?", (body, sha, str(remark or ""), now, row["id"]))
                    tid = row["id"]
                else:
                    cur = conn.execute(
                        "INSERT INTO config_template(name, config_json, config_sha, remark,"
                        " created_at, updated_at) VALUES (?,?,?,?,?,?)",
                        (name, body, sha, str(remark or ""), now, now))
                    tid = cur.lastrowid
                conn.commit()
                return tid
            finally:
                conn.close()
    except sqlite3.Error as e:
        raise PackError("模板保存失败: %s|failed to save template: %s" % (e, e))


def template_list():
    """模板清单(不含配置正文, 列表轻量); 数据库异常抛 PackError"""
    try:
        conn = connect()
        try:
            return [dict(r) for r in conn.execute(
                "SELECT id, name, config_sha, remark, created_at, updated_at"
                " FROM config_template ORDER BY updated_at DESC, id DESC")]
        finally:
            conn.close()
    except sqlite3.Error as e:
        raise PackError("模板列表读取失败: %s|failed to list templates: %s" % (e, e))


def template_get(tid):
    """取单个模板全文; 不存在或正文损坏抛 PackError"""
    try:
        conn = connect()
        try:
            row = conn.execute(
                "SELECT id, name, config_json, config_sha, remark, created_at, updated_at"
                " FROM config_template WHERE id=?", (int(tid),)).fetchone()
        finally:
            conn.close()
    except (sqlite3.Error, TypeError, ValueError) as e:
        raise PackError("模板读取失败: %s|failed to load template: %s" % (e, e))
    if row is None:
        raise PackError("模板不存在|template not found")
    out = dict(row)
    try:
        out["config"] = json.loads(out.pop("config_json"))
    except (TypeError, ValueError):
        raise PackError("模板配置损坏(非 JSON)|template config corrupted")
    return out


def template_delete(tid):
    """删除模板; 不存在时报错"""
    try:
        with _LOCK:
            conn = connect()
            try:
                cur = conn.execute("DELETE FROM config_template WHERE id=?", (int(tid),))
                conn.commit()
            finally:
                conn.close()
        if cur.rowcount <= 0:
            raise PackError("模板不存在|template not found")
    except (sqlite3.Error, TypeError, ValueError) as e:
        raise PackError("模板删除失败: %s|failed to delete template: %s" % (e, e))
