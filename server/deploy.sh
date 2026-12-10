#!/usr/bin/env bash
#===============================================================================
#
#  中间件离线部署脚本(服务器端, 零交互)
#
#  本脚本由本地打包器(packer.py)生成到离线包内, 所有部署决策(中间件/端口/
#  密码/数据库/目录)已在打包时写入 manifest.sh, 服务器上不再问任何问题。
#
#  用法:  root 用户执行  ./deploy.sh
#         (多机包会自动分发安装 nodes/ 各节点; 未配免密且 MW_SSH_PASSWORD 未设时,
#          首次会提示输入一次节点 SSH 密码并自动配置免密; MW_SKIP_NODES=1 跳过自动分发)
#  特性:  幂等可重跑; 已装 Docker 则跳过; 已有部署配置自动备份
#  兼容:  bash 4.2+(CentOS 7); x86_64 / aarch64
#
#===============================================================================
set -euo pipefail

BASE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$BASE_DIR"

#------------------------------- 日志 -------------------------------
RED='\033[31m'; GREEN='\033[32m'; YELLOW='\033[33m'; CYAN='\033[36m'; NC='\033[0m'
log()  { echo -e "${GREEN}[INFO]${NC}  $*"; }
warn() { echo -e "${YELLOW}[WARN]${NC}  $*"; }
err()  { echo -e "${RED}[ERROR]${NC} $*"; }
die()  { err "$*"; exit 1; }
hr()   { echo -e "${CYAN}--------------------------------------------------------------${NC}"; }

TMP="$(mktemp -d)"

# 部分系统 PATH 不含 /usr/local/bin, 会导致装好的 docker 命令不可见:
# 本脚本内立即补齐; 同时写入 profile.d 持久化(登录 shell 生效)
case ":$PATH:" in
  *:/usr/local/bin:*) ;;
  *) export PATH="/usr/local/bin:$PATH"
     echo 'export PATH="/usr/local/bin:$PATH"' > /etc/profile.d/zz-local-bin.sh 2>/dev/null || true ;;
esac
trap 'rm -rf "$TMP"' EXIT

#------------------------------- 0. 前置检查 -------------------------------
[ "$(id -u)" -eq 0 ] || die "请使用 root 用户执行本脚本"
[ -f "$BASE_DIR/manifest.sh" ] || die "缺少 manifest.sh, 请勿拆散离线包"
# shellcheck disable=SC1091
source "$BASE_DIR/manifest.sh"

command -v tar >/dev/null 2>&1 || die "缺少 tar 命令"
command -v systemctl >/dev/null 2>&1 || die "缺少 systemctl, 仅支持 systemd 系统"

ARCH_RAW="$(uname -m)"
case "$ARCH_RAW" in
  x86_64)       ARCH="amd64" ;;
  aarch64|arm64) ARCH="arm64" ;;
  *) die "不支持的架构: $ARCH_RAW (仅支持 x86_64 / aarch64)" ;;
esac
[ "$ARCH" = "$PKG_ARCH" ] || die "本包为 ${PKG_ARCH} 架构, 与当前服务器(${ARCH_RAW})不符, 请使用对应架构的离线包"

PKG_SUBDIR="x86_64"; [ "$ARCH" = "arm64" ] && PKG_SUBDIR="aarch64"
MYSQL_CLIENT_IMG="${MYSQL_CLIENT_IMG:-}"

# 校验原始压缩包完整性(.sha256 与包一起拷贝到服务器时生效); 找不到包则跳过
verify_bundle_integrity() {
  command -v sha256sum >/dev/null 2>&1 || { warn "未检测到 sha256sum, 跳过离线包完整性校验"; return 0; }
  [ -n "${BUNDLE_NAME:-}" ] || return 0
  local archive="" cand
  for cand in "$BASE_DIR/$BUNDLE_NAME" "$BASE_DIR/../$BUNDLE_NAME" "$PWD/$BUNDLE_NAME" "$PWD/../$BUNDLE_NAME"; do
    [ -f "$cand" ] && { archive="$cand"; break; }
  done
  if [ -z "$archive" ]; then
    log "未找到原始压缩包 $BUNDLE_NAME, 跳过完整性校验; 如需校验请在包所在目录执行: sha256sum -c $BUNDLE_NAME.sha256"
    return 0
  fi
  if [ ! -f "$archive.sha256" ]; then
    warn "缺少 $BUNDLE_NAME.sha256, 跳过完整性校验 (建议将 .sha256 与压缩包一起拷贝)"
    return 0
  fi
  log "校验离线包完整性: $BUNDLE_NAME ..."
  if ( cd "$(dirname "$archive")" && sha256sum -c "$BUNDLE_NAME.sha256" >/dev/null 2>&1 ); then
    log "完整性校验通过"
  else
    die "离线包完整性校验失败: $BUNDLE_NAME 与 .sha256 不符, 传输过程中可能损坏, 请重新拷贝后再试"
  fi
}

log "服务器架构: ${ARCH_RAW} (${ARCH}) | 项目: ${PROJECT:-middleware}"
hr

#------------------------------- 包内契约消费 -------------------------------
# CONTRACT_LINES / CONF_POLICY / CONTRACT_CONFIG_SHA256 由 manifest.sh 末尾提供
# (打包器从 packerlib/contract.py 的同一份数据投影而来)。老包没有这些变量时
# 全部降级为原有行为, 保证向后兼容。
CONTRACT_DIFF_LINES=()
DRY_RUN=0

contract_enabled() { [ -n "${CONTRACT_LINES+x}" ] && [ "${#CONTRACT_LINES[@]}" -gt 0 ]; }

# 查契约里某个配置文件的策略(三态: overwrite / preserve / material), 查不到回显空
conf_policy_for() {
  local e p rest want="$1"
  [ -n "${CONF_POLICY+x}" ] || return 0
  for e in "${CONF_POLICY[@]}"; do
    p="${e%%|*}"; rest="${e#*|}"
    [ "$p" = "$want" ] && { printf '%s' "${rest%%|*}"; return 0; }
  done
  return 0
}

contract_diff() {
  CONTRACT_DIFF_LINES=()
  contract_enabled || { log "$(T '本包无契约数据(旧包), 跳过配置变更检测' 'No contract in this bundle (legacy), skipping change detection')"; return 0; }
  local new_file="$TMP/contract-new.txt" old_file="$DEPLOY_DIR/.contract-lines.txt" line
  : > "$new_file"
  for line in "${CONTRACT_LINES[@]}"; do printf '%s\n' "$line" >> "$new_file"; done
  if [ ! -f "$old_file" ]; then
    log "$(T '首次部署: 记录契约基线, 下次重部署会显示变更' 'First deployment: baseline recorded; future runs will show diffs')"
    return 0
  fi
  if diff -q "$old_file" "$new_file" >/dev/null 2>&1; then
    log "$(T '契约一致: 服务/端口/密码指纹/镜像/配置策略均无变化' 'Contract unchanged: services, ports, secret fingerprints, images and conf policies')"
    return 0
  fi
  local diff_file="$TMP/contract.diff" l
  diff -u "$old_file" "$new_file" > "$diff_file" 2>/dev/null || true
  hr; log "$(T '检测到本次将变更 (与上次部署契约对比)' 'Changes detected vs last deployment contract')"
  while IFS= read -r l; do
    case "$l" in
      +[^+]*) CONTRACT_DIFF_LINES+=("+ ${l#+}"); log "  + ${l#+}" ;;
      -[^-]*) CONTRACT_DIFF_LINES+=("- ${l#-}"); log "  - ${l#-}" ;;
    esac
  done < "$diff_file"
  return 0
}

contract_save_baseline() {
  contract_enabled || return 0
  [ "$DRY_RUN" -eq 1 ] && return 0
  mkdir -p "$DEPLOY_DIR"
  printf '%s\n' "${CONTRACT_LINES[@]}" > "$DEPLOY_DIR/.contract-lines.txt"
  chmod 600 "$DEPLOY_DIR/.contract-lines.txt" 2>/dev/null || true
}

# 只读预检: 磁盘/内存/SELinux/防火墙/时钟, 不改动任何东西
preflight() {
  hr; log "$(T '部署预检 (只读)' 'Preflight (read-only)')"
  local probe="$DEPLOY_DIR" avail_gb mem_gb fw sel
  [ -d "$probe" ] || probe="/"
  avail_gb="$(df -Pm "$probe" 2>/dev/null | awk 'NR==2{printf "%.1f", $4/1024}')"
  mem_gb="$(awk '/MemTotal/{printf "%.1f", $2/1048576}' /proc/meminfo 2>/dev/null || echo 0)"
  [ -n "$avail_gb" ] || avail_gb="0"
  log "$(T '磁盘可用' 'disk free'): ${avail_gb} GB  $(T '内存' 'RAM'): ${mem_gb} GB"
  sel="$(getenforce 2>/dev/null || echo unknown)"
  fw="$(systemctl is-active firewalld 2>/dev/null || echo inactive)"
  log "SELinux: $sel  firewalld: $fw"
  if [ "$fw" = "active" ]; then
    warn "$(T '防火墙处于开启状态, 跨主机访问端口可能不通, 请按需放行' 'firewalld is active; open the service ports if cross-host access is needed')"
  fi
  if command -v chronyc >/dev/null 2>&1; then
    chronyc tracking 2>/dev/null | head -3 || true
  elif command -v ntpq >/dev/null 2>&1; then
    ntpq -p 2>/dev/null | head -3 || true
  else
    log "$(T '未检测到 chrony/ntp, 多机与证书场景请确认时钟同步' 'No chrony/ntp found; verify clock sync for multi-host and TLS')"
  fi
  return 0
}

# 机器可读报告: 供 CMDB / 监控 / 发布流水线消费(不含任何密码明文)
json_escape() {
  local s="$1"
  s="${s//\\/\\\\}"; s="${s//\"/\\\"}"
  s="${s//$'\n'/\\n}"; s="${s//$'\r'/}"; s="${s//$'\t'/\\t}"
  printf '%s' "$s"
}
json_array() {
  local out="[" first=1 x
  for x in "$@"; do
    [ "$first" -eq 1 ] || out+=","
    first=0
    out+="\"$(json_escape "$x")\""
  done
  printf '%s]' "$out"
}
write_report_json() { # $1=本机IP
  local ip="$1" f="$DEPLOY_DIR/部署报告.json" line svc_csv="" svc_arr=() health=() hl st txt
  for line in "${CONTRACT_LINES[@]+"${CONTRACT_LINES[@]}"}"; do
    case "$line" in services=*) svc_csv="${line#services=}" ;; esac
  done
  IFS=',' read -r -a svc_arr <<< "$svc_csv"
  for hl in "${HEALTH_LINES[@]+"${HEALTH_LINES[@]}"}"; do
    st="${hl%%|*}"; txt="${hl#*|}"; health+=("$st: $txt")
  done
  {
    printf '{\n'
    printf '  "schema_version": 1,\n'
    printf '  "generated_at": "%s",\n' "$(json_escape "$(date '+%Y-%m-%d %H:%M:%S')")"
    printf '  "project": "%s",\n' "$(json_escape "${PROJECT:-}")"
    printf '  "host": "%s",\n' "$(json_escape "$(hostname 2>/dev/null || uname -n)")"
    printf '  "ip": "%s",\n' "$(json_escape "$ip")"
    printf '  "deploy_dir": "%s",\n' "$(json_escape "$DEPLOY_DIR")"
    printf '  "bundle": "%s",\n' "$(json_escape "${BUNDLE_NAME:-}")"
    printf '  "config_sha256": "%s",\n' "$(json_escape "${CONTRACT_CONFIG_SHA256:-}")"
    printf '  "contract_schema_version": %s,\n' "${CONTRACT_SCHEMA_VERSION:-0}"
    printf '  "services": %s,\n' "$(json_array ${svc_arr[@]+"${svc_arr[@]}"})"
    printf '  "health_ok": %s,\n' "$([ "${HEALTH_BAD:-0}" -eq 0 ] && echo true || echo false)"
    printf '  "health": %s,\n' "$(json_array ${health[@]+"${health[@]}"})"
    # CONTRACT_DIFF_LINES 可能是空数组: bash 4.2(CentOS7) 在 set -u 下直接展开空数组会报 unbound variable
    printf '  "changes": %s,\n' "$(json_array ${CONTRACT_DIFF_LINES[@]+"${CONTRACT_DIFF_LINES[@]}"})"
    printf '  "report_text": "部署报告.txt"\n'
    printf '}\n'
  } > "$f"
  chmod 644 "$f" 2>/dev/null || true
}

#------------------------------- 工具函数 -------------------------------
# 架构键映射: 本包内部统一用 amd64/arm64(与 docker inspect 一致)
arch_name() { echo "$ARCH"; }

# 宿主机端口是否处于 LISTEN。
# 不依赖 ss/netstat 等网络工具(精简/离线系统常未安装): 优先解析内核
# /proc/net/tcp(6)——任何 Linux 恒有; 只有 /proc 不可读时才退回网络工具。
port_listening() {
  local p="$1" hex f
  hex=$(printf '%04X' "$p")
  for f in /proc/net/tcp /proc/net/tcp6; do
    [ -r "$f" ] || continue
    # $2=本地地址(十六进制), $4=套接字状态(0A=LISTEN)
    if awk -v hx="$hex" '$4 == "0A" && $2 ~ (":" hx "$") { found=1 } END { exit !found }' "$f" 2>/dev/null; then
      return 0
    fi
  done
  if command -v ss >/dev/null 2>&1; then
    ss -ltn 2>/dev/null | awk '{print $4}' | grep -q ":${p}\$" && return 0
  fi
  if command -v netstat >/dev/null 2>&1; then
    netstat -ltn 2>/dev/null | awk 'NR>2{print $4}' | grep -q ":${p}\$" && return 0
  fi
  return 1
}

# 检查宿主机端口占用; 已被本套部署的容器占用的端口视为空闲(支持重跑)
check_port_free() {
  local p="$1" line cname
  while read -r line; do
    [ -z "$line" ] && continue
    cname="${line%%|*}"
    if printf '%s\n' "${CONTAINER_NAMES[@]+"${CONTAINER_NAMES[@]}"}" | grep -qx "$cname"; then
      return 0   # 自己人的端口
    fi
    err "端口 $p 已被容器 ${cname} 占用"
    die "请修改 manifest.sh 中的端口或在 docker-compose.yml 调整后重试"
  done <<EOF
$(docker ps --format '{{.Names}}|{{.Ports}}' 2>/dev/null | grep -E "0\.0\.0\.0:${p}->|:${p}->" || true)
EOF
  if port_listening "$p"; then
    die "端口 $p 已被宿主机其他进程占用, 请调整端口后重试"
  fi
}

# 磁盘空间预检: 镜像包装不进必然失败; 展开层+运行数据按镜像体积 2 倍+1GB 预估。
# 只用 df/du(coreutils 恒有), 不依赖网络工具。
check_disk() {
  local img_mb need_mb free_mb dev path seen=""
  img_mb=$(du -sm "$BASE_DIR/images" 2>/dev/null | awk '{print $1}')
  [ -n "$img_mb" ] || img_mb=0
  need_mb=$(( img_mb * 2 + 1024 ))
  for path in "$DOCKER_DATA_ROOT" "$DEPLOY_DIR"; do
    [ -n "$path" ] || continue
    while [ ! -d "$path" ]; do path="$(dirname "$path")"; done   # 找最近的存在祖先目录(同分区)
    [ -w "$path" ] || die "目录不可写: $path (请检查权限或更换部署目录)"
    dev="$(df -Pm "$path" | awk 'NR==2{print $1}')"
    case ",$seen," in *",$dev,"*) continue ;; esac
    seen="$seen,$dev"
    free_mb="$(df -Pm "$path" | awk 'NR==2{print $4}')"
    if [ "${free_mb:-0}" -lt $(( img_mb + 512 )) ]; then
      die "磁盘空间不足: $path 所在分区($dev)仅剩 ${free_mb}MB, 仅镜像包就需要 ${img_mb}MB"
    fi
    if [ "${free_mb:-0}" -lt "$need_mb" ]; then
      warn "$path 所在分区可用 ${free_mb}MB, 建议预留约 ${need_mb}MB(镜像展开+运行数据), 可能影响部署或后续运行"
    else
      log "磁盘预检: $path 分区可用 ${free_mb}MB (镜像 ${img_mb}MB, 建议预留 ≥ ${need_mb}MB)"
    fi
  done
}

# 备份已有部署配置(compose/.env/conf/sql), 数据目录不动
backup_existing() {
  local ts dir f
  if [ -f "$DEPLOY_DIR/docker-compose.yml" ] || [ -f "$DEPLOY_DIR/.env" ]; then
    ts="$(date +%Y%m%d%H%M%S)"
    dir="$BASE_DIR/backup/$ts"
    mkdir -p "$dir"
    for f in docker-compose.yml .env; do
      if [ -f "$DEPLOY_DIR/$f" ]; then
        cp -a "$DEPLOY_DIR/$f" "$dir/"
      fi
    done
    if [ -d "$DEPLOY_DIR/conf" ]; then
      cp -a "$DEPLOY_DIR/conf" "$dir/"
    fi
    log "检测到已有部署配置, 已备份到: $dir (数据目录未改动)"
    OLD_ENV_FILE="$dir/.env"
  fi
}

# 若本地 MySQL 已有数据, root 密码不允许和上次不同(否则改了也无效, 应用会连不上)
guard_mysql_password() {
  [ -n "$LOCAL_MYSQL_SVC" ] || return 0
  [ -n "${OLD_ENV_FILE:-}" ] || return 0
  [ -f "$OLD_ENV_FILE" ] || return 0
  local data_dir="$DEPLOY_DIR/$LOCAL_MYSQL_SVC/data"
  [ -d "$data_dir" ] && [ -n "$(ls -A "$data_dir" 2>/dev/null || true)" ] || return 0
  local old_pw new_pw
  # grep 无匹配退出码 1 + pipefail 会让赋值失败, set -e 下脚本静默退出
  # (2026-12-10 实弹踩坑: 旧 .env 只有 redis 无密码行, 第 5 步无声死掉)
  old_pw="$(grep -E '^MYSQL_ROOT_PASSWORD=' "$OLD_ENV_FILE" | head -1 | cut -d= -f2- || true)"
  new_pw="$(grep -E '^MYSQL_ROOT_PASSWORD=' "$BASE_DIR/.env" | head -1 | cut -d= -f2- || true)"
  if [ -n "$old_pw" ] && [ "$old_pw" != "$new_pw" ]; then
    die "检测到 $LOCAL_MYSQL_SVC 已有数据且 root 密码与上次不同!
        MySQL 密码仅在首次初始化时生效, 请沿用旧密码(备份: $OLD_ENV_FILE),
        或清空 $data_dir 后重新部署。"
  fi
}

#------------------------------- 1. 安装 Docker -------------------------------
DOCKERD_OK=0
if command -v dockerd >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  DOCKERD_OK=1
fi

write_daemon_json() { # $1=目标路径
  local dest="$1" m line
  {
    echo '{'
    echo "  \"data-root\": \"${DOCKER_DATA_ROOT}\","
    echo '  "storage-driver": "overlay2",'
    echo '  "exec-opts": ["native.cgroupdriver=systemd"],'
    echo '  "log-driver": "json-file",'
    echo '  "log-opts": { "max-size": "100m", "max-file": "3" },'
    echo '  "live-restore": true,'
    echo '  "max-concurrent-downloads": 10,'
    printf '  "registry-mirrors": ['
    m=0
    for line in "${REGISTRY_MIRRORS[@]+"${REGISTRY_MIRRORS[@]}"}"; do
      [ $m -gt 0 ] && printf ', '
      printf '"%s"' "$line"
      m=$((m+1))
    done
    echo '],'
    echo '  "insecure-registries": []'
    echo '}'
  } > "$dest"
}

install_java() {
  # Java 运行时(Temurin JDK): sha256 校验 -> 解压 $JAVA_HOME_DIR/jdk<N> -> profile.d(java.sh)
  # 幂等: 目标目录可执行即跳过; 不依赖 Docker, 放在集群部署/Docker 之前执行
  [ "${JAVA_ENABLED:-0}" = "1" ] || return 0
  [ -n "${JAVA_DEFAULT:-}" ] && [ -n "${JAVA_HOME_DIR:-}" ] || return 0
  hr; log "【0.3/9】安装 Java 运行时 (Temurin JDK)"
  ( cd "$BASE_DIR/java" 2>/dev/null && sha256sum -c jdk.sha256 --quiet ) \
    || die "Java 包 sha256 校验失败 (java/jdk.sha256)"
  mkdir -p "$JAVA_HOME_DIR"
  local v dest
  for v in "${JAVA_VERSIONS[@]}"; do
    [ -f "$BASE_DIR/java/$v.tar.gz" ] || die "缺少离线包: java/$v.tar.gz"
    dest="$JAVA_HOME_DIR/$v"
    if [ -x "$dest/bin/java" ]; then
      log "$v 已安装, 跳过 ($("$dest/bin/java" -version 2>&1 | head -1))"
      continue
    fi
    log "解压 $v -> $dest ..."
    rm -rf "$dest"; mkdir -p "$dest"
    tar -xzf "$BASE_DIR/java/$v.tar.gz" -C "$dest" --strip-components=1
    "$dest/bin/java" -version >/dev/null 2>&1 || die "$v 解压后无法运行 (架构不符? 本包: $PKG_SUBDIR)"
    log "  $v 就绪 ($("$dest/bin/java" -version 2>&1 | head -1))"
  done
  printf 'export JAVA_HOME=%s/%s\nexport PATH=$JAVA_HOME/bin:$PATH\n' "$JAVA_HOME_DIR" "$JAVA_DEFAULT" > /etc/profile.d/java.sh
  chmod 644 /etc/profile.d/java.sh
  export JAVA_HOME="$JAVA_HOME_DIR/$JAVA_DEFAULT"
  export PATH="$JAVA_HOME/bin:$PATH"
  log "Java 默认版本 $JAVA_DEFAULT 已写入 /etc/profile.d/java.sh ($(java -version 2>&1 | head -1))"
}

install_docker() {
  hr; log "【1/9】检查 / 安装 Docker"
  mkdir -p /etc/docker
  if [ "$DOCKERD_OK" -eq 1 ]; then
    log "Docker 已安装且运行正常, 跳过安装 ($(docker -v 2>/dev/null || true))"
    systemctl enable docker containerd >/dev/null 2>&1 || true
    log "已确保 docker/containerd 开机自启"
    if [ ! -f /etc/docker/daemon.json ]; then
      write_daemon_json /etc/docker/daemon.json
      log "已为现有 Docker 补写 daemon.json(日志轮转/数据目录), 重启 Docker 生效"
      mkdir -p "$DOCKER_DATA_ROOT"
      systemctl restart docker
      sleep 2
      docker info >/dev/null 2>&1 || die "Docker 重启失败, 请执行 journalctl -u docker 查看"
    else
      write_daemon_json /etc/docker/daemon.json.packer
      warn "已存在 /etc/docker/daemon.json, 保持不变; 本包建议配置已写到 daemon.json.packer 供人工合并"
    fi
    # 数据根自愈: 目录被手工清理/磁盘重挂载后, 运行中的守护进程仍持有旧状态,
    # docker load 会报 "stat <数据根>/tmp: no such file or directory"。
    # 重建目录并重启守护进程即恢复(目录完好时不动正在运行的容器); 以守护进程
    # 实际生效的根为准(现存 daemon.json 可能指向与 manifest 不同的路径)。
    local actual_root
    actual_root="$(docker info -f '{{.DockerRootDir}}' 2>/dev/null || true)"
    [ -n "$actual_root" ] || actual_root="$DOCKER_DATA_ROOT"
    if [ ! -d "$actual_root/tmp" ]; then
      warn "Docker 数据根 $actual_root 缺失或不完整(可能被手工清理过), 重建并重启 Docker..."
      mkdir -p "$actual_root/tmp"
      systemctl restart docker
      sleep 2
      docker info >/dev/null 2>&1 || die "Docker 重启失败, 请执行 journalctl -u docker 查看"
      log "Docker 数据根已重建: $actual_root (旧镜像/容器记录随目录清理已不存在, 将按包重新加载)"
    fi
    return 0
  fi

  local tgz="$BASE_DIR/packages/$PKG_SUBDIR/docker-*.tgz"
  tgz=$(ls $tgz 2>/dev/null | head -1 || true)
  [ -n "$tgz" ] && [ -f "$tgz" ] || die "缺少离线包: packages/$PKG_SUBDIR/docker-*.tgz"
  log "解压安装 $(basename "$tgz") ..."
  tar -xzf "$tgz" -C "$TMP"
  install -m 755 "$TMP"/docker/* /usr/local/bin/
  if ! command -v docker >/dev/null 2>&1; then
    warn "/usr/local/bin 不在 PATH 中, 已将 docker 工具软链到 /usr/bin"
    for b in "$TMP"/docker/*; do ln -sf "/usr/local/bin/$(basename "$b")" "/usr/bin/$(basename "$b")" 2>/dev/null || true; done
    export PATH="/usr/local/bin:$PATH"
  fi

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
Wants=network-online.target containerd.service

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

  command -v iptables >/dev/null 2>&1 || warn "未检测到 iptables, Docker 端口映射可能失败, 请确认系统已安装"
  write_daemon_json /etc/docker/daemon.json
  mkdir -p "$DOCKER_DATA_ROOT"
  log "daemon.json 已写入 (data-root=${DOCKER_DATA_ROOT})"
  systemctl daemon-reload
  systemctl enable --now containerd >/dev/null 2>&1 || true
  systemctl enable --now docker     >/dev/null 2>&1 || true
  sleep 2
  docker info >/dev/null 2>&1 || die "Docker 启动失败, 请执行 journalctl -u docker 查看日志"
  log "Docker $(docker -v | awk '{print $3}') 安装完成, 已设开机自启"
}

#------------------------------- 2. 安装 Docker Compose -------------------------------
install_compose() {
  hr; log "【2/9】检查 / 安装 Docker Compose"
  if docker compose version >/dev/null 2>&1; then
    log "Docker Compose 已安装, 跳过"
    return 0
  fi
  local bin="$BASE_DIR/packages/$PKG_SUBDIR/docker-compose-linux-*"
  bin=$(ls $bin 2>/dev/null | head -1 || true)
  [ -n "$bin" ] && [ -f "$bin" ] || die "缺少离线包: packages/$PKG_SUBDIR/docker-compose-linux-*
        (本包架构: $PKG_SUBDIR)"
  mkdir -p /usr/local/libexec/docker/cli-plugins
  install -m 755 "$bin" /usr/local/libexec/docker/cli-plugins/docker-compose
  [ ! -e /usr/local/bin/docker-compose ] && ln -sf /usr/local/libexec/docker/cli-plugins/docker-compose /usr/local/bin/docker-compose || true
  docker compose version >/dev/null 2>&1 || die "Docker Compose 安装失败"
  log "Docker Compose 安装完成: $(docker compose version | awk '{print $NF}')"
}

#------------------------------- 3. 加载镜像 + tag 归一化 -------------------------------
# images.txt 每行: tar文件名|统一短名(如 nginx:1.31.5)
# 归一化规则: tar 内镜像无论带什么仓库前缀(docker.m.daocloud.io/xxx 等)、
#            tag 是否带 -amd64/-arm64 后缀, 统一 docker tag 成短名;
#            并校验镜像 architecture 与服务器架构一致, 不一致直接报错拦截。
normalize_image() {
  local short="$1" name tag need repo rt found cand c_repo c_tag c_arch
  case "$short" in
    *:*) ;;
    *) die "images.txt 短名格式错误: '$short' (应为 仓库:标签, 检查注释行是否被误解析)" ;;
  esac
  name="${short%%:*}"; tag="${short#*:}"
  need="$ARCH"

  if docker image inspect "$short" >/dev/null 2>&1; then
    c_arch=$(docker image inspect -f '{{.Architecture}}' "$short")
    if [ "$c_arch" != "$need" ]; then
      die "镜像 $short 已存在但架构为 $c_arch, 与服务器($need)不符; 请执行 docker rmi $short 后重试"
    fi
    return 0
  fi

  found=""
  while read -r rt; do
    [ -z "$rt" ] && continue
    case "$rt" in
      *:*) c_repo="${rt%:*}"; c_tag="${rt##*:}" ;;
      *)   continue ;;
    esac
    [ "$c_repo" = "$name" ] || case "$c_repo" in */"$name") ;; *) continue ;; esac
    case "$c_tag" in
      "$tag"|"$tag-amd64"|"$tag-arm64") ;;
      *) continue ;;
    esac
    c_arch=$(docker image inspect -f '{{.Architecture}}' "$rt" 2>/dev/null || echo unknown)
    if [ "$c_arch" != "$need" ]; then
      warn "跳过 $rt: 架构 $c_arch 与服务器($need)不符"
      continue
    fi
    found="$rt"
    break
  done <<EOF
$(docker images --format '{{.Repository}}:{{.Tag}}')
EOF

  if [ -n "$found" ]; then
    if [ "$found" != "$short" ]; then
      docker tag "$found" "$short"
      log "镜像归一化: $found -> $short"
    fi
  else
    die "未找到可用镜像: $short (名称/前缀/架构均不匹配), 请检查 images/ 目录"
  fi
}

load_images() {
  hr; log "【3/9】加载离线镜像"
  [ -f "$BASE_DIR/images.txt" ] || die "缺少 images.txt"
  local f line file short
  while IFS='|' read -r file short; do
    case "$file" in ''|\#*) continue ;; esac
    [ -z "$short" ] && continue
    f="$BASE_DIR/images/$file"
    [ -f "$f" ] || die "缺少镜像包: images/$file"
    log "加载 $file ..."
    docker load -i "$f" >/dev/null
  done < "$BASE_DIR/images.txt"
  # 镜像源前缀重打标(补料 crane 兜底产物仓库名带 docker.1ms.run/ 等前缀, 离线机拉不到)
  if [ -f "$BASE_DIR/images/retag-mirrors.sh" ]; then
    bash "$BASE_DIR/images/retag-mirrors.sh" "$BASE_DIR/images.txt"
  fi
  while IFS='|' read -r file short; do
    case "$file" in ''|\#*) continue ;; esac
    [ -z "$short" ] && continue
    normalize_image "$short"
  done < "$BASE_DIR/images.txt"
  log "镜像全部就绪(已统一为短名, 架构校验通过)"
}

#------------------------------- 4. 磁盘与端口预检 -------------------------------
check_ports() {
  hr; log "【4/9】磁盘与端口预检"
  check_disk
  local p
  for p in "${PORTS_TO_CHECK[@]+"${PORTS_TO_CHECK[@]}"}"; do
    [ -z "$p" ] && continue
    check_port_free "$p"
    log "端口 $p 可用"
  done
}

#------------------------------- 内核参数调优 -------------------------------
# manifest.sh 可提供 SYSCTL_SETTINGS=("key=value" ...); 当前值低于要求才设置(仅运行时)
apply_sysctl() {
  local kv key val cur
  for kv in "${SYSCTL_SETTINGS[@]+"${SYSCTL_SETTINGS[@]}"}"; do
    [ -z "$kv" ] && continue
    key="${kv%%=*}"; val="${kv#*=}"
    cur="$(sysctl -n "$key" 2>/dev/null || echo 0)"
    if [ "${cur:-0}" -lt "$val" ] 2>/dev/null; then
      if sysctl -w "$key=$val" >/dev/null 2>&1; then
        log "内核参数 $key: $cur -> $val (运行时; 持久化请追加到 /etc/sysctl.conf)"
      else
        warn "sysctl -w $key=$val 失败, 相关容器可能无法启动, 请手工执行并写入 /etc/sysctl.conf"
      fi
    fi
  done
}

# cp -f 包装: 包直接解压进部署目录时(BASE_DIR == DEPLOY_DIR), 同文件 cp 会报错并因 set -e 中断
cp_new() {
  [ "$1" -ef "$2" ] && return 0
  cp -f "$1" "$2"
}

#------------------------------- MySQL 客户端便捷命令 -------------------------------
# 勾选了 mysql_client 服务时, 在 /usr/local/bin 安装 mysql / mysqldump 包装命令,
# 直接敲 mysql -h<数据库IP> ... 即用容器内客户端工具。交互时走 -it, 管道导 SQL 自动降级 -i。
# 带 mw-mysql-client 标记的旧包装可覆盖更新; 系统已有同名命令(非本工具装的)则保留并告警。
install_mysql_client_shims() {
  local dest bin
  for bin in mysql mysqldump; do
    dest="/usr/local/bin/$bin"
    if [ -f "$dest" ] && ! grep -q "mw-mysql-client" "$dest" 2>/dev/null; then
      warn "已存在同名命令 $dest(非本工具安装), 不做包装; 可直接使用: docker exec -it mysql_client $bin ..."
      continue
    fi
    cat > "$dest" <<EOF
#!/bin/sh
# mw-mysql-client: 由 deploy.sh 安装的 MySQL 客户端包装(容器 mysql_client)
if [ -t 0 ]; then
  exec docker exec -it mysql_client $bin "\$@"
else
  exec docker exec -i mysql_client $bin "\$@"
fi
EOF
    chmod 755 "$dest"
  done
  log "MySQL 客户端命令已就绪: mysql / mysqldump (连接示例: mysql -h<数据库IP> -P3306 -uroot -p)"
}

#------------------------------- 5. 准备部署目录 -------------------------------
prepare_deploy_dir() {
  hr; log "【5/9】准备部署目录: $DEPLOY_DIR"
  OLD_ENV_FILE=""
  backup_existing
  guard_mysql_password

  mkdir -p "$DEPLOY_DIR"
  cp_new "$BASE_DIR/docker-compose.yml" "$DEPLOY_DIR/docker-compose.yml"
  cp_new "$BASE_DIR/.env"               "$DEPLOY_DIR/.env"
  chmod 600 "$DEPLOY_DIR/.env"

  # Kafka 集群形态: 宿主机监听的广播地址默认 localhost, 部署时自动改写为服务器真实 IP,
  # 跨宿主机客户端(如 Canal)用真实 IP 连接; 本机客户端仍可用 localhost
  if grep -qE '^KAFKA_HOST_IP=' "$DEPLOY_DIR/.env" 2>/dev/null; then
    local kip
    kip="$(detect_ip)"
    sed -i "s|^KAFKA_HOST_IP=.*|KAFKA_HOST_IP=${kip}|" "$DEPLOY_DIR/.env"
    log "Kafka 宿主机监听广播地址已设为本机 IP: $kip (跨宿主机客户端请用该地址 + 各 broker SASL 端口连接)"
  fi

  local d
  for d in "${DATA_DIRS[@]+"${DATA_DIRS[@]}"}"; do
    [ -z "$d" ] && continue
    mkdir -p "$DEPLOY_DIR/$d"
  done

  # 容器内服务运行 uid 与宿主机不一致, 挂载目录须可写, 否则起不来。
  # CHOWN_DIRS 条目: "目录"(默认 999) 或 "目录:uid" (插件可指定各自 uid); 也支持单个文件(如 sentinel.conf)
  for d in "${CHOWN_DIRS[@]+"${CHOWN_DIRS[@]}"}"; do
    [ -z "$d" ] && continue
    case "$d" in
      *:*) dir="${d%:*}"; uid="${d##*:}" ;;
      *)   dir="$d";      uid="999" ;;
    esac
    if [ -d "$DEPLOY_DIR/$dir" ]; then
      chown -R "$uid:$uid" "$DEPLOY_DIR/$dir" 2>/dev/null || warn "chown $uid:$uid $dir 失败, 若服务无法写数据/日志请手工处理"
    elif [ -f "$DEPLOY_DIR/$dir" ]; then
      chown "$uid:$uid" "$DEPLOY_DIR/$dir" 2>/dev/null || warn "chown $uid:$uid $dir 失败, 若服务无法写配置请手工处理"
    fi
  done

  # 服务配置文件: 覆盖策略来自包内契约(manifest.sh 末尾 CONF_POLICY, 由
  # packerlib/contract.py 按文件头标记 + 所在层级预先算好), 不再靠运行时 grep 猜测。
  #   overwrite 目标仍带生成标记才随包更新 / preserve 保留并另存 .packer-new / material 无条件覆盖
  # 老包没有契约时用文件头标记现算同样三态, 行为与旧版一致。
  if [ -d "$BASE_DIR/conf" ]; then
    local src dest rel policy src_head dst_head
    while IFS= read -r -d '' src; do
      rel="${src#"$BASE_DIR"/}"
      dest="$DEPLOY_DIR/${rel#conf/}"
      mkdir -p "$(dirname "$dest")"
      if [ ! -f "$dest" ]; then
        if [ -d "$dest" ]; then
          # docker 对缺失的文件挂载点会自动建目录, 残留后每次启动报 "not a directory";
          # 文件挂载点被目录占用时先纠正, 再落包内物料 (真机踩坑: nginx/nginx.conf 反复重启)
          warn "$(T '纠正目录占用的文件挂载点' 'Fixing directory occupying a file mount'): $dest"
          rm -rf "$dest"
        fi
        cp -an "$src" "$dest" 2>/dev/null || true
        case "$dest" in *.cnf) chmod 644 "$dest" 2>/dev/null || true ;; esac
        continue
      fi
      policy="$(conf_policy_for "$rel")"
      if [ -z "$policy" ]; then
        src_head="$(head -c 200 "$src" 2>/dev/null || true)"
        if printf '%s' "$src_head" | grep -q "只补齐"; then
          policy="preserve"
        elif printf '%s' "$src_head" | grep -q "由打包器生成"; then
          policy="overwrite"
        else
          case "$rel" in conf/*/*/*) policy="material" ;; *) policy="preserve" ;; esac
        fi
      fi
      if [ "$policy" = "overwrite" ]; then
        dst_head="$(head -c 200 "$dest" 2>/dev/null || true)"
        if ! printf '%s' "$dst_head" | grep -q "由打包器生成"; then
          policy="preserve"
        fi
      fi
      if [ "$policy" = "material" ] || [ "$policy" = "overwrite" ]; then
        cp -f "$src" "$dest"
      elif ! cmp -s "$src" "$dest"; then
        cp -f "$src" "$dest.packer-new" 2>/dev/null || true
        warn "$(T '保留现有配置' 'Kept existing config'): $dest ($(T '新包默认配置另存为' 'new default saved as') $(basename "$dest").packer-new)"
      fi
      # MySQL 会静默忽略"全局可写"的配置文件, 落盘后强制收紧权限
      case "$dest" in
        *.cnf) chmod 644 "$dest" 2>/dev/null || true ;;
      esac
    done < <(find "$BASE_DIR/conf" -type f -print0 2>/dev/null)
  fi

  # 单文件挂载预检: compose 里以 ./路径:容器路径 形式挂载、且包内有对应物料文件的宿主机路径,
  # 若被目录占用(docker 对缺失文件路径自动建目录的残留), 先纠正为文件再启动, 否则容器报
  # "not a directory: trying to mount a directory onto a file" 无法创建 (真机踩坑 2026-12-04)。
  # 包内无对应文件物料的不动——那可能本就是目录挂载(如 ./nginx/conf:/etc/nginx/conf.d)。
  if [ -f "$BASE_DIR/docker-compose.yml" ]; then
    local mnt mnt_rel mf msrc
    while IFS= read -r mnt; do
      mnt_rel="${mnt#./}"; mnt_rel="${mnt_rel%%:*}"
      case "$mnt_rel" in ""|*" "*) continue ;; esac
      mf="$DEPLOY_DIR/$mnt_rel"
      [ -d "$mf" ] && [ ! -f "$mf" ] || continue
      msrc=""
      [ -f "$BASE_DIR/conf/$mnt_rel" ] && msrc="$BASE_DIR/conf/$mnt_rel"
      [ -z "$msrc" ] && [ -f "$BASE_DIR/$mnt_rel" ] && msrc="$BASE_DIR/$mnt_rel"
      [ -n "$msrc" ] || continue
      warn "$(T '纠正目录占用的文件挂载点(重建为包内物料)' 'Fixing directory occupying file mount'): $mf"
      rm -rf "$mf" && mkdir -p "$(dirname "$mf")" && cp -f "$msrc" "$mf"
    done < <(grep -E "^[[:space:]]*-[[:space:]]+\./[^ :]+" "$BASE_DIR/docker-compose.yml" 2>/dev/null \
             | sed 's/^[[:space:]]*-[[:space:]]*//' | awk '{print $1}')
  fi

  # 备份恢复脚本(部署了本地 MySQL/PostgreSQL/MongoDB 才有恢复对象)
  if grep -qE '^  (mysql57|mysql8|postgres|mongodb):' "$BASE_DIR/docker-compose.yml" && [ -f "$BASE_DIR/restore.sh" ]; then
    cp_new "$BASE_DIR/restore.sh" "$DEPLOY_DIR/restore.sh"
    chmod 700 "$DEPLOY_DIR/restore.sh"
    log "已安装备份恢复脚本: $DEPLOY_DIR/restore.sh (./restore.sh list 查看用法)"
  fi

  # 一键卸载脚本 (停容器→可选删数据→清 crontab→保留物料)
  if [ -f "$BASE_DIR/uninstall.sh" ]; then
    cp_new "$BASE_DIR/uninstall.sh" "$DEPLOY_DIR/uninstall.sh"
    chmod 700 "$DEPLOY_DIR/uninstall.sh"
    log "已安装一键卸载脚本: $DEPLOY_DIR/uninstall.sh (默认保留数据, --purge-data 删除)"
  fi

  # MySQL 客户端服务: 安装 mysql/mysqldump 包装命令
  if grep -q '^  mysql_client:' "$BASE_DIR/docker-compose.yml" 2>/dev/null; then
    install_mysql_client_shims
  fi

  # 本地 MySQL 首启自动导表的 init 目录
  if [ -n "$LOCAL_MYSQL_SVC" ] && [ -d "$BASE_DIR/sql" ]; then
    mkdir -p "$DEPLOY_DIR/$LOCAL_MYSQL_SVC/init"
    cp -f "$BASE_DIR"/sql/*.sql "$DEPLOY_DIR/$LOCAL_MYSQL_SVC/init/" 2>/dev/null || true
  fi

  # SELinux 环境兜底
  if command -v getenforce >/dev/null 2>&1 && [ "$(getenforce 2>/dev/null || true)" = "Enforcing" ]; then
    chcon -R system_u:object_r:container_file_t:s0 "$DEPLOY_DIR" 2>/dev/null \
      || warn "SELinux 标签设置失败, 如遇挂载权限问题请手工执行: chcon -R system_u:object_r:container_file_t:s0 $DEPLOY_DIR"
    log "SELinux 环境已自动设置容器文件标签"
  fi
  log "配置与持久化目录就绪"
}

# 安装/卸载数据库备份定时任务(crontab), 幂等可重跑
# BACKUP_CRONS=("engine|cron" ...) 每种数据库独立调度, backup.conf 内有对应引擎开关
install_backup() {
  if [ -n "${BACKUP_CRONS:-}" ]; then
    hr; log "【6/9】配置数据库定时备份"
    cp_new "$BASE_DIR/backup.sh"   "$DEPLOY_DIR/backup.sh"
    cp_new "$BASE_DIR/backup.conf" "$DEPLOY_DIR/backup.conf"
    chmod 700 "$DEPLOY_DIR/backup.sh"
    chmod 600 "$DEPLOY_DIR/backup.conf"
    mkdir -p "$BACKUP_DIR"
    local tmp entry eng cron
    tmp="$(mktemp)"
    (crontab -l 2>/dev/null | grep -v "# mw-backup" || true) > "$tmp"
    for entry in "${BACKUP_CRONS[@]}"; do
      eng="${entry%%|*}"; cron="${entry#*|}"
      [ -n "$eng" ] && [ -n "$cron" ] || continue
      echo "$cron $DEPLOY_DIR/backup.sh $eng >> $DEPLOY_DIR/backup.log 2>&1 # mw-backup" >> "$tmp"
      log "  - $eng: $cron"
    done
    crontab "$tmp"; rm -f "$tmp"
    log "定时备份已安装(见上方各引擎计划, 保留份数见 manifest.sh)"
    log "备份目录: $BACKUP_DIR, 手工备份: $DEPLOY_DIR/backup.sh [mysql|mysql_ext|pg|mongo|all]"
  else
    # 未启用则清理可能存在的旧任务
    if crontab -l 2>/dev/null | grep -q "# mw-backup"; then
      (crontab -l 2>/dev/null | grep -v "# mw-backup" || true) | crontab -
      log "已移除旧的备份定时任务"
    fi
  fi
}

#------------------------------- 5.5 多机节点分发安装 -------------------------------
# 多机节点(nodes/ 目录 + NODES_COUNT>0)由 distribute.sh 经 SSH 分发安装, deploy.sh 自动串跑:
# 必须先库后服务——MySQL 主/从就绪并完成导表后, nacos/xxl-job 才能一次启动健康。
# 失败不阻断本机部署: 失败节点记入摘要/报告, 修复后重跑 deploy.sh 自动重试(全程幂等),
# 或单独补装 ./distribute.sh <节点名>; MW_SKIP_NODES=1 回到两步模式(手工执行 distribute.sh)。
install_nodes() {
  NODES_FAILED=0
  [ -x "$BASE_DIR/distribute.sh" ] || return 0
  [ "${NODES_COUNT:-0}" -gt 0 ] || return 0
  if [ "${MW_SKIP_NODES:-0}" = "1" ]; then
    log "检测到多机节点 ${NODES_COUNT} 个, MW_SKIP_NODES=1 已跳过自动分发 (请稍后手工执行: ./distribute.sh)"
    return 0
  fi
  hr; log "【7/9】初始化多机节点 (distribute.sh 分发安装, 主库节点优先)"
  if bash "$BASE_DIR/distribute.sh"; then
    log "多机节点分发安装完成"
  else
    NODES_FAILED=1
    warn "部分节点安装失败(明细见上方输出与下方摘要), 本机服务继续部署;"
    warn "修复后重跑 ./deploy.sh 即自动重试, 或单独补装: ./distribute.sh <节点名>"
  fi
}

#------------------------------- 6. SQL 导入 -------------------------------
# 表已存在则跳过 -> 幂等, 支持反复重跑
# 导入统一在 compose up 之前执行(避免 Nacos/XXL-Job 首启因缺表/缺库报错):
#   外部库走 mysql 客户端镜像; 多机 MySQL 先由 install_nodes 分发装好主库再走网络导入;
#   本地库导入在 up 且 MySQL 健康之后兜底执行(首启也会由 init 目录自动导入)。

# 本地库: docker exec 进 mysql 容器查询/导入
local_table_count() { # <svc> <schema>
  docker exec -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" "$1" mysql -uroot -N \
    -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$2';" 2>/dev/null || echo 0
}
local_import() { # <svc> <sqlfile>
  docker exec -i -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" "$1" \
    mysql -uroot --default-character-set=utf8mb4 -f 2>/dev/null < "$2"
}

# 外部库: 用 mysql 客户端镜像 + host 网络查询/导入(127.0.0.1 也正确指向宿主机)
remote_query() { # <sql> ; 需先设置 R_HOST R_PORT R_USER R_PASS ; 失败返回非0
  docker run --rm -i --network host -e MYSQL_PWD="$R_PASS" "$MYSQL_CLIENT_IMG" \
    mysql -h"$R_HOST" -P"$R_PORT" -u"$R_USER" --default-character-set=utf8mb4 -N -e "$1" 2>/dev/null
}
remote_import() { # <sqlfile>
  docker run --rm -i --network host -e MYSQL_PWD="$R_PASS" "$MYSQL_CLIENT_IMG" \
    mysql -h"$R_HOST" -P"$R_PORT" -u"$R_USER" --default-character-set=utf8mb4 -f < "$1"
}

# XXL-Job 版本升级 SQL(所选版本声明 sql_upgrades 时 XXL_UPGRADES 非空): 新建库/已有库都幂等执行,
# "表/列/索引已存在"类报错由 mysql -f 容忍并继续, 真正的失败会体现在部署日志(可人工核对)。
apply_xxl_upgrades_remote() { # 需先设置 R_HOST/R_PORT/R_USER/R_PASS
  local f
  for f in "${XXL_UPGRADES[@]+"${XXL_UPGRADES[@]}"}"; do
    [ -n "$f" ] || continue
    [ -f "$BASE_DIR/$f" ] || { warn "升级 SQL 缺失, 跳过: $f"; continue; }
    log "应用 XXL-Job 版本升级 SQL: $f (幂等执行, 已存在类报错可忽略)"
    remote_import "$BASE_DIR/$f" && log "升级 SQL 已执行: $f" \
      || warn "升级 SQL 执行报错, 请人工核对: $f"
  done
}
apply_xxl_upgrades_local() { # <svc>
  local svc="$1" f
  for f in "${XXL_UPGRADES[@]+"${XXL_UPGRADES[@]}"}"; do
    [ -n "$f" ] || continue
    [ -f "$BASE_DIR/$f" ] || { warn "升级 SQL 缺失, 跳过: $f"; continue; }
    log "应用 XXL-Job 版本升级 SQL: $f (幂等执行, 已存在类报错可忽略)"
    local_import "$svc" "$BASE_DIR/$f" && log "升级 SQL 已执行: $f" \
      || warn "升级 SQL 执行报错, 请人工核对: $f"
  done
}

wait_mysql_healthy() { # 等本地 mysql 健康检查通过
  local svc="$1" i
  log "等待 $svc 就绪(首次初始化约 1 分钟)..."
  for i in $(seq 1 100); do
    if [ "$(docker inspect -f '{{.State.Health.Status}}' "$svc" 2>/dev/null || echo na)" = "healthy" ]; then
      log "$svc 已就绪"
      return 0
    fi
    sleep 3
  done
  # 带出容器日志尾部, 离线现场最常见的排障依据(如 mysqld 参数不识别/权限问题)
  hr
  warn "$svc 健康检查超时, 容器日志尾部如下:"
  docker logs --tail 30 "$svc" 2>&1 | sed 's/^/    /'
  hr
  die "$svc 健康检查超时, 请按上方日志排查后重跑部署脚本"
}

wait_mysql_ready() { # 真实鉴权探活: compose 健康检查(mysqladmin ping)在首启初始化的临时库阶段也会通过
  local svc="$1" i
  log "等待 $svc 可用(账号鉴权)..."
  for i in $(seq 1 100); do
    if docker exec -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" "$svc" mysql -uroot -N -e "SELECT 1;" >/dev/null 2>&1; then
      log "$svc 可用"
      return 0
    fi
    sleep 3
  done
  hr
  warn "$svc 鉴权探活超时, 容器日志尾部如下:"
  docker logs --tail 30 "$svc" 2>&1 | sed 's/^/    /'
  hr
  die "$svc 迟迟不可用(root 鉴权失败或未监听), 请按上方日志排查后重跑部署脚本"
}

import_sql_external() { # 外部库: 在 compose up 之前导表
  hr; log "【7/9】初始化外部数据库(已初始化过会自动跳过)"
  local sql schema cnt label

  if [ "${NACOS_IMPORT:-0}" = "1" ] && [ "$NACOS_DB_MODE" = "external" ]; then
    [ -n "$MYSQL_CLIENT_IMG" ] || die "外部数据库导入缺少 mysql 客户端镜像, 请重新打包"
    sql="$BASE_DIR/$NACOS_SQL"; schema="$NACOS_SCHEMA"
    R_HOST="$NACOS_DB_HOST_IMPORT"; R_PORT="$NACOS_DB_PORT"; R_USER="$NACOS_DB_USER"; R_PASS="$NACOS_DB_PASSWORD"
    log "测试外部数据库连接: $R_HOST:$R_PORT (用户 $R_USER)"
    remote_query "SELECT 1;" >/dev/null || die "无法连接外部数据库 $R_HOST:$R_PORT, 请检查地址/账号/防火墙"
    cnt=$(remote_query "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$schema';") || cnt=0
    if [ "${cnt:-0}" -gt 0 ]; then
      log "Nacos 库($schema)已有表, 跳过导入"
    else
      remote_import "$sql" && log "Nacos SQL 已导入外部库 $R_HOST:$R_PORT/$schema" \
        || warn "Nacos SQL 导入报错, 请人工核对后重跑"
    fi
  fi

  if [ "${XXL_IMPORT:-0}" = "1" ] && [ "$XXL_DB_MODE" = "external" ]; then
    [ -n "$MYSQL_CLIENT_IMG" ] || die "外部数据库导入缺少 mysql 客户端镜像, 请重新打包"
    sql="$BASE_DIR/$XXL_SQL"; schema="$XXL_SCHEMA"
    R_HOST="$XXL_DB_HOST_IMPORT"; R_PORT="$XXL_DB_PORT"; R_USER="$XXL_DB_USER"; R_PASS="$XXL_DB_PASSWORD"
    log "测试外部数据库连接: $R_HOST:$R_PORT (用户 $R_USER)"
    remote_query "SELECT 1;" >/dev/null || die "无法连接外部数据库 $R_HOST:$R_PORT, 请检查地址/账号/防火墙"
    cnt=$(remote_query "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$schema';") || cnt=0
    if [ "${cnt:-0}" -gt 0 ]; then
      log "XXL-Job 库($schema)已有表, 跳过建表导入"
    else
      remote_import "$sql" && log "XXL-Job SQL 已导入外部库 $R_HOST:$R_PORT/$schema" \
        || warn "XXL-Job SQL 导入报错, 请人工核对后重跑"
    fi
    apply_xxl_upgrades_remote
  fi
}

import_sql_multihost() { # 多机 MySQL: 主库在节点上, 在 compose up 之前经网络导入(先库后服务)
  # 没有任何导表任务时(db 不含 nacos/xxljob)不需要客户端镜像, 不应因此中断部署
  [ "${MYSQL_MULTIHOST:-0}" = "1" ] || return 0
  local sql schema cnt
  log "初始化多机主库(幂等, 已导入过自动跳过)"
  if [ "${NACOS_IMPORT:-0}" = "1" ] && [ "$NACOS_DB_MODE" = "local" ]; then
    [ -n "$MYSQL_CLIENT_IMG" ] || die "多机 MySQL 导表缺少 mysql 客户端镜像, 请重新打包"
    R_HOST="$NACOS_DB_HOST_IMPORT"; R_PORT="$NACOS_DB_PORT"; R_USER="$NACOS_DB_USER"; R_PASS="$NACOS_DB_PASSWORD"
    sql="$BASE_DIR/$NACOS_SQL"; schema="$NACOS_SCHEMA"
    cnt=$(remote_query "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$schema';" 2>/dev/null || echo 0)
    if [ "${cnt:-0}" -gt 0 ]; then
      log "Nacos 库($schema)已有表, 跳过导入"
    else
      remote_import "$sql" && log "Nacos SQL 已导入多机主库 $R_HOST:$R_PORT/$schema" \
        || warn "Nacos SQL 导入报错, 请人工核对(若为表已存在告警可忽略)"
    fi
  fi
  if [ "${XXL_IMPORT:-0}" = "1" ] && [ "$XXL_DB_MODE" = "local" ]; then
    [ -n "$MYSQL_CLIENT_IMG" ] || die "多机 MySQL 导表缺少 mysql 客户端镜像, 请重新打包"
    R_HOST="$XXL_DB_HOST_IMPORT"; R_PORT="$XXL_DB_PORT"; R_USER="$XXL_DB_USER"; R_PASS="$XXL_DB_PASSWORD"
    sql="$BASE_DIR/$XXL_SQL"; schema="$XXL_SCHEMA"
    cnt=$(remote_query "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$schema';" 2>/dev/null || echo 0)
    if [ "${cnt:-0}" -gt 0 ]; then
      log "XXL-Job 库($schema)已有表, 跳过建表导入"
    else
      remote_import "$sql" && log "XXL-Job SQL 已导入多机主库 $R_HOST:$R_PORT/$schema" \
        || warn "XXL-Job SQL 导入报错, 请人工核对"
    fi
    apply_xxl_upgrades_remote
  fi
}

import_sql_local() { # 本地库: 在 compose up 且 MySQL 健康之后兜底导表
  # 多机守卫: 多机形态无本地库, 导表已由 import_sql_multihost 在 compose up 之前完成。
  # 此守卫曾随拆分重构丢失, 导致多机部署误入单机分支、空容器名鉴权探活超时中断部署 (2026-12-04 真机)
  [ "${MYSQL_MULTIHOST:-0}" = "1" ] && return 0
  local svc sql schema cnt
  log "初始化本地数据库(幂等, 已导入过自动跳过)"

  if [ "${NACOS_IMPORT:-0}" = "1" ] && [ "$NACOS_DB_MODE" = "local" ]; then
    svc="$LOCAL_MYSQL_SVC"; sql="$BASE_DIR/$NACOS_SQL"; schema="$NACOS_SCHEMA"
    wait_mysql_ready "$svc"
    cnt=$(local_table_count "$svc" "$schema")
    if [ "${cnt:-0}" -gt 0 ]; then
      log "Nacos 库($schema)已有表, 跳过导入"
    else
      local_import "$svc" "$sql" && log "Nacos SQL 已导入本地库 $svc/$schema" \
        || warn "Nacos SQL 导入报错, 请人工核对(若为表已存在告警可忽略)"
    fi
  fi

  if [ "${XXL_IMPORT:-0}" = "1" ] && [ "$XXL_DB_MODE" = "local" ]; then
    svc="$LOCAL_MYSQL_SVC"; sql="$BASE_DIR/$XXL_SQL"; schema="$XXL_SCHEMA"
    wait_mysql_ready "$svc"
    cnt=$(local_table_count "$svc" "$schema")
    if [ "${cnt:-0}" -gt 0 ]; then
      log "XXL-Job 库($schema)已有表, 跳过建表导入"
    else
      local_import "$svc" "$sql" && log "XXL-Job SQL 已导入本地库 $svc/$schema" \
        || warn "XXL-Job SQL 导入报错, 请人工核对"
    fi
    apply_xxl_upgrades_local "$svc"
  fi
}

#------------------------------- MySQL 主从(可选形态) -------------------------------
# manifest.sh 中 MYSQL8_TOPOLOGY / MYSQL57_TOPOLOGY = master-slave 时自动配置 GTID 复制; 幂等可重跑。
# 注意: 从库与主库同时首次部署才自动同步; 给已有数据的主库"补挂"从库需手工全量迁移。
# 5.7 与 8.0 复制语句不同(CHANGE MASTER/SHOW SLAVE vs CHANGE REPLICATION SOURCE/SHOW REPLICA), 按 VERSION() 自动选择。
mysql_is_v57() { # <svc> -> 返回 0 表示该容器是 5.7
  local v
  v="$(docker exec -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" "$1" mysql -uroot -N -e "SELECT VERSION();" 2>/dev/null || echo 0)"
  case "$v" in 5.*) return 0 ;; *) return 1 ;; esac
}

setup_one_replication() { # <svc> 对某一代 MySQL 配置主从
  local svc="$1" replica="${1}-replica" legacy=0 sql_change sql_show
  hr; log "配置 $svc 主从复制 (GTID 自动同步)..."
  mysql_is_v57 "$svc" && legacy=1
  if [ "$legacy" = "1" ]; then
    sql_change="CHANGE MASTER TO MASTER_HOST='$svc', MASTER_PORT=3306, MASTER_USER='repl', MASTER_PASSWORD='$MYSQL_ROOT_PASSWORD', MASTER_AUTO_POSITION=1; START SLAVE;"
    sql_show="SHOW SLAVE STATUS\G"
    log "检测到 MySQL 5.7, 使用 CHANGE MASTER/SHOW SLAVE 语法"
  else
    sql_change="CHANGE REPLICATION SOURCE TO SOURCE_HOST='$svc', SOURCE_PORT=3306, SOURCE_USER='repl', SOURCE_PASSWORD='$MYSQL_ROOT_PASSWORD', SOURCE_AUTO_POSITION=1, GET_MASTER_PUBLIC_KEY=1; START REPLICA;"
    sql_show="SHOW REPLICA STATUS\G"
  fi
  wait_mysql_ready "$svc"   # 主库真实可用是授权语句的前提
  docker exec -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" "$svc" mysql -uroot -e \
    "CREATE USER IF NOT EXISTS 'repl'@'%' IDENTIFIED BY '$MYSQL_ROOT_PASSWORD'; ALTER USER 'repl'@'%' IDENTIFIED BY '$MYSQL_ROOT_PASSWORD'; GRANT REPLICATION SLAVE, REPLICATION CLIENT ON *.* TO 'repl'@'%'; FLUSH PRIVILEGES;" \
    || die "repl 账号授权失败(报错见上), 修复后重跑部署脚本"
  wait_mysql_ready "$replica"
  # 判定复制是否已在运行(IO 线程); 表必须真实存在, 查询报错按未运行处理
  local running
  running="$(docker exec -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" "$replica" mysql -uroot -N \
    -e "SELECT COUNT(*) FROM performance_schema.replication_connection_status WHERE SERVICE_STATE='ON';" 2>/dev/null || echo 0)"
  if [ "${running:-0}" -gt 0 ]; then
    log "从库复制已在运行, 跳过配置"
  else
    # 残留的已停通道先停掉(未配置复制时该语句报错, 无害)
    docker exec -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" "$replica" mysql -uroot \
      -e "STOP $([ "$legacy" = "1" ] && echo SLAVE || echo REPLICA);" >/dev/null 2>&1 || true
    docker exec -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" "$replica" mysql -uroot -e "$sql_change" \
      || {
        warn "$replica 复制配置执行失败, 容器日志尾部如下:"
        docker logs --tail 20 "$replica" 2>&1 | sed 's/^/    /'
        die "从库复制配置失败, 请按上方日志排查后重跑部署脚本"
      }
    log "从库已指向主库 $svc (GTID 自动定位)"
  fi
  # 复制线程就绪需要时间(从库要拉取并回放 GTID 流), 轮询等待而非单次判定
  local st ok=""
  for i in $(seq 1 20); do
    st="$(docker exec -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" "$replica" mysql -uroot -e "$sql_show" 2>/dev/null || true)"
    if echo "$st" | grep -qE "(Replica|Slave)_IO_Running: Yes" && echo "$st" | grep -qE "(Replica|Slave)_SQL_Running: Yes"; then
      ok=1; break
    fi
    sleep 3
  done
  if [ -n "$ok" ]; then
    log "主从复制状态: IO/SQL 线程运行正常"
  else
    warn "从库复制线程未就绪, 请复查: docker exec -it $replica mysql -uroot -e '$sql_show'"
  fi
  # 从库加强只读(compose 仅带 --read-only, super_read_only 运行时置位; 重启后重跑本脚本即恢复)
  docker exec -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" "$replica" mysql -uroot -e \
    "SET GLOBAL read_only=1; SET GLOBAL super_read_only=1;" >/dev/null 2>&1 \
    && log "从库已置 super_read_only(超管也只读)" \
    || warn "super_read_only 置位失败(不影响复制), 可手工执行 SET GLOBAL super_read_only=1"
}

setup_mysql_replication() {
  if [ "${MYSQL_MULTIHOST:-0}" = "1" ]; then
    # 复制关系由 distribute.sh -> 各节点 install-node.sh 的初始化 SQL 建立(主库建 repl 账号, 从库 CHANGE REPLICATION SOURCE)
    log "MySQL 主从为多机部署: 复制关系由节点安装脚本建立, 本机不参与 (节点安装状态见下方摘要)"
    return 0
  fi
  local svc topo
  for svc in mysql8 mysql57; do
    if [ "$svc" = "mysql8" ]; then topo="${MYSQL8_TOPOLOGY:-single}"; else topo="${MYSQL57_TOPOLOGY:-single}"; fi
    [ "$topo" = "master-slave" ] || continue
    setup_one_replication "$svc"
  done
}

#------------------------------- 增量升级 -------------------------------
# 对比新旧 docker-compose.yml 的每个服务块, 把变更显式列出来:
#   docker compose up -d 本身就只重建配置变化的服务, 这里负责"说清楚改了什么",
#   并在服务被移除时自动清理孤儿容器。提示: .env 里变量值的变化(如密码)由
#   compose 解析后自动检测, 相关容器同样会被重建, 无需人工干预。
compose_svc_names() { # <compose文件> -> 服务名列表
  awk '/^services:/{insvc=1; next} /^[^ #]/{insvc=0} insvc && /^  [A-Za-z0-9_-]+:$/ {print $1}' "$1" 2>/dev/null | tr -d ':'
}

svc_block_hash() { # <compose文件> <服务名> -> 该服务块内容的 md5
  awk -v t="$2" '
    /^  [A-Za-z0-9_-]+:$/ { cur=$1; sub(/:$/,"",cur); insvc=(cur==t) }
    insvc && /^[[:space:]]+[^[:space:]]/ { print }
  ' "$1" 2>/dev/null | md5sum | awk '{print $1}'
}

plan_upgrade() { # $1=旧 compose 路径(首次部署为空)
  UP_CHANGED=""; UP_ADDED=""; UP_REMOVED=""; UP_KEPT=0
  local old="$1" s
  if [ -z "$old" ] || [ ! -f "$old" ]; then
    log "增量升级 - 首次部署, 将创建全部服务"
    return 0
  fi
  local tmp_new="$TMP/svc.new" tmp_old="$TMP/svc.old"
  compose_svc_names "$BASE_DIR/docker-compose.yml" > "$tmp_new"
  compose_svc_names "$old" > "$tmp_old"
  while read -r s; do
    [ -z "$s" ] && continue
    if ! grep -qx "$s" "$tmp_old"; then
      UP_ADDED="$UP_ADDED $s"; continue
    fi
    if [ "$(svc_block_hash "$BASE_DIR/docker-compose.yml" "$s")" = "$(svc_block_hash "$old" "$s")" ]; then
      UP_KEPT=$((UP_KEPT+1))
    else
      UP_CHANGED="$UP_CHANGED $s"
    fi
  done < "$tmp_new"
  while read -r s; do
    [ -z "$s" ] && continue
    grep -qx "$s" "$tmp_new" || UP_REMOVED="$UP_REMOVED $s"
  done < "$tmp_old"
  if [ -n "$UP_CHANGED" ]; then log "增量升级 - 将重建:${UP_CHANGED}"; fi
  if [ -n "$UP_ADDED" ];    then log "增量升级 - 新增服务:${UP_ADDED}"; fi
  if [ -n "$UP_REMOVED" ];  then log "增量升级 - 移除服务:${UP_REMOVED} (自动清理对应容器)"; fi
  if [ "$UP_KEPT" -gt 0 ] && [ -z "$UP_CHANGED$UP_ADDED$UP_REMOVED" ]; then
    log "增量升级 - 配置与上次一致, ${UP_KEPT} 个服务保持运行(不重建)"
  fi
}

#------------------------------- 7. 启动 -------------------------------
startup() {
  hr; log "【8/9】启动服务 (docker compose up -d)"
  # 纯多机部署: 主部署机没有任何本地服务, 跳过启动(节点由 distribute.sh 安装)
  if [ -z "$(compose_svc_names "$DEPLOY_DIR/docker-compose.yml" 2>/dev/null)" ]; then
    log "主部署机无本地服务(纯多机部署), 跳过 compose 启动"
  else
  local old_compose=""
  [ -n "${OLD_ENV_FILE:-}" ] && old_compose="$(dirname "$OLD_ENV_FILE")/docker-compose.yml"
  plan_upgrade "$old_compose"
  local up_flags=""
  [ -n "${UP_REMOVED:-}" ] && up_flags="--remove-orphans"
  if [ "${REDIS_TOPOLOGY:-single}" = "sentinel" ] \
     && ! (cd "$DEPLOY_DIR" && docker compose ps -q redis-sentinel 2>/dev/null | grep -q .); then
    # 哨兵形态首启分两段: 先起主/从, 把主库真实 IP 写进哨兵配置后再起哨兵。
    # 不能用主机名监控: 容器停止时 compose DNS 记录随之消失, 哨兵将无法完成故障仲裁。
    (cd "$DEPLOY_DIR" && docker compose up -d --no-deps redis redis-replica)
    local i ip="" health=""
    for i in $(seq 1 60); do
      ip="$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' redis 2>/dev/null || true)"
      health="$(docker inspect -f '{{.State.Health.Status}}' redis 2>/dev/null || echo na)"
      if [ -n "$ip" ] && [ "$health" = "healthy" ]; then break; fi
      sleep 2
    done
    [ -n "$ip" ] || die "获取 redis 主库 IP 失败, 请重跑部署脚本"
    sed -i "s|^sentinel monitor .*|sentinel monitor mymaster $ip 6379 2|" "$DEPLOY_DIR/redis/sentinel.conf" \
      || die "写 sentinel.conf 失败"
    chown 999:999 "$DEPLOY_DIR/redis/sentinel.conf" 2>/dev/null || true
    log "哨兵监控地址已指向主库 $ip (故障转移后由哨兵自行维护)"
  fi
  (cd "$DEPLOY_DIR" && docker compose up -d $up_flags)
  if [ "${REDIS_TOPOLOGY:-single}" = "sentinel" ]; then
    local j
    for j in $(seq 1 30); do
      if (cd "$DEPLOY_DIR" && docker compose exec -T redis-sentinel redis-cli -p 26379 ping 2>/dev/null) | grep -q PONG; then
        log "哨兵服务存活 (26379 PONG)"
        break
      fi
      [ "$j" = "30" ] && warn "哨兵未响应 PING, 请查看: docker compose logs redis-sentinel"
      sleep 2
    done
  fi
  sleep 5
  (cd "$DEPLOY_DIR" && docker compose ps)
  fi
}

#------------------------------- 9. 健康实测 -------------------------------
# manifest.sh 中的探测清单(打包时生成):
#   HEALTH_WAIT=(容器名...)   等容器 compose 健康检查转 healthy
#   HEALTH_HTTP=("名|url")    从宿主机 curl 实测 HTTP 可用性(2xx/3xx 通过)
wait_healthy() { # <容器名> <最大轮数(每轮3s)>
  local name="$1" rounds="${2:-60}" i st
  for i in $(seq 1 "$rounds"); do
    st="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$name" 2>/dev/null || echo gone)"
    case "$st" in
      healthy) return 0 ;;
      gone)    return 2 ;;   # 容器不存在/已退出
      none)    return 0 ;;   # 未定义健康检查, 交给 HTTP 探测
    esac
    sleep 3
  done
  return 1
}

# HTTP 健康实测的客户端三级降级: curl -> wget -> bash 内建 /dev/tcp。
# 精简/离线系统可能三者皆缺 curl/wget, /dev/tcp 是 bash 自带能力, 无需任何外部工具。
HTTP_FETCH="curl"
detect_http_client() {
  if   command -v curl >/dev/null 2>&1; then HTTP_FETCH="curl"
  elif command -v wget >/dev/null 2>&1; then HTTP_FETCH="wget"
  else HTTP_FETCH="tcp"
  fi
}

http_code_once() { # <url> -> 输出单个 HTTP 状态码(失败输出 000; tcp 降级时 https 输出 TCP)
  local url="$1" code="" line
  case "$HTTP_FETCH" in
    curl)
      code="$(curl -s -o /dev/null -m 5 -w '%{http_code}' "$url" 2>/dev/null || true)"
      echo "${code:-000}"; return ;;
    wget)
      code="$(wget -q -S -T 5 -O /dev/null "$url" 2>&1 | awk '/^[[:space:]]*HTTP\//{print $2; exit}' || true)"
      echo "${code:-000}"; return ;;
  esac
  # /dev/tcp 降级: 发裸 HTTP/1.0 请求读状态行; https 无法在 bash 内做 TLS, 只验证 TCP 端口可达
  local rest hostport path host port
  rest="${url#*://}"
  hostport="${rest%%/*}"
  case "$rest" in */*) path="/${rest#*/}" ;; *) path="/" ;; esac
  host="${hostport%%:*}"
  port="${hostport##*:}"
  [ "$port" = "$host" ] && port=80
  line=""
  if exec 3<>"/dev/tcp/$host/$port" 2>/dev/null; then
    if [ "${url%%://*}" = "https" ]; then
      exec 3>&- 3<&- || true
      echo "TCP"; return
    fi
    printf 'GET %s HTTP/1.0\r\nHost: %s\r\nUser-Agent: deploy-health\r\n\r\n' "$path" "$hostport" >&3
    read -t 5 -r line <&3 || line=""
    exec 3>&- 3<&- || true
  fi
  code="$(printf '%s' "$line" | awk '{print $2}')"
  echo "${code:-000}"
}

http_probe_wait() { # <url> <最大轮数(每轮3s)> -> 输出最后一个 HTTP 状态码
  local url="$1" rounds="${2:-20}" i code="000"
  for i in $(seq 1 "$rounds"); do
    code="$(http_code_once "$url")"
    case "$code" in 2??|3??|TCP) echo "$code"; return 0 ;; esac
    sleep 3
  done
  echo "$code"; return 1
}

health_check() {
  hr; log "【9/9】服务健康实测"
  HEALTH_LINES=()
  HEALTH_BAD=0
  detect_http_client
  case "$HTTP_FETCH" in
    curl) : ;;
    wget) log "未检测到 curl, HTTP 实测改用 wget" ;;
    tcp)  warn "未检测到 curl/wget, HTTP 实测降级为 bash /dev/tcp 裸请求(https 仅验证端口连通性)" ;;
  esac

  local name r url code rc rounds
  for name in "${HEALTH_WAIT[@]+"${HEALTH_WAIT[@]}"}"; do
    [ -z "$name" ] && continue
    printf "  %-12s 容器健康检查 ...\r" "$name"
    # MySQL(含从库)先用鉴权探活判定: 老机器首次初始化(建系统表+临时库)可达数分钟,
    # compose 健康状态常落后于真实可用性, 曾造成"库已能用却报健康检查未通过"
    case "$name" in
      mysql*)
        if docker exec -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" "$name" mysql -uroot -N -e "SELECT 1;" >/dev/null 2>&1; then
          HEALTH_LINES+=("OK|$name|MySQL 鉴权探活通过(实测 SELECT 1)")
          continue
        fi
        ;;
    esac
    rc=0
    rounds=60
    case "$name" in mysql*) rounds=100 ;; esac   # MySQL 首启初始化预算放宽到 300s
    wait_healthy "$name" "$rounds" || rc=$?
    case "$rc" in
      0) HEALTH_LINES+=("OK|$name|容器健康检查通过") ;;
      2) HEALTH_LINES+=("BAD|$name|容器未运行(排查: docker ps -a | grep $name)"); HEALTH_BAD=1 ;;
      *) HEALTH_LINES+=("BAD|$name|健康检查超时(排查: docker logs $name)"); HEALTH_BAD=1 ;;
    esac
  done
  for r in "${HEALTH_HTTP[@]+"${HEALTH_HTTP[@]}"}"; do
    [ -z "$r" ] && continue
    name="${r%%|*}"; url="${r#*|}"
    printf "  %-12s HTTP 实测 %-38s\r" "$name" "$url"
    code="$(http_probe_wait "$url" 20 || true)"
    case "$code" in
      2??|3??) HEALTH_LINES+=("OK|$name|HTTP $code  $url") ;;
      TCP)     HEALTH_LINES+=("OK|$name|TCP 端口可达(无 curl/wget, 未验证 TLS)  $url") ;;
      *)       HEALTH_LINES+=("BAD|$name|HTTP $code  $url (排查: docker logs $name)"); HEALTH_BAD=1 ;;
    esac
  done
  echo ""
  if [ "$HEALTH_BAD" -eq 0 ]; then
    log "健康实测全部通过"
  else
    warn "部分服务健康实测未通过, 明细见下方部署摘要 (服务可能仍在启动中, 可稍后 docker compose ps 复查)"
  fi
}

detect_ip() {
  local ip=""
  ip=$(hostname -I 2>/dev/null | awk '{print $1}') || true
  if [ -z "$ip" ]; then
    ip=$(ip -4 addr show scope global 2>/dev/null | awk '/inet /{split($2,a,"/");print a[2];exit}') || true
  fi
  [ -z "$ip" ] && ip=$(hostname 2>/dev/null) || true
  echo "${ip:-127.0.0.1}"
}

# 日常运维命令清单: 终端直接打印 + 原文写进部署报告(两处保证一致)
# T: 按打包时选择的语言(DEPLOY_LANG=zh/en)输出双语文案
T() { if [ "${DEPLOY_LANG:-zh}" = "en" ]; then printf '%s' "$2"; else printf '%s' "$1"; fi; }

print_commands() {
  local s
  echo "  cd $DEPLOY_DIR"
  echo "  docker compose ps                      # $(T '容器状态一览' 'container status overview')"
  echo "  docker compose logs -f                 # $(T '跟看全部日志' 'follow all logs')"
  for s in "${CONTAINER_NAMES[@]+"${CONTAINER_NAMES[@]}"}"; do
    [ -z "$s" ] && continue
    printf '  docker compose logs -f %-14s # %s %s\n' "$s" "$s" "$(T '日志' 'logs')"
  done
  echo "  docker compose restart                 # $(T '重启全部(单个: docker compose restart <服务名>)' 'restart all (single: docker compose restart <svc>)')"
  echo "  docker compose down                    # $(T '停止(数据目录保留, 不删除)' 'stop (data dirs kept, nothing removed)')"
  if [ -f "$DEPLOY_DIR/backup.sh" ]; then
    echo "  ./backup.sh                            # $(T '手工全量备份(按库分文件)' 'manual full backup (one file per database)')"
  fi
  if [ -f "$DEPLOY_DIR/restore.sh" ]; then
    echo "  ./restore.sh list                      # $(T '列出数据库备份' 'list database backups')"
  fi
}

rpt() { printf '%s\n' "$*" >> "$REPORT_FILE"; }

# 生成部署报告(纯文本, 每次执行 deploy.sh 自动覆盖重写; 语言随打包选择 DEPLOY_LANG)
write_report() { # $1=本机IP
  local ip="$1" hl st txt s line
  REPORT_FILE="$DEPLOY_DIR/部署报告.txt"
  local now os_pretty docker_ver compose_ver
  now="$(date '+%Y-%m-%d %H:%M:%S')"
  os_pretty="$( ( . /etc/os-release 2>/dev/null && printf '%s' "$PRETTY_NAME" ) || head -1 /etc/redhat-release 2>/dev/null || true)"
  [ -n "$os_pretty" ] || os_pretty="$(uname -s)"
  docker_ver="$(docker -v 2>/dev/null || echo unknown)"
  compose_ver="$(docker compose version --short 2>/dev/null || docker compose version 2>/dev/null | head -1 || echo unknown)"
  : > "$REPORT_FILE"

  rpt "================================================================"
  rpt "  $(T '中间件离线部署报告' 'Middleware Offline Deployment Report')    $(T '项目' 'project'): ${PROJECT:-middleware}"
  rpt "================================================================"
  rpt ""
  rpt "$(T '部署时间' 'deployed at')  : $now"
  rpt "$(T '服务器' 'server')    : $(hostname 2>/dev/null || uname -n)  ($(uname -m))"
  rpt "$(T '系统' 'OS')      : $os_pretty"
  rpt "$(T '内核' 'kernel')    : $(uname -r)"
  rpt "$(T '本机IP' 'host IP')    : $ip"
  rpt "$(T '部署包' 'bundle')    : ${BUNDLE_NAME:-$(T 'unknown(已解包)' 'unknown (unpacked)')}"
  rpt "Docker    : $docker_ver"
  rpt "Compose   : $compose_ver"
  rpt "$(T '部署目录' 'deploy dir')  : $DEPLOY_DIR"
  rpt "$(T 'Docker数据' 'Docker data'): $DOCKER_DATA_ROOT"
  rpt ""
  rpt "----------------------------------------------------------------"
  rpt "$(T '一、服务清单与访问入口' '1. Services & access endpoints')"
  rpt "----------------------------------------------------------------"
  for s in "${SUMMARY_LINES[@]+"${SUMMARY_LINES[@]}"}"; do
    [ -z "$s" ] && continue
    s="${s//__IP__/$ip}"
    s="${s//__NODE_IP__/$ip}"   # 兼容旧包/第三方插件遗留的 __NODE_IP__ 占位符
    rpt "  $s"
  done
  rpt ""
  rpt "----------------------------------------------------------------"
  rpt "$(T '二、健康实测结果' '2. Health check results')"
  rpt "----------------------------------------------------------------"
  if [ -n "${HEALTH_LINES+x}" ]; then
    for hl in "${HEALTH_LINES[@]+"${HEALTH_LINES[@]}"}"; do
      st="${hl%%|*}"; txt="${hl#*|}"
      if [ "$st" = "OK" ]; then rpt "  ✓ $txt"; else rpt "  ✗ $txt"; fi
    done
  else
    rpt "  $(T '未执行' 'not executed')"
  fi
  # 多机节点安装结果(与部署摘要同源: nodes/.install-status)
  if [ -f "$DEPLOY_DIR/nodes/.install-status" ]; then
    local nst nname ntxt
    rpt ""
    rpt "  $(T '多机节点安装结果' 'Multi-host node install results'):"
    while IFS='|' read -r nst nname ntxt; do
      [ -n "${nname:-}" ] || continue
      if [ "$nst" = "ok" ]; then rpt "    ✓ $nname ($ntxt)"; else rpt "    ✗ $nname ($ntxt)"; fi
    done < "$DEPLOY_DIR/nodes/.install-status"
  fi
  rpt ""
  rpt "----------------------------------------------------------------"
  rpt "$(T '三、日常运维命令(在' '3. Daily operations (run inside') $DEPLOY_DIR$(T ' 下执行)' ')')"
  rpt "----------------------------------------------------------------"
  print_commands >> "$REPORT_FILE"
  rpt ""
  rpt "----------------------------------------------------------------"
  rpt "$(T '四、账号与安全' '4. Accounts & security')"
  rpt "----------------------------------------------------------------"
  rpt "  $(T '账号密码文件' 'credentials file'): $DEPLOY_DIR/.env ($(T '权限600, 含全部明文密码, 请妥善管控' 'mode 600, contains all plaintext passwords, keep it safe'))"
  if grep -qE '^  nacos:' "$DEPLOY_DIR/docker-compose.yml" 2>/dev/null; then
    rpt "  Nacos $(T '控制台' 'console'): $(T '入口见「一」; 初始账号在 .env (NACOS_AUTH_USER/NACOS_AUTH_PASSWORD), 登录后请改密' 'endpoint in section 1; initial credentials in .env (NACOS_AUTH_USER/NACOS_AUTH_PASSWORD), change after login')"
  fi
  if grep -qE '^  xxljob:' "$DEPLOY_DIR/docker-compose.yml" 2>/dev/null; then
    rpt "  XXL-Job $(T '控制台' 'console'): $(T '入口见「一」; 初始账号 admin, 初始密码为 .env 中 XXL_JOB_ADMIN_PASSWORD(打包时按该值初始化), 登录后请改密' 'endpoint in section 1; initial user admin with password .env XXL_JOB_ADMIN_PASSWORD (SQL initialized with it), change after login')"
  fi
  if grep -qE '^  minio:' "$DEPLOY_DIR/docker-compose.yml" 2>/dev/null; then
    rpt "  MinIO        : root $(T '账号在' 'credentials in') .env (MINIO_ROOT_USER/MINIO_ROOT_PASSWORD)"
  fi
  rpt "  $(T '端口/密码等变更请用本地打包器重新打包, 勿直接改服务器文件' 'change ports/passwords in the local packer and re-pack; do not edit server files directly')"
  rpt ""
  rpt "----------------------------------------------------------------"
  rpt "$(T '五、数据库备份' '5. Database backup')"
  rpt "----------------------------------------------------------------"
  if [ -n "${BACKUP_CRONS:-}" ]; then
    rpt "  $(T '定时备份' 'scheduled'):"
    local _e _c
    for _e in "${BACKUP_CRONS[@]}"; do
      _c="${_e#*|}"; _e="${_e%%|*}"
      rpt "    - $_e: crontab '$_c'"
    done
    rpt "  $(T '备份目录' 'backup dir'): $BACKUP_DIR ($(T '按库分文件 gzip, 各引擎保留份数见 backup.conf' 'one gzip per database, per-engine retention in backup.conf'))"
    [ -f "$DEPLOY_DIR/backup.sh" ]  && rpt "  $(T '手工备份' 'manual backup'): $DEPLOY_DIR/backup.sh [mysql|mysql_ext|pg|mongo|all]"
    [ -f "$DEPLOY_DIR/restore.sh" ] && rpt "  $(T '备份恢复' 'restore'): $DEPLOY_DIR/restore.sh list ($(T '恢复指定库' 'restore one DB'): ./restore.sh <svc> <db>)"
  else
    rpt "  $(T '未启用 (如需, 在本地打包器配置后重新打包部署)' 'not enabled (configure in the local packer and re-pack to enable)')"
  fi
  rpt ""
  rpt "----------------------------------------------------------------"
  rpt "$(T '六、本次配置变更 (与上次部署契约对比)' '6. Changes vs last deployment contract')"
  rpt "----------------------------------------------------------------"
  if [ "${#CONTRACT_DIFF_LINES[@]}" -gt 0 ]; then
    for line in "${CONTRACT_DIFF_LINES[@]}"; do rpt "  $line"; done
  else
    rpt "  $(T '无变更或首次部署 (契约一致)' 'No changes or first deployment (contract matches)')"
  fi
  rpt "  $(T '契约基线' 'Contract baseline'): $DEPLOY_DIR/.contract-lines.txt"
  rpt ""
  rpt "$(T '本报告由 deploy.sh 在部署完成时自动生成, 每次执行会覆盖重写' 'Generated automatically by deploy.sh on each deployment run')"
  rpt "$(T '机器可读报告' 'Machine-readable report'): $DEPLOY_DIR/部署报告.json"
  chmod 644 "$REPORT_FILE" 2>/dev/null || true
  write_report_json "$ip"
}

summary() {
  local ip line
  ip="$(detect_ip)"
  hr; log "部署完成! 部署目录: $DEPLOY_DIR"
  echo
  for line in "${SUMMARY_LINES[@]+"${SUMMARY_LINES[@]}"}"; do
    [ -z "$line" ] && continue
    line="${line//__IP__/$ip}"
    line="${line//__NODE_IP__/$ip}"
    echo "  $line"
  done
  # 多机节点安装结果(distribute.sh 落盘 nodes/.install-status; 单机包无此文件则整块不显示)
  if [ -f "$DEPLOY_DIR/nodes/.install-status" ]; then
    echo
    if [ "${NODES_FAILED:-0}" = "0" ]; then
      echo -e "  ${GREEN}$(T '多机节点' 'Multi-host nodes')${NC}"
    else
      echo -e "  ${RED}$(T '多机节点(部分未成功)' 'Multi-host nodes (some failed)')${NC}"
    fi
    local nl nst nname ntxt failed_names=""
    while IFS='|' read -r nst nname ntxt; do
      [ -n "${nname:-}" ] || continue
      if [ "$nst" = "ok" ]; then
        echo -e "    ${GREEN}✓${NC} $nname ($ntxt)"
      else
        echo -e "    ${RED}✗${NC} $nname ($ntxt)"
        failed_names="$failed_names $nname"
      fi
    done < "$DEPLOY_DIR/nodes/.install-status"
    if [ -n "$failed_names" ]; then
      echo -e "    ${YELLOW}$(T '补装失败节点' 'Re-install failed nodes')${NC}: ./distribute.sh$failed_names"
    fi
  fi
  if [ -n "${HEALTH_LINES+x}" ]; then
    echo
    if [ "${HEALTH_BAD:-0}" -eq 0 ]; then
      echo -e "  ${GREEN}$(T '健康实测' 'Health checks')${NC}"
    else
      echo -e "  ${RED}$(T '健康实测(部分未通过)' 'Health checks (some failed)')${NC}"
    fi
    local hl st txt
    for hl in "${HEALTH_LINES[@]+"${HEALTH_LINES[@]}"}"; do
      st="${hl%%|*}"; txt="${hl#*|}"
      if [ "$st" = "OK" ]; then
        echo -e "    ${GREEN}✓${NC} $txt"
      else
        echo -e "    ${RED}✗${NC} $txt"
      fi
    done
  fi
  echo
  echo -e "  账号密码: $DEPLOY_DIR/.env (权限600)"
  if [ -f "$DEPLOY_DIR/restore.sh" ]; then
    echo -e "  备份恢复: $DEPLOY_DIR/restore.sh list   (恢复指定库: ./restore.sh <服务> <库名>)"
  fi
  echo
  echo -e "  ${CYAN}常用命令(在部署目录下执行, 日志用 docker compose 查看)${NC}"
  print_commands
  echo
  write_report "$ip"
  log "部署报告已生成: $DEPLOY_DIR/部署报告.txt (每次执行 deploy.sh 自动重写)"
  echo -e "  ${YELLOW}注意: 端口/密码等变更请用本地打包器重新打包, 勿直接改服务器文件${NC}"
  hr
}

#------------------------------- Kafka SASL 用户注册(可选) -------------------------------
# manifest.sh 中 KAFKA_AUTH=1 时, 在 broker 就绪后于内网监听(9092)注册 SCRAM 用户 admin;
# 宿主机监听(9094, SASL_PLAINTEXT)的 JAAS 在 compose 中已按 KAFKA_PASSWORD 配好。幂等可重跑。
setup_kafka_auth() {
  [ "${KAFKA_AUTH:-0}" = "1" ] || return 0
  hr; log "注册 Kafka SCRAM 用户 (admin)..."
  local i
  for i in $(seq 1 80); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' kafka 2>/dev/null || echo na)" = "healthy" ] && break
    [ "$i" = "80" ] && die "kafka 未就绪, 无法注册 SCRAM 用户, 请查看 docker logs kafka"
    sleep 3
  done
  if docker exec kafka /opt/kafka/bin/kafka-configs.sh --bootstrap-server localhost:9092 \
      --alter --entity-type users --entity-name admin \
      --add-config "SCRAM-SHA-256=[password=${KAFKA_PASSWORD}]" >/dev/null 2>&1; then
    log "Kafka SCRAM 用户 admin 已注册 (宿主机 9094 通过 SASL/SCRAM 访问)"
  else
    warn "SCRAM 用户注册失败, 宿主机 SASL 监听暂不可用; 可手工执行:"
    warn "  docker exec kafka /opt/kafka/bin/kafka-configs.sh --bootstrap-server localhost:9092 --alter --entity-type users --entity-name admin --add-config 'SCRAM-SHA-256=[password=xxx]'"
  fi
}

#------------------------------- Kibana 服务账号(可选) -------------------------------
# kibana 9 禁止以 elastic 超级用户运行: 在 ES 就绪后启用内置 kibana_system 账号并置密码。幂等可重跑。
setup_kibana_user() {
  [ "${KIBANA_BOOTSTRAP:-0}" = "1" ] || return 0
  hr; log "启用 Elasticsearch kibana_system 服务账号..."
  # ELASTIC_PASSWORD 只在 .env 里(manifest 不导出), set -u 下需显式兜底读取; 去引号
  if [ -z "${ELASTIC_PASSWORD:-}" ] && [ -f "$BASE_DIR/.env" ]; then
    ELASTIC_PASSWORD="$(grep -E '^ELASTIC_PASSWORD=' "$BASE_DIR/.env" | head -1 | cut -d= -f2- | tr -d '\"')"
  fi
  local i code
  for i in $(seq 1 60); do
    code=$(curl -s -m 5 -o /dev/null -w '%{http_code}' -u "elastic:$ELASTIC_PASSWORD" -X PUT       "http://127.0.0.1:9200/_security/user/kibana_system/_password" -H 'Content-Type: application/json'       -d "{\"password\":\"$ELASTIC_PASSWORD\"}" 2>/dev/null || echo 000)
    [ "$code" = "200" ] && { log "kibana_system 账号已启用"; return 0; }
    sleep 5
  done
  warn "kibana_system 账号启用失败(ES 未就绪或密码不符), kibana 可能无法启动, 请检查 ES 后重跑部署脚本"
}

#===============================================================================
# K8s 集群部署(打包时勾选了集群才有): 先用 KubeKey 建集群(多节点 SSH, 耗时较长),
# 成功后再继续中间件部分; 纯集群包(CLUSTER_ONLY=1)在集群就绪后直接结束。
deploy_cluster() {
  if [ "${CLUSTER_ENABLED:-0}" != "1" ] || [ ! -x "$BASE_DIR/deploy-cluster.sh" ]; then
    return 0
  fi
  hr; log "【0.5/9】部署 Kubernetes 集群 (KubeKey · ${CLUSTER_KUBE_VERSION:-})"
  bash "$BASE_DIR/deploy-cluster.sh" || die "K8s 集群部署失败, 中间件部分未执行; 修复后重跑 ./deploy.sh (幂等)"
  if [ "${CLUSTER_ONLY:-0}" = "1" ]; then
    hr; log "本包仅含 K8s 集群, 部署完成 (报告: cluster-k8s-报告.txt)"; exit 0
  fi
  log "K8s 集群就绪, 继续中间件部署..."
}

main() {
  local _a
  for _a in "$@"; do
    case "$_a" in
      --dry-run) DRY_RUN=1 ;;
      -h|--help) echo "用法: ./deploy.sh [--dry-run]   # --dry-run 只预检并显示契约变更, 不部署|Usage: ./deploy.sh [--dry-run]  # preflight + contract diff only"; return 0 ;;
      *) die "未知参数: $_a (仅支持 --dry-run / --help)|Unknown option: $_a (only --dry-run / --help)" ;;
    esac
  done
  verify_bundle_integrity
  preflight
  contract_diff
  if [ "$DRY_RUN" -eq 1 ]; then
    check_ports
    hr; log "$(T 'dry-run 完成: 未做任何变更, 去掉 --dry-run 即正式部署' 'Dry run complete: no changes made; remove --dry-run to deploy')"
    return 0
  fi
  install_java
  deploy_cluster
  install_docker
  install_compose
  load_images
  check_ports
  apply_sysctl
  prepare_deploy_dir
  install_backup
  install_nodes
  import_sql_external
  import_sql_multihost
  startup
  import_sql_local
  setup_kafka_auth
  setup_kibana_user
  setup_mysql_replication
  health_check
  summary
  contract_save_baseline
}
main "$@"
