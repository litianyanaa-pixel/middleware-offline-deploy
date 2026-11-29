# -*- coding: utf-8 -*-
"""物料快照(manifest.material_snapshot)测试: 镜像 tar / docker·compose 安装包 /
K8s 集群物料逐项登记, 缺料不造假行, 任何异常只削减快照绝不外抛。

边界说明: validate_config/cluster_materials 的真实逻辑由 test_packer/
test_cluster_lifecycle 覆盖, 这里 monkeypatch 成受控桩, 聚焦快照装配本身。
"""
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from packerlib import manifest  # noqa: E402


@pytest.fixture(autouse=True)
def fake_base(tmp_path, monkeypatch):
    """BASE_DIR 指到临时仓库; validate_config 直通(真实校验不属于本单测边界)"""
    monkeypatch.setattr(manifest, "BASE_DIR", tmp_path)
    monkeypatch.setattr(manifest, "validate_config", lambda cfg, cat: (cfg, []))
    img_dir = tmp_path / "warehouse" / "images" / "nginx" / "1.31.5"
    img_dir.mkdir(parents=True)
    img = img_dir / "amd64.tar"
    img.write_bytes(b"x" * (2 * 1048576))
    img.with_suffix(".tar.sha256").write_text("%s  %s\n" % ("a" * 64, img.name), encoding="utf-8")
    pkg = tmp_path / "warehouse" / "packages" / "x86_64"
    pkg.mkdir(parents=True)
    (pkg / "docker-29.8.0.tgz").write_bytes(b"d" * 1048576)
    (pkg / "docker-compose-linux-x86_64").write_bytes(b"c" * 1048576)
    return tmp_path


def _catalog():
    return {
        "docker": {"version": "29.8.0",
                   "packages": {"amd64": "warehouse/packages/x86_64/docker-29.8.0.tgz",
                                "arm64": "warehouse/packages/aarch64/missing.tgz"}},
        "compose": {"version": "2.39.x",
                    "packages": {"amd64": "warehouse/packages/x86_64/docker-compose-linux-x86_64"}},
        "services": {
            "nginx": {"image": "nginx", "tag": "1.31.5",
                      "images": {"amd64": "warehouse/images/nginx/1.31.5/amd64.tar",
                                 "arm64": "warehouse/images/nginx/1.31.5/arm64.tar"}},
            "redis": {"image": "redis", "tag": "7.2.4",
                      "images": {"amd64": "warehouse/images/redis/missing.tar"}},
        },
    }


def _cfg(**kw):
    cfg = {"project": "demo", "arch": "amd64", "services": ["nginx", "redis"],
           "db": {}, "cluster": {"enabled": False}}
    cfg.update(kw)
    return cfg


def test_snapshot_rows_images_and_installers(fake_base):
    """镜像行带版本短名与边车 sha256; docker/compose 安装包带版本; 缺料服务不造假行"""
    rows = manifest.material_snapshot(_cfg(), _catalog())
    by_svc = {r["service"]: r for r in rows}
    assert set(by_svc) == {"nginx", "docker", "compose"}   # redis 物料缺失: 跳过
    assert by_svc["nginx"]["ref"] == "nginx:1.31.5"
    assert by_svc["nginx"]["sha256"] == "a" * 64           # 读 .sha256 边车, 不全量哈希
    assert by_svc["nginx"]["size_mb"] == 2
    assert by_svc["docker"]["ref"] == "29.8.0" and by_svc["docker"]["size_mb"] == 1
    assert by_svc["compose"]["ref"] == "2.39.x"
    assert all(r["file"].replace("\\", "/").startswith("warehouse") for r in rows)


def test_snapshot_pure_cluster_no_installers(fake_base, monkeypatch):
    """纯集群包(services 空): 不带 docker/compose; 集群物料逐项登记, 目录行记聚合体积"""
    cache_dir = fake_base / "warehouse" / "cluster" / "cache" / "kube" / "amd64"
    cache_dir.mkdir(parents=True)
    (cache_dir / "kubeadm").write_bytes(b"a" * 1048576)
    (cache_dir / "kubelet").write_bytes(b"b" * 1048576)
    (fake_base / "kk").write_bytes(b"k" * (3 * 1048576))
    monkeypatch.setattr(manifest, "cluster_materials",
                        lambda cfg, cat: ([], [("cluster/kk", fake_base / "kk"),
                                               ("cluster/cache/kube/amd64", cache_dir)]))
    rows = manifest.material_snapshot(_cfg(services=[], cluster={"enabled": True}), _catalog())
    assert [r["service"] for r in rows] == ["cluster", "cluster"]
    assert rows[0]["ref"] == "cluster/kk" and rows[0]["size_mb"] == 3
    assert rows[1]["size_mb"] == 2   # 二进制缓存目录: 聚合文件体积
    assert rows[1]["file"].replace("\\", "/").endswith("cache/kube/amd64")


def test_snapshot_never_raises(fake_base, monkeypatch):
    """异常逐段吞掉: 集群物料函数抛错/空参数都不外抛, 最多损失快照行"""
    def _boom(cfg, cat):
        raise RuntimeError("boom")
    monkeypatch.setattr(manifest, "cluster_materials", _boom)
    assert manifest.material_snapshot(_cfg(services=[], cluster={"enabled": True}),
                                      _catalog()) == []
    assert manifest.material_snapshot({}, _catalog()) == []   # 空参数: 全段静默跳过


def test_snapshot_missing_installers_skipped(fake_base):
    """arm64 安装包缺失: 对应行跳过, 存在的 compose 行仍登记"""
    cat = _catalog()
    cat["compose"]["packages"]["arm64"] = cat["compose"]["packages"]["amd64"]
    rows = manifest.material_snapshot(_cfg(arch="arm64"), cat)
    by_svc = {r["service"]: r for r in rows}
    assert "docker" not in by_svc and "compose" in by_svc
    assert "nginx" not in by_svc   # arm64 镜像 tar 未造, 同样跳过
