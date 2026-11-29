# -*- coding: utf-8 -*-
"""
Kafka UI 插件 (Kafka 可视化管理, 连接同网络的 kafka 服务)

镜像 tar 放置位置:
  warehouse/images/kafka-ui/v0.7.2/amd64.tar
  warehouse/images/kafka-ui/v0.7.2/arm64.tar
"""
from packerlib.util import svc_image

SERVICE_KEY = "kafka-ui"

META = {
    "cat": "cache",
    "label": "Kafka UI",
    "image": "provectuslabs/kafka-ui",
    "tag": "v0.7.2",
    "color": "#0F6FFF",
    "data_dir": "kafka-ui",
    "supported_arch": ["amd64", "arm64"],
    "images": {
        "amd64": "warehouse/images/kafka-ui/v0.7.2/amd64.tar",
        "arm64": "warehouse/images/kafka-ui/v0.7.2/arm64.tar",
    },
    "ports": [
        {"key": "ui", "label": "Kafka UI 端口|Kafka UI port", "default": 18092, "container": 8080},
    ],
    "secrets": [
        {"key": "KAFKA_UI_USER", "label": "Kafka UI 登录账号|Kafka UI login username",
         "default": "admin", "services": ["kafka-ui"], "secret": False},
        {"key": "KAFKA_UI_PASSWORD", "label": "Kafka UI 登录密码|Kafka UI login password",
         "default": "Ku9#pL3nBv@Wt6yY", "services": ["kafka-ui"], "secret": True},
    ],
    # 硬依赖: 直连 Kafka bootstrap(kafka:9092 或集群/多机节点), 不选 Kafka 会生成连不上的配置
    "requires": ["kafka"],
    "note": "需与 Kafka 同选; 自动连接 kafka:9092, 控制台带登录鉴权, 浏览器打开 http://ip:18092",
}


def compose_block(cfg, ports, ctx):
    mh = (cfg.get("multihost") or {}).get("kafka") or {}
    multihost = (cfg.get("topology") or {}).get("kafka") == "cluster" and bool(mh.get("enabled"))
    if multihost:
        # 多机: bootstrap 为节点 IP:互联端口 列表, Kafka 不在本机无 depends_on
        servers = cfg.get("servers") or []
        inter = ports.get("kafka_mh_inter", 9092)
        bootstrap = ",".join("%s:%d" % (servers[i]["ip"], inter) for i in mh.get("brokers", []))
        depends = ""
    else:
        cluster = (cfg.get("topology") or {}).get("kafka") == "cluster"
        bootstrap = "kafka1:9092" if cluster else "kafka:9092"
        depends = "kafka1" if cluster else "kafka"
    return """
  %(svc)s:
    image: %(image)s
    container_name: kafka-ui
    restart: always
    environment:
      TZ: ${TZ}
      DYNAMIC_CONFIG_ENABLED: "true"
      KAFKA_CLUSTERS_0_NAME: local
      KAFKA_CLUSTERS_0_BOOTSTRAPSERVERS: %(bootstrap)s
      # 控制台登录鉴权(LOGIN_FORM)
      AUTH_TYPE: "LOGIN_FORM"
      SPRING_SECURITY_USER_NAME: ${KAFKA_UI_USER}
      SPRING_SECURITY_USER_PASSWORD: ${KAFKA_UI_PASSWORD}
%(depends)s    ports:
      - "%(port)d:8080"
    networks:
      - app-network""" % {
        "svc": SERVICE_KEY,
        "image": svc_image(cfg, SERVICE_KEY, META),
        "port": ports["ui"],
        "bootstrap": bootstrap,
        "depends": ("    depends_on:\n      - %s\n" % depends) if depends else "",
    }


def env_lines(cfg, ports, ctx):
    u = str(ctx["secrets"].get("KAFKA_UI_USER", "admin"))
    v = str(ctx["secrets"].get("KAFKA_UI_PASSWORD", ""))
    qv = '"%s"' % v if ("#" in v or " " in v) else v
    return ["KAFKA_UI_USER=%s" % u, "KAFKA_UI_PASSWORD=%s" % qv]


def manifest_lines(cfg, ports, ctx):
    # 容器内无健康检查(镜像无 wget/curl), 用宿主机 HTTP 实测兜底; 登录页 302/200 均算通过
    return ['HEALTH_HTTP+=("kafka-ui|http://127.0.0.1:%d")' % ports["ui"]]


def summary_lines(cfg, ports, ctx):
    return ["Kafka UI       http://__IP__:%d  (登录账号 admin 或 .env 中 KAFKA_UI_USER)|Kafka UI       http://__IP__:%d  (login admin or KAFKA_UI_USER in .env)" % (ports["ui"], ports["ui"])]
