# -*- coding: utf-8 -*-
"""
从一台有 Docker 的服务器远程拉取镜像并保存为离线 tar, 补齐打包机仓库物料。

场景: 打包机(Windows/无 Docker)要为新版本出离线包, 但仓库缺对应镜像 tar;
找任意一台可 SSH 且装有 Docker 的服务器执行 docker pull + docker save, 经 SFTP 拉回本地。

用法(密码经环境变量传入, 不落盘):
  set QA_SSH_PASSWORD=<密码>
  python tools/fetch_images.py --host 10.100.x.x --image redis:8.10.3 ^
      --out warehouse/images/redis/8.10.3/amd64.tar [--platform linux/amd64] [--user root]

可选多镜像: --image 可重复; --out 省略时按 warehouse/images/auto/<镜像安全名>.tar 落盘。
arm64: --platform linux/arm64 在 amd64 宿主机上同样可以拉取/保存(只是取清单与层, 不需运行)。
"""
import argparse
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))


def main():
    ap = argparse.ArgumentParser(description="远程 Docker 拉镜像 -> 仓库离线 tar")
    ap.add_argument("--host", required=True, help="Docker 宿主机地址")
    ap.add_argument("--user", default="root")
    ap.add_argument("--port", type=int, default=22)
    ap.add_argument("--image", action="append", required=True, help="镜像引用, 可重复")
    ap.add_argument("--platform", default="linux/amd64")
    ap.add_argument("--out", action="append", default=[], help="仓库相对/绝对输出路径, 与 --image 一一对应或省略")
    ap.add_argument("--ssh-password-env", default="QA_SSH_PASSWORD")
    args = ap.parse_args()

    password = os.environ.get(args.ssh_password_env, "")
    if not password:
        print("[fetch] 未设置环境变量 %s" % args.ssh_password_env, file=sys.stderr)
        return 2
    try:
        import paramiko
    except ImportError:
        print("[fetch] 需要 paramiko: pip install paramiko", file=sys.stderr)
        return 2

    outs = list(args.out)
    while len(outs) < len(args.image):
        safe = args.image[len(outs)].replace("/", "_").replace(":", "_")
        outs.append(str(ROOT / "warehouse" / "images" / "auto" / ("%s.tar" % safe)))

    # 与打包器 gen_pull_script 同源: 直连失败时逐个尝试国内镜像源(拉源镜像后重打标回原名)
    MIRRORS = ("docker.1ms.run", "docker.1panel.live", "docker.xuanyuan.me")

    ssh = paramiko.SSHClient()
    ssh.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    ssh.connect(args.host, port=args.port, username=args.user, password=password,
                timeout=20, banner_timeout=20, auth_timeout=20)
    try:
        for image, out_rel in zip(args.image, outs):
            out_path = Path(out_rel)
            if not out_path.is_absolute():
                out_path = ROOT / out_rel
            out_path.parent.mkdir(parents=True, exist_ok=True)
            remote_tar = "/tmp/%s.tar.gz" % image.replace("/", "_").replace(":", "_")

            def run(cmd, check=True):
                _, stdout, stderr = ssh.exec_command(cmd, timeout=1800)
                code = stdout.channel.recv_exit_status()
                tail = (stdout.read() + stderr.read()).decode("utf-8", "replace").strip()[-800:]
                if check and code != 0:
                    raise SystemExit("[fetch] 远端命令失败(%d): %s\n%s" % (code, cmd, tail))
                if tail:
                    print("  [远端] " + tail[-400:])
                return code

            print("[fetch] pull %s (%s) @%s ..." % (image, args.platform, args.host))
            if run("docker pull --platform %s %s" % (args.platform, image), check=False) != 0:
                pulled = False
                for mirror in MIRRORS:
                    ref = "%s/%s" % (mirror, image)
                    print("[fetch] 直连失败, 尝试镜像源 %s" % mirror)
                    if run("docker pull --platform %s %s" % (args.platform, ref), check=False) == 0:
                        run("docker tag %s %s && docker rmi %s" % (ref, image, ref))
                        pulled = True
                        break
                if not pulled:
                    raise SystemExit("[fetch] 所有来源均拉取失败: %s" % image)
            print("[fetch] save -> %s" % remote_tar)
            run("docker save %s | gzip > %s" % (image, remote_tar))
            run("ls -l %s" % remote_tar, check=False)
            sftp = ssh.open_sftp()
            print("[fetch] sftp -> %s" % out_path)
            sftp.get(remote_tar, str(out_path))
            sftp.remove(remote_tar)
            sftp.close()
            print("[fetch] 完成: %s (%.1f MB)" % (out_path, out_path.stat().st_size / 1048576))
    finally:
        ssh.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
