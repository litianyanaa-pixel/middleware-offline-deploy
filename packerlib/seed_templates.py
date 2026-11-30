# -*- coding: utf-8 -*-
"""预置配置模板(种子数据): 「配置模板」抽屉开箱不应是空的, 首次建库时灌入
几个常用服务组合, 给用户一个"载入-补密码-打包"的可跑起点。

口径:
- 密码一律留空: 种子数据不夹带任何明文密码(与打包记录不落明文的隐私边界
  一致), 载入后由页面就绪度条引导补齐密码再打包;
- 端口取自服务目录声明(catalog.services[*].ports[].default), 不在这里硬编码
  第二份端口数字, 目录调整时种子自动跟随;
- 只组合"常用 + 低门槛"的服务, 冷门组合(多机拓扑/K8s 集群/Java 运行时等)
  留给用户按需配置, 种子里塞大而全反而增加理解成本。
"""
import json
from datetime import datetime

from .paths import log

# (模板名, 备注, 服务清单, nacos/xxljob 数据库来源配置)
# db 项: mode=local 表示"用本次部署的 MySQL 建库建表", 部署时自动导 SQL, 密码复用 root
_SEEDS = [
    ("常用后端栈 · MySQL+Redis+Nacos+XXL-Job",
     "Java 微服务最常用组合; Nacos/XXL-Job 用本次部署的 MySQL 8 建库, 载入后补齐密码即可打包",
     ["mysql8", "redis", "nacos", "xxljob"],
     {"nacos": {"mode": "local", "local_svc": "mysql8", "schema": "nacos"},
      "xxljob": {"mode": "local", "local_svc": "mysql8", "schema": "xxl_job"}}),
    ("最小验证包 · 仅 MySQL 8",
     "只想快速验证离线包/部署流程时的最小组合, 体积最小、打包最快",
     ["mysql8"], {}),
    ("Web 站点 · NGINX+Redis",
     "静态站点/反向代理 + 缓存; 反代站点可在打包器「反向代理」页继续添加",
     ["nginx", "redis"], {}),
    ("消息队列 · RabbitMQ 单机",
     "AMQP 5672 + 管理台 15672, 勾选后部署即带管理界面",
     ["rabbitmq"], {}),
    ("可观测性 · Prometheus+Grafana+Loki",
     "指标(Prometheus/_node-exporter/Alertmanager) + 日志(Loki/Promtail) + 面板(Grafana)",
     ["prometheus", "grafana", "node-exporter", "alertmanager", "loki", "promtail"], {}),
    ("检索 · Elasticsearch+Kibana",
     "ES 9200 + Kibana 5601, 常配 MySQL 客户端做外部库备份可另选",
     ["elasticsearch", "kibana"], {}),
]


def builtin_templates(catalog):
    """按服务目录展开种子清单 -> [{name, remark, config}]; 端口随目录默认值"""
    defaults = catalog.get("defaults") or {}
    out = []
    for name, remark, services, db in _SEEDS:
        ports = {}
        for s in services:
            for p in ((catalog.get("services") or {}).get(s) or {}).get("ports") or []:
                ports[p["key"]] = p.get("default")
        out.append({
            "name": name,
            "remark": remark,
            "config": {
                "schema_version": 1,
                "project": "demo",
                "arch": "amd64",
                "lang": "zh",
                "services": list(services),
                "ports": ports,
                "service_versions": {},
                "secrets": {},   # 密码留空: 载入后就绪度条会逐项提示补齐
                "deploy_dir": defaults.get("deploy_dir") or "/data/middleware",
                "docker_data_root": defaults.get("docker_data_root") or "/data/docker",
                "registry_mirrors": list(defaults.get("registry_mirrors") or []),
                "extra_ports": [],
                "backup": {},
                "db": dict(db),
                "topology": {},
                "servers": [],
                "java": {"enabled": False},
                "multihost": {},
                "replicas": {},
                "features": {},
                "cluster": {"enabled": False},
                "proxies": [],
                "nginx_extra_confs": [],
            },
        })
    return out


def seed_templates(conn):
    """把种子模板写入库(调用方保证幂等门槛); 返回写入条数。
    任何失败只告警不抛出 —— 种子是锦上添花, 不能挡住建库与打包。"""
    try:
        from .catalog import load_catalog
        now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        n = 0
        have = {r["name"] for r in conn.execute("SELECT name FROM config_template")}
        for t in builtin_templates(load_catalog()):
            if t["name"] in have:   # 用户已有同名模板: 不覆盖
                continue
            conn.execute(
                "INSERT INTO config_template(name, config_json, config_sha, remark,"
                " created_at, updated_at) VALUES (?,?,?,?,?,?)",
                (t["name"], json.dumps(t["config"], ensure_ascii=False),
                 "", t["remark"], now, now))
            n += 1
        conn.commit()
        if n:
            log.info("已预置 %d 个常用配置模板(可在「配置模板」抽屉载入/删除)", n)
        return n
    except Exception as e:   # noqa: BLE001 - 目录缺失/磁盘异常都不该挡住建库
        log.warning("预置配置模板写入失败(不影响使用): %s", e)
        return 0
