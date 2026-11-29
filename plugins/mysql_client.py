# -*- coding: utf-8 -*-
"""
MySQL 客户端插件(仅命令行工具, 不部署数据库服务端)

适用场景: 目标服务器上只需要 mysql / mysqldump 命令连接(远程)MySQL 数据库,
不需要本地跑一个完整的数据库实例。

镜像复用 MySQL 8.0 服务端同一份 tar(客户端兼容连接 5.7 / 8.0 服务端), 无需新物料:
  warehouse/images/mysql/8.0.46/amd64.tar
  warehouse/images/mysql/8.0.46/arm64.tar

容器形态: host 网络 + sleep infinity 常驻轻容器(无端口映射, 空闲内存占用极小),
deploy.sh 会额外在 /usr/local/bin 安装 mysql / mysqldump 包装命令, 服务器上直接:
  mysql -h<数据库IP> -P3306 -uroot -p
  mysqldump -h<数据库IP> ... > dump.sql
"""
from packerlib.util import svc_image

SERVICE_KEY = "mysql_client"

META = {
    "cat": "db",
    "label": "MySQL 客户端|MySQL Client",
    "image": "mysql",
    "tag": "8.0.46",
    "color": "#00758f",
    "data_dir": "",                        # 无持久化数据卷, manifest 不生成 data/log 目录
    "supported_arch": ["amd64", "arm64"],
    "images": {
        "amd64": "warehouse/images/mysql/8.0.46/amd64.tar",
        "arm64": "warehouse/images/mysql/8.0.46/arm64.tar",
    },
    "ports": [],
    "secrets": [],
    "note": "仅安装 mysql/mysqldump 命令行客户端, 不部署数据库服务端; 可连接 5.7/8.0 的 MySQL|Client-only mysql/mysqldump CLI, no database server; connects to MySQL 5.7/8.0",
}


def compose_block(cfg, ports, ctx):
    # host 网络可直连任意外部数据库; 因此不加入 app-network(两种网络模式互斥)
    return """
  %(svc)s:
    image: %(image)s
    container_name: %(svc)s
    restart: always
    network_mode: host
    environment:
      TZ: ${TZ}
    entrypoint: ["sleep", "infinity"]
    healthcheck:
      test: ["CMD", "mysql", "--version"]
      interval: 30s
      timeout: 5s
      retries: 3
      start_period: 10s""" % {
        "svc": SERVICE_KEY,
        "image": svc_image(cfg, SERVICE_KEY, META),
    }


def summary_lines(cfg, ports, ctx):
    return [
        "MySQL 客户端  mysql/mysqldump 命令已就绪, 连接示例: mysql -h<数据库IP> -P3306 -uroot -p"
        " (亦可 docker exec -it mysql_client mysql ...)|"
        "MySQL Client  mysql/mysqldump ready, e.g.: mysql -h<db-host> -P3306 -uroot -p"
        " (or: docker exec -it mysql_client mysql ...)",
    ]
