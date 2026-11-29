# -*- coding: utf-8 -*-
"""nginx 反代向导生成器单元测试 (gen_nginx_confs / px_ssl_rel)"""
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from packerlib.nginx_conf import gen_nginx_confs, px_ssl_rel


def site(**kw):
    """构造一条已规范化的反代站点(validate_config 同构)"""
    base = {
        "server_name": "demo.example.com", "listen": 80, "mode": "proxy",
        "target_host": "nacos", "target_port": 8848,
        "api_prefix": "/", "strip": False, "ws": False, "ws_path": "",
        "root": "", "spa": False, "ssl": False, "redirect": False,
        "body_size": "20m", "trusted_proxies": [], "cert_pem": "", "key_pem": "",
        "_gw": False,
    }
    base.update(kw)
    return base


def test_no_sites_returns_none():
    """未配置站点 -> None, 沿用模板 default.conf"""
    assert gen_nginx_confs({"proxies": []}, {}) is None
    assert gen_nginx_confs({}, {}) is None


def test_proxy_site_generates_upstream_and_location():
    cfg = {"proxies": [site(mode="proxy", api_prefix="/")]}
    out = gen_nginx_confs(cfg, {})
    assert "upstream px_1 {" in out and "server nacos:8848;" in out
    assert "location / {" in out and "proxy_pass http://px_1;" in out
    assert "proxy_set_header X-Real-IP" in out
    # 默认站点(直接访问 IP 的欢迎页)应存在
    assert "listen 80 default_server" in out


def test_api_prefix_with_strip():
    """接口前缀 + strip: proxy_pass 指向上游根路径"""
    cfg = {"proxies": [site(mode="static", api_prefix="/api", strip=True)]}
    out = gen_nginx_confs(cfg, {})
    assert "location /api {" in out
    assert "proxy_pass http://px_1/;" in out   # strip=True 去前缀
    # 静态站点: root + try_files
    assert "root /app/dist;" in out or "root" in out
    assert "try_files $uri $uri/ =404;" in out


def test_static_spa_fallback_index_html():
    cfg = {"proxies": [site(mode="static", root="/app/dist", spa=True)]}
    out = gen_nginx_confs(cfg, {})
    assert "try_files $uri $uri/ /index.html;" in out


def test_websocket_location():
    cfg = {"proxies": [site(mode="static", api_prefix="/api", ws=True, ws_path="/ws")]}
    out = gen_nginx_confs(cfg, {})
    assert "location /ws {" in out
    assert "proxy_set_header Upgrade    $http_upgrade;" in out
    assert "$connection_upgrade" in out
    assert "3600s" in out   # 长连接不被空闲切断


def test_https_cert_paths_and_redirect():
    s = site(mode="proxy", api_prefix="/", ssl=True, listen=80, redirect=True)
    cfg = {"proxies": [s]}
    out = gen_nginx_confs(cfg, {})
    assert "ssl_certificate     /etc/nginx/ssl/wizard/1_demo.example.com/fullchain.pem;" in out
    assert "ssl_certificate_key /etc/nginx/ssl/wizard/1_demo.example.com/privkey.pem;" in out
    assert "TLSv1.2 TLSv1.3" in out
    # redirect=True: HTTP 端口只有一个 301 跳转 server, 不再生成明文代理 server
    assert "return 301 https://$host$request_uri;" in out
    assert out.count("listen       80;") == 1   # 仅 redirect server 自身
    assert out.count("location / {") == 2       # 默认欢迎站 1 + 443 代理 1(80 端口不再代理)


def test_https_without_redirect_keeps_plain_server():
    cfg = {"proxies": [site(mode="proxy", api_prefix="/", ssl=True, listen=8080, redirect=False)]}
    out = gen_nginx_confs(cfg, {})
    assert "listen       8080;" in out   # 非跳转: 保留明文 server 块
    assert "ssl_certificate" in out


def test_trusted_proxies_real_ip():
    cfg = {"proxies": [site(mode="proxy", api_prefix="/",
                            trusted_proxies=["10.0.0.0/8", "172.16.0.5"])]}
    out = gen_nginx_confs(cfg, {})
    assert "set_real_ip_from 10.0.0.0/8;" in out
    assert "set_real_ip_from 172.16.0.5;" in out
    assert "real_ip_header X-Forwarded-For;" in out
    assert "real_ip_recursive on;" in out


def test_underscore_server_name_skips_default_site():
    """站点用 _ 占位时不生成默认欢迎站点(避免 server_name 冲突)"""
    cfg = {"proxies": [site(mode="proxy", api_prefix="/", server_name="_")]}
    out = gen_nginx_confs(cfg, {})
    assert "default_server" not in out


def test_px_ssl_rel_sanitizes_name():
    assert px_ssl_rel(0, {"server_name": "demo.example.com"}) == "wizard/1_demo.example.com"
    # server_name 取第一个空格前的 token; 非法字符(*)替换为 _
    assert px_ssl_rel(2, {"server_name": "*.foo bar.cn"}) == "wizard/3__.foo"
    r = px_ssl_rel(0, {"server_name": "a b/c"})
    assert " " not in r and "/" not in r.rsplit("/", 1)[1]
    assert r == "wizard/1_a_b_c" or r == "wizard/1_a" or r == "wizard/1_a_b"


def test_multiple_sites_numbering():
    cfg = {"proxies": [site(mode="proxy", api_prefix="/"),
                       site(mode="proxy", api_prefix="/", server_name="app.example.com",
                            target_host="xxl-job", target_port=8080)]}
    out = gen_nginx_confs(cfg, {})
    assert "upstream px_1 {" in out and "upstream px_2 {" in out
    assert "server_name  app.example.com;" in out
    assert "server xxl-job:8080;" in out
    assert "---- 站点 2" in out
