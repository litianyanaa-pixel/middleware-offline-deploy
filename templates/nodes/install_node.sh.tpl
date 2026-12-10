#!/usr/bin/env bash
# 由 packer.py 自动生成 — 节点 @@NAME@@ 安装脚本 (自包含, 可重复执行)
set -euo pipefail
cd "$(dirname "$0")"
NODE_NAME=@@NAME@@
HEALTH_WAIT=(@@HEALTH_WAIT@@)
POST_SQL=(@@POST_SQL@@)
BACKUP_CRON=@@BACKUP_CRON@@@@BACKUP_VARS@@

log(){ printf '[node-%s] %s\n' "$NODE_NAME" "$*"; }
warn(){ printf '[node-%s] 警告: %s\n' "$NODE_NAME" "$*" >&2; }
die(){ printf '[node-%s] 错误: %s\n' "$NODE_NAME" "$*" >&2; exit 1; }

@@JAVA_SH@@

# ---- Docker 自举: 节点未装 Docker 时从分发的离线包安装 (distribute.sh 已把包根
# packages/<架构>/docker-*.tgz 传到本目录 packages/ 下; unit/daemon.json 与主部署机同款)。
# 与 deploy.sh 安装段同源: overlay2 + systemd cgroup + 日志轮转 + live-restore。
DOCKER_DATA_ROOT=@@DDROOT@@
if ! command -v docker >/dev/null 2>&1; then
  BOOT_TGZ="$(ls ./packages/docker-*.tgz 2>/dev/null | head -1 || true)"
  if [ -n "$BOOT_TGZ" ] && command -v systemctl >/dev/null 2>&1; then
    log "本机未安装 Docker, 自举安装 ($(basename "$BOOT_TGZ"))..."
    case ":$PATH:" in *:/usr/local/bin:*) ;; *) export PATH="/usr/local/bin:$PATH" ;; esac
    BTMP="$(mktemp -d)"
    tar -xzf "$BOOT_TGZ" -C "$BTMP"
    install -m 755 "$BTMP"/docker/* /usr/local/bin/
    cat > /etc/systemd/system/containerd.service <<'EOF'
[Unit]
Description=containerd container runtime
After=network.target

[Service]
ExecStartPre=/sbin/modprobe overlay
ExecStart=/usr/local/bin/containerd
Delegate=yes
KillMode=process
Restart=always
RestartSec=5
LimitNOFILE=1048576
LimitNPROC=infinity
LimitCORE=infinity

[Install]
WantedBy=multi-user.target
EOF
    cat > /etc/systemd/system/docker.service <<'EOF'
[Unit]
Description=Docker Application Container Engine
After=network-online.target containerd.service firewalld.service
Wants=network-online.target

[Service]
Type=notify
ExecStart=/usr/local/bin/dockerd
ExecReload=/bin/kill -s HUP $MAINPID
TimeoutSec=0
RestartSec=2
Restart=always
StartLimitBurst=3
StartLimitInterval=60s
LimitNOFILE=infinity
LimitNPROC=infinity
LimitCORE=infinity
TasksMax=infinity
Delegate=yes
KillMode=process

[Install]
WantedBy=multi-user.target
EOF
    if [ ! -f /etc/docker/daemon.json ]; then
      mkdir -p /etc/docker
      cat > /etc/docker/daemon.json <<EOF
{
  "data-root": "${DOCKER_DATA_ROOT}",
  "storage-driver": "overlay2",
  "exec-opts": ["native.cgroupdriver=systemd"],
  "log-driver": "json-file",
  "log-opts": { "max-size": "100m", "max-file": "3" },
  "live-restore": true
}
EOF
      log "daemon.json 已写入 (data-root=${DOCKER_DATA_ROOT})"
    else
      warn "已存在 /etc/docker/daemon.json, 保持不变"
    fi
    systemctl daemon-reload
    systemctl enable --now containerd docker >/dev/null 2>&1 || true
    sleep 2
    rm -rf "$BTMP"
    if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
      log "Docker 自举完成 ($(docker -v 2>/dev/null | awk '{print $3}' | tr -d ','))"
    else
      die "Docker 自举失败, 请执行 journalctl -u docker 排查后重跑本脚本"
    fi
  fi
fi
command -v docker >/dev/null 2>&1 || die "本机未安装 Docker(节点包内无 packages/docker-*.tgz 可自举), 请先安装 Docker 再执行"
docker compose version >/dev/null 2>&1 || docker-compose version >/dev/null 2>&1 \
  || die "缺少 Docker Compose, 请先安装"

set -a; source ./.env; set +a

# 桥接配置目录: 包内 conf/<svc>/* -> 部署目录 <svc>/* (与主部署机 deploy.sh 同规则)
if [ -d ./conf ]; then
  for d in ./conf/*/; do
    [ -d "$d" ] || continue
    name="$(basename "$d")"
    mkdir -p "./$name"
    cp -a "$d/." "./$name/"
  done
fi

# 预建数据/日志目录并收紧属主 (compose 挂载点; 权限不匹配会导致容器写不进)
for d in @@DATA_DIRS@@; do
  [ -z "$d" ] && continue
  mkdir -p "./$d"
done
for d in @@CHOWN_DIRS@@; do
  [ -z "$d" ] && continue
  case "$d" in
    *:*) dir="${d%%:*}"; uid="${d##*:}" ;;
    *)   dir="$d"; uid="999" ;;
  esac
  [ -e "./$dir" ] && chown -R "$uid:$uid" "./$dir" 2>/dev/null \
    || log "  提示: chown $uid:$uid $dir 未生效(可忽略, 视节点用户而定)"
done

log "加载节点镜像..."
for tar in images/*.tar; do
  [ -f "$tar" ] || { log "无镜像文件"; break; }
  docker load -i "$tar" >/dev/null && log "  $(basename "$tar") 已加载"
done
# 镜像源前缀重打标(离线机 compose 按原生短名取镜像, 不重打标会触发联网拉取失败)
if [ -f images/retag-mirrors.sh ]; then
  bash images/retag-mirrors.sh images.txt
fi

log "启动容器..."
if docker compose version >/dev/null 2>&1; then
  docker compose up -d
else
  docker-compose up -d
fi

log "等待容器健康 (最长 10 分钟)..."
for cn in "${HEALTH_WAIT[@]}"; do
  [ -n "$cn" ] || continue   # 空占位条目(无健康检查服务的节点)
  for i in $(seq 1 120); do
    st="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cn" 2>/dev/null || echo missing)"
    case "$st" in healthy|running) break;; esac
    [ "$i" = 120 ] && die "$cn 健康检查超时 (当前状态: $st)"
    sleep 5
  done
  log "  $cn 就绪 ($st)"
done

if [ "${#POST_SQL[@]}" -gt 0 ] && [ -n "${POST_SQL[0]:-}" ]; then
  # compose 的 mysqladmin ping 健康检查在首启初始化的临时 server 阶段也会通过,
  # 必须再用真实鉴权探活等 root 可用, 否则下面的 SQL 撞上初始化中的库必 Access denied
  WAITED=" "
  for entry in "${POST_SQL[@]}"; do
    cn="${entry%|*}"
    case "$WAITED" in *" $cn "*) continue ;; esac
    log "等待 $cn 可用(账号鉴权, 首次初始化可达数分钟)..."
    ok=""
    for i in $(seq 1 100); do
      if docker exec -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" "$cn" mysql -uroot -N -e "SELECT 1;" >/dev/null 2>&1; then
        ok=1; break
      fi
      sleep 3
    done
    [ -n "$ok" ] || die "$cn 初始化超时(root 鉴权不可用), 请 docker logs $cn 排查后重跑本脚本"
    log "  $cn 可用"
    WAITED="$WAITED$cn "
  done
  log "执行初始化 SQL..."
  for entry in "${POST_SQL[@]}"; do
    cn="${entry%|*}"; sql="${entry#*|}"
    docker exec -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" "$cn" mysql -uroot -e "$sql" \
      || die "初始化 SQL 执行失败: ${sql:0:60}..."
    log "  $cn SQL 完成"
  done
fi

if [ -n "$BACKUP_CRON" ] && [ -f backup.sh ] && [ -f backup.conf ]; then
  log "配置定时备份: $BACKUP_CRON"
  chmod +x backup.sh && chmod 600 backup.conf
  INST_DIR="$(pwd)"
  # 行尾 # mw-backup 标记与主部署机 deploy.sh 同规: uninstall.sh 靠它清理节点备份 crontab
  CRON_LINE="$BACKUP_CRON /bin/bash $INST_DIR/backup.sh >> $INST_DIR/backup.log 2>&1 # mw-backup"
  # 备份属辅助功能: cron 未装(minimal 系统常见)或 crontab 写失败时 warn 降级并给出手动行,
  # 不让已就绪的节点判死(此前无 crontab 命令时 set -e 裸退 exit 1 且无任何提示)
  if command -v crontab >/dev/null 2>&1; then
    (crontab -l 2>/dev/null | grep -vF "$INST_DIR/backup.sh" ; echo "$CRON_LINE") | crontab - \
      || warn "crontab 写入失败, 请手动安装: $CRON_LINE"
  else
    warn "本机无 crontab 命令(未装 cron?), 定时备份未配置; 安装 cronie 后重跑本脚本或手动添加: $CRON_LINE"
  fi
  mkdir -p "$BACKUP_DIR"
fi

log "节点 $NODE_NAME 安装完成"
docker compose ps --format 'table {{.Name}}\t{{.Status}}' 2>/dev/null || docker ps
