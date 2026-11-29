# -*- coding: utf-8 -*-
"""通用工具: 错误类型 / shell 转义 / 双语文案 / 校验正则 / 多机拓扑判定"""
import re


# ---------------------------------------------------------------- 基础工具

class PackError(Exception):
    """打包失败(用户可理解的错误)"""


def bash_quote(v):
    """单引号安全转义, 用于生成 manifest.sh"""
    return "'" + str(v).replace("'", "'\\''") + "'"


# ---------------------------------------------------------------- 多机部署(服务器池 + 角色分配)

IP_RE = re.compile(r"^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$")


def valid_ipv4(ip):
    m = IP_RE.match(str(ip or "").strip())
    if not m:
        return False
    return all(0 <= int(g) <= 255 for g in m.groups())


def is_multihost(cfg, svc):
    """某服务的集群形态是否为多机部署"""
    mh = (cfg.get("multihost") or {}).get(svc) or {}
    return bool(mh.get("enabled")) and cfg.get("topology", {}).get(svc) in ("cluster", "master-slave", "sentinel")


def has_multihost(cfg):
    return any(is_multihost(cfg, s) for s in ("kafka", "mysql8", "mysql57", "redis"))


def master_server_ip(cfg, svc):
    """多机 MySQL 主库节点 IP"""
    mh = (cfg.get("multihost") or {}).get(svc) or {}
    idx = mh.get("master")
    servers = cfg.get("servers") or []
    return servers[idx]["ip"] if isinstance(idx, int) and 0 <= idx < len(servers) else ""


def proxysql_name(cfg, svc):
    """ProxySQL 实例名: 只启用一个主从集群时保持 proxysql(兼容旧布局), 两个都启用时用 proxysql-<svc> 区分"""
    on = [s for s in ("mysql8", "mysql57") if ((cfg.get("features") or {}).get("proxysql_" + s))]
    return "proxysql" if len(on) <= 1 else "proxysql-" + svc


# ---------------------------------------------------------------- 服务多版本解析
# catalog 服务条目可选带 "versions": {"<版本>": {"images": {arch: relpath, ...}, ...}};
# tag/images 始终是默认版本。cfg["service_versions"] 记录用户选择(validate 规范化)。
# 没有 versions 的服务行为与从前完全一致。

def svc_version(cfg, svc, meta):
    """服务最终生效的镜像版本号: 用户选择了该服务 versions 中的版本则用之, 否则目录默认 tag"""
    versions = meta.get("versions") or {}
    chosen = (cfg.get("service_versions") or {}).get(svc)
    if chosen is not None and str(chosen) in versions:
        return str(chosen)
    return str(meta.get("tag") or "")


def svc_image(cfg, svc, meta):
    """镜像短名:版本 (compose image 行 / images.txt 短名统一走这里)"""
    return "%s:%s" % (meta["image"], svc_version(cfg, svc, meta))


def svc_images_rel(cfg, svc, meta, arch):
    """仓库镜像 tar 相对路径: 所选版本声明了自己的 images 则用之, 否则目录默认"""
    versions = meta.get("versions") or {}
    chosen = svc_version(cfg, svc, meta)
    imgs = (versions.get(chosen) or {}).get("images") or {}
    if imgs.get(arch):
        return imgs[arch]
    return (meta.get("images") or {}).get(arch)


def svc_sql_upgrades(cfg, svc, meta):
    """所选版本声明的 SQL 升级脚本(累计列表, 按声明顺序执行); 无声明返回空列表"""
    versions = meta.get("versions") or {}
    chosen = svc_version(cfg, svc, meta)
    return list((versions.get(chosen) or {}).get("sql_upgrades") or [])


def tr(text, lang="zh"):
    """双语约定: 文案写作 "中文|English", 按 lang 取半边; 无竖线时原样返回"""
    s = str(text)
    if "|" in s:
        zh, _, en = s.partition("|")
        return (en if lang == "en" else zh).strip()
    return s


def env_quote(v):
    """生成 .env 值: 含 # 时加双引号(值字符集已禁止双引号/反斜杠/$)"""
    v = str(v)
    if "#" in v or " " in v:
        return '"%s"' % v
    return v


PASSWORD_RE = re.compile(r"^[A-Za-z0-9@#%*+=_.:/~-]+$")


USERNAME_RE = re.compile(r"^[A-Za-z0-9_.-]+$")


# Webhook 地址: 允许常规 URL 字符(含 & ? = : /), 禁止空格与 shell 危险字符

WEBHOOK_RE = re.compile(r"^[A-Za-z0-9@#%*+=_./:?!&(),;~\[\]-]+$")


PROJECT_RE = re.compile(r"^[a-z][a-z0-9-]{1,40}$")


LINUX_PATH_RE = re.compile(r"^/[A-Za-z0-9_./-]*$")


MIRROR_RE = re.compile(r"^https?://[A-Za-z0-9_.:/-]+$")


# Kafka KRaft 集群 ID: 单机 3 节点集群(plugins/kafka.py)与多机 broker(multinode.py)共用,
# 同一 ID 才算同一个集群 — 单一来源, 改动只需改这里
KRAFT_CLUSTER_ID = "iZWRiSqjZAlYwlKEqHFQWI"
