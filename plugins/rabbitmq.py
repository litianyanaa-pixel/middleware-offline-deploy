# -*- coding: utf-8 -*-
"""
RabbitMQ 中间件插件 (management 版, 含控制台)

镜像 tar 放置位置:
  warehouse/images/rabbitmq/4.3.5-management/amd64.tar
  warehouse/images/rabbitmq/4.3.5-management/arm64.tar
  warehouse/images/rabbitmq/4.4.0-management/{amd64,arm64}.tar   # 多版本(卡片可选)
"""
from packerlib.util import svc_image, env_quote

SERVICE_KEY = "rabbitmq"

META = {
    "cat": "cache",
    "label": "RabbitMQ",
    "image": "rabbitmq",
    "tag": "4.3.5-management",
    "color": "#FF6600",
    "data_dir": "rabbitmq",
    "supported_arch": ["amd64", "arm64"],
    "images": {
        "amd64": "warehouse/images/rabbitmq/4.3.5-management/amd64.tar",
        "arm64": "warehouse/images/rabbitmq/4.3.5-management/arm64.tar",
    },
    "versions": {
        "4.3.5-management": {
            "images": {
                "amd64": "warehouse/images/rabbitmq/4.3.5-management/amd64.tar",
                "arm64": "warehouse/images/rabbitmq/4.3.5-management/arm64.tar",
            }
        },
        "4.4.0-management": {
            "images": {
                "amd64": "warehouse/images/rabbitmq/4.4.0-management/amd64.tar",
                "arm64": "warehouse/images/rabbitmq/4.4.0-management/arm64.tar",
            }
        },
    },
    "ports": [
        {"key": "amqp", "label": "AMQP 端口|AMQP port",       "default": 5672,  "container": 5672},
        {"key": "mgmt", "label": "管理控制台端口|Management console port", "default": 15672, "container": 15672},
    ],
    "secrets": [
        {"key": "RABBITMQ_USER",     "label": "RabbitMQ 账号|RabbitMQ username",     "default": "admin",             "services": ["rabbitmq"], "secret": False},
        {"key": "RABBITMQ_PASSWORD", "label": "RabbitMQ 密码|RabbitMQ password",     "default": "aFeP#iNVGj39hCZ7",  "services": ["rabbitmq"], "secret": True},
    ],
    "note": "控制台 http://ip:15672, AMQP 端口 5672; 账号密码见 .env|Console http://ip:15672, AMQP port 5672; credentials in .env",
}


def compose_block(cfg, ports, ctx):
    return """
  %(svc)s:
    image: %(image)s
    container_name: %(svc)s
    restart: always
    environment:
      TZ: ${TZ}
      RABBITMQ_DEFAULT_USER: ${RABBITMQ_USER}
      RABBITMQ_DEFAULT_PASS: ${RABBITMQ_PASSWORD}
    ports:
      - "%(amqp)d:5672"
      - "%(mgmt)d:15672"
%(extra_ports)s    volumes:
      - ./rabbitmq/data:/var/lib/rabbitmq
    healthcheck:
      test: ["CMD-SHELL", "rabbitmq-diagnostics -q ping"]
      interval: 15s
      timeout: 10s
      retries: 8
      start_period: 60s
    networks:
      - app-network""" % {
        "svc": SERVICE_KEY,
        "image": svc_image(cfg, SERVICE_KEY, META),
        "amqp": ports["amqp"],
        "mgmt": ports["mgmt"],
        "extra_ports": ctx["extra_ports_lines"](SERVICE_KEY),
    }


def env_lines(cfg, ports, ctx):
    return [
        "RABBITMQ_USER=%s" % env_quote(ctx["secrets"].get("RABBITMQ_USER", "")),
        "RABBITMQ_PASSWORD=%s" % env_quote(ctx["secrets"].get("RABBITMQ_PASSWORD", "")),
    ]


def summary_lines(cfg, ports, ctx):
    return ["RabbitMQ      http://__IP__:%d  控制台 (AMQP __IP__:%d, 账号见 .env)|RabbitMQ      http://__IP__:%d  console (AMQP __IP__:%d, credentials in .env)" % (ports["mgmt"], ports["amqp"], ports["mgmt"], ports["amqp"])]
