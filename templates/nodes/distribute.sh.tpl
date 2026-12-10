#!/usr/bin/env bash
# 由 packer.py 自动生成 — 多机节点分发安装 (在主部署机上执行, deploy.sh 会自动串跑)
# 用法: ./distribute.sh            分发全部节点 (按主节点优先顺序)
#       ./distribute.sh node2 ...  只分发指定节点 (重装/补发)
# 认证(按优先级):
#   1. SSH 免密 (此前配置过, 或本脚本此前运行时已自动配置) — 推荐;
#   2. 无人值守: export MW_SSH_PASSWORD='...' (需 sshpass, 包内自带 packages/<架构>/ 二进制);
#   3. 交互终端运行: 提示输入一次节点密码(统一密码), 自动推送本机公钥转免密, 之后重跑零输入。
# 安全: SSH 密码绝不写进包(包内 NODES 第 5 段恒为空), 避免凭据随离线包扩散;
#       交互/环境变量注入的密码仅存于内存, 推完公钥即不再使用。
set -uo pipefail
cd "$(dirname "$0")"
NODES=(@@NODES@@)
DEPLOY_DIR=@@DEPLOY_DIR@@
PKG_SUB=@@PKG_SUB@@
COMPOSE_BIN="packages/$PKG_SUB/docker-compose-linux-$PKG_SUB"
SSHPASS_BIN="packages/$PKG_SUB/sshpass-linux-$PKG_SUB"
STATUS_FILE="$DEPLOY_DIR/nodes/.install-status"
JAVA_NODES=(@@JAVA_NODES@@)
FAILED=()

# 目标 IP 是否为本机地址(本机节点免 ssh/tar 管道: 环回传输边读边写同一目录, tar 报 "file changed")
is_local_ip() {
  [ "$1" = "127.0.0.1" ] && return 0
  ip -o addr show 2>/dev/null | awk '{print $4}' | grep -q "^$1/" && return 0
  hostname -I 2>/dev/null | grep -qw "$1" && return 0
  return 1
}

log(){ printf '\033[32m[distribute]\033[0m %s\n' "$*"; }
warn(){ printf '\033[33m[distribute]\033[0m %s\n' "$*"; }

[ ${#NODES[@]} -gt 0 ] || { echo "无多机节点, 无需分发"; exit 0; }

ONLY=("$@")

# ---- 节点安装状态文件: deploy.sh 摘要/部署报告读取; 全量分发重置, 补发剔除旧行后追加 ----
mkdir -p "$DEPLOY_DIR/nodes" 2>/dev/null || true
if [ ${#ONLY[@]} -eq 0 ]; then
  : > "$STATUS_FILE"
elif [ -f "$STATUS_FILE" ]; then
  tmp_st="$(mktemp)"
  while IFS='|' read -r st nm dt; do
    [ -n "${nm:-}" ] || continue
    keep=1; for o in "${ONLY[@]}"; do [ "$o" = "$nm" ] && keep=0; done
    [ "$keep" = 1 ] && echo "$st|$nm|$dt" >> "$tmp_st"
  done < "$STATUS_FILE"
  mv "$tmp_st" "$STATUS_FILE"
fi
record_status(){ # <NAME> <ok|failed> <detail>  (detail 内不可含 '|')
  echo "$2|$1|$3" >> "$STATUS_FILE"
}

# ---- 部署机密钥: 无则生成(不设口令), 供推公钥转免密 ----
PUBKEY=""
for _k in id_ed25519 id_rsa; do
  [ -f "$HOME/.ssh/$_k.pub" ] && { PUBKEY="$(cat "$HOME/.ssh/$_k.pub")"; break; }
done
if [ -z "$PUBKEY" ]; then
  mkdir -p "$HOME/.ssh" && chmod 700 "$HOME/.ssh"
  if ssh-keygen -t ed25519 -N '' -f "$HOME/.ssh/id_ed25519" -q 2>/dev/null; then
    PUBKEY="$(cat "$HOME/.ssh/id_ed25519.pub")"
  else
    # 极老系统的 ssh-keygen 不支持 ed25519, 回退 rsa2048
    ssh-keygen -t rsa -b 2048 -N '' -f "$HOME/.ssh/id_rsa" -q 2>/dev/null \
      && PUBKEY="$(cat "$HOME/.ssh/id_rsa.pub")"
  fi
fi

# ---- sshpass: 系统无则从包内二进制补装到 ~/.local/bin (推公钥/密码登录必需) ----
SSHPASS_CMD=""
if command -v sshpass >/dev/null 2>&1; then
  SSHPASS_CMD="sshpass"
elif [ -f "$SSHPASS_BIN" ]; then
  if mkdir -p "$HOME/.local/bin" && cp "$SSHPASS_BIN" "$HOME/.local/bin/sshpass" \
     && chmod +x "$HOME/.local/bin/sshpass"; then
    case ":$PATH:" in
      *":$HOME/.local/bin:"*) ;;
      *) export PATH="$HOME/.local/bin:$PATH" ;;
    esac
    if command -v sshpass >/dev/null 2>&1; then
      SSHPASS_CMD="sshpass"
      log "已从包内安装 sshpass 到 ~/.local/bin"
    fi
  fi
fi

CACHED_PW=""
ask_password() { # 首个需要密码的节点统一问一次(不回显不落盘); 直接回车=放弃密码模式
  [ -n "$CACHED_PW" ] && return 0
  if [ ! -t 0 ]; then
    warn "存在未免密节点且当前非交互终端, 无法询问密码:"
    warn "  无人值守: export MW_SSH_PASSWORD='...' 后重跑; 或先手工: ssh-copy-id <user>@<节点IP>"
    return 1
  fi
  if [ -z "$SSHPASS_CMD" ]; then
    warn "本机无 sshpass(包内二进制缺失), 密码登录不可用; 请手工: ssh-copy-id <user>@<节点IP>"
    return 1
  fi
  printf '检测到节点未配 SSH 免密, 请输入节点密码(所有节点共用, 不回显; 直接回车跳过): '
  read -rs CACHED_PW; echo
}

ensure_auth() { # <NAME> <RUSER> <RIP> <RSSH> -> 0=BatchMode 可用; 1=该节点无认证通道
  local name="$1" ruser="$2" rip="$3" rssh="$4" pw=""
  if ssh -p "$rssh" -o BatchMode=yes -o ConnectTimeout=8 "$ruser@$rip" true 2>/dev/null; then
    return 0
  fi
  if [ -n "${MW_SSH_PASSWORD:-}" ]; then
    pw="$MW_SSH_PASSWORD"
  else
    ask_password || return 1
    pw="$CACHED_PW"
    [ -n "$pw" ] || { warn "[$name] 未输入密码且未配免密, 已跳过 (配置免密后重跑即可)"; return 1; }
  fi
  if [ -z "$PUBKEY" ]; then
    warn "[$name] 本机无可用 SSH 密钥且 ssh-keygen 不可用, 无法自动配置免密; 请手工: ssh-copy-id -p $rssh $ruser@$rip"
    return 1
  fi
  # 密码仅此一用: 幂等推送本机公钥 -> 立即转免密(之后重跑不再需要密码)
  if SSHPASS="$pw" "$SSHPASS_CMD" -e ssh -p "$rssh" -o StrictHostKeyChecking=no -o ConnectTimeout=8 \
       "$ruser@$rip" "mkdir -p ~/.ssh && chmod 700 ~/.ssh && touch ~/.ssh/authorized_keys \
         && chmod 600 ~/.ssh/authorized_keys \
         && grep -qF '$PUBKEY' ~/.ssh/authorized_keys || echo '$PUBKEY' >> ~/.ssh/authorized_keys" 2>/dev/null \
     && ssh -p "$rssh" -o BatchMode=yes -o ConnectTimeout=8 "$ruser@$rip" true 2>/dev/null; then
    log "[$name] 公钥已推送, 免密配置完成"
    return 0
  fi
  warn "[$name] 密码登录失败(密码不符或节点禁用密码登录); 可手工: ssh-copy-id -p $rssh $ruser@$rip"
  return 1
}

for NODE in "${NODES[@]}"; do
  IFS='|' read -r NAME RUSER RIP RSSH RPASS <<< "$NODE"
  # 第 5 段(密码)恒为空占位; 密码只经 MW_SSH_PASSWORD 或交互输入进入内存
  if [ ${#ONLY[@]} -gt 0 ]; then
    keep=0; for o in "${ONLY[@]}"; do [ "$o" = "$NAME" ] && keep=1; done
    [ $keep -eq 0 ] && continue
  fi
  HAS_JAVA=0; HAS_SVCS=0
  # Java 物料在包根 java/(共享单份), nodes/<名>/java 不存在——按打包时渲染的 JAVA_NODES 名单判定
  for jn in "${JAVA_NODES[@]}"; do [ "$jn" = "$NAME" ] && HAS_JAVA=1; done
  [ -f "nodes/$NAME/docker-compose.yml" ] && HAS_SVCS=1
  # 认证先行: 推公钥后全程 BatchMode(免密), 不再依赖密码
  SSHC=(ssh -p "$RSSH" -o BatchMode=yes)
  SCPC=(scp -P "$RSSH" -q)
  log "[$NAME] 预检 $RUSER@$RIP:$RSSH ..."
  PRECHECK="true"; [ "$HAS_SVCS" = 1 ] && PRECHECK="command -v docker >/dev/null 2>&1"
  # 本机节点不走 SSH 预检: 部署机 root 未给自己发免密时 ssh 自连会失败,
  # 曾导致本机节点被"SSH 连接失败或未安装 Docker"的误导性提示跳过 (真机首测踩坑)
  if is_local_ip "$RIP"; then
    if [ "$HAS_SVCS" = 1 ] && ! command -v docker >/dev/null 2>&1; then
      warn "[$NAME] 本机节点未安装 Docker, 已跳过"
      record_status "$NAME" failed "本机未安装 Docker"
      FAILED+=("$NAME"); continue
    fi
  elif ! ensure_auth "$NAME" "$RUSER" "$RIP" "$RSSH"; then
    record_status "$NAME" failed "SSH 认证不可用(免密/密码均失败)"
    FAILED+=("$NAME"); continue
  else
    if ! "${SSHC[@]}" "$RUSER@$RIP" "$PRECHECK" 2>/dev/null; then
      # 节点无 Docker: 把包根 packages/<架构>/docker-*.tgz 传到节点目录, install-node.sh 离线自举安装
      DTGZ="$(ls packages/$PKG_SUB/docker-*.tgz 2>/dev/null | head -1 || true)"
      if [ -z "$DTGZ" ]; then
        warn "[$NAME] 节点未安装 Docker 且包内无离线 Docker 包(packages/$PKG_SUB/docker-*.tgz), 已跳过"
        record_status "$NAME" failed "节点未安装 Docker 且无自举物料"
        FAILED+=("$NAME"); continue
      fi
      log "[$NAME] 节点未安装 Docker, 传输离线安装包自举 ($(basename "$DTGZ"), $(du -m "$DTGZ" | cut -f1) MB)..."
      if ! tar czf - -C "$(dirname "$DTGZ")" "$(basename "$DTGZ")" \
           | "${SSHC[@]}" "$RUSER@$RIP" "mkdir -p '$DEPLOY_DIR/nodes/$NAME/packages' && tar xzf - -C '$DEPLOY_DIR/nodes/$NAME/packages'"; then
        warn "[$NAME] Docker 离线包传输失败, 已跳过"
        record_status "$NAME" failed "Docker 离线包传输失败"
        FAILED+=("$NAME"); continue
      fi
      log "[$NAME] Docker 离线包已就位, install-node.sh 将自举安装"
    fi
  fi
  # compose 检查/补装: 本机节点不走 SSH(与上面预检同因, 未给自己发免密时 ssh 自连必败,
  # 会误报缺 compose 且包内二进制装不上), 就地检查并拷到 ~/.local/bin
  if [ "$HAS_SVCS" = 1 ]; then
    if is_local_ip "$RIP"; then
      if ! docker compose version >/dev/null 2>&1 && ! docker-compose version >/dev/null 2>&1; then
        log "[$NAME] 本机缺少 compose, 从包内安装二进制到 ~/.local/bin..."
        mkdir -p "$HOME/.local/bin" && cp "$COMPOSE_BIN" "$HOME/.local/bin/docker-compose" \
          && chmod +x "$HOME/.local/bin/docker-compose" \
          || warn "[$NAME] compose 二进制放置失败, 安装脚本可能因缺 compose 中止"
      fi
    elif ! "${SSHC[@]}" "$RUSER@$RIP" \
        "docker compose version >/dev/null 2>&1 || docker-compose version >/dev/null 2>&1" 2>/dev/null; then
      log "[$NAME] 节点缺少 compose, 从包内安装二进制..."
      if "${SCPC[@]}" "$COMPOSE_BIN" "$RUSER@$RIP:/tmp/mw-compose" \
          && "${SSHC[@]}" "$RUSER@$RIP" "mkdir -p ~/.local/bin && mv /tmp/mw-compose ~/.local/bin/docker-compose && chmod +x ~/.local/bin/docker-compose"; then
        "${SSHC[@]}" "$RUSER@$RIP" "export PATH=\$HOME/.local/bin:\$PATH; docker-compose version >/dev/null 2>&1" \
          || warn "[$NAME] compose 二进制已放置于 ~/.local/bin, 若 PATH 未包含请手动处理"
      else
        warn "[$NAME] compose 传输失败, 继续尝试安装"
      fi
    fi
  fi
  ND_SRC="$(pwd)/nodes/$NAME"
  ND_DST="$DEPLOY_DIR/nodes/$NAME"
  if is_local_ip "$RIP"; then
    # 本机节点: 包已解压在本机, 就地安装; 源==目标时原地用, 否则拷到部署目录子节点
    log "[$NAME] 本机节点($RIP), 就地安装 (免传输)"
    if [ ! "$ND_SRC" -ef "$ND_DST" ]; then
      mkdir -p "$ND_DST" && cp -a "$ND_SRC/." "$ND_DST/" || { warn "[$NAME] 节点目录准备失败"; record_status "$NAME" failed "本机节点目录准备失败"; FAILED+=("$NAME"); continue; }
    fi
    # Java 物料在包根 java/ (共享单份), 节点安装脚本按 ./java/ 取用
    if [ "$HAS_JAVA" = 1 ] && [ ! -d "$ND_DST/java" ]; then
      mkdir -p "$ND_DST" && cp -a java "$ND_DST/java" || { warn "[$NAME] Java 物料准备失败"; record_status "$NAME" failed "本机 Java 物料准备失败"; FAILED+=("$NAME"); continue; }
    fi
    if (cd "$ND_DST" && PATH="$HOME/.local/bin:$PATH" bash install-node.sh); then
      log "[$NAME] 完成"
      record_status "$NAME" ok "本机安装完成"
    else
      warn "[$NAME] 安装脚本执行失败, 请登录节点查看日志"
      record_status "$NAME" failed "本机安装脚本执行失败"
      FAILED+=("$NAME")
    fi
    continue
  fi
  log "[$NAME] 传输节点包 -> $ND_DST ..."
  if ! "${SSHC[@]}" "$RUSER@$RIP" "mkdir -p '$ND_DST'" \
     || ! tar czf - -C "nodes/$NAME" . | "${SSHC[@]}" "$RUSER@$RIP" "tar xzf - -C '$ND_DST'"; then
    warn "[$NAME] 传输失败"; record_status "$NAME" failed "节点包传输失败"; FAILED+=("$NAME"); continue
  fi
  if [ "$HAS_JAVA" = 1 ]; then
    log "[$NAME] 传输 Java 运行时物料 ..."
    if ! tar czf - -C java . | "${SSHC[@]}" "$RUSER@$RIP" "mkdir -p '$ND_DST/java' && tar xzf - -C '$ND_DST/java'"; then
      warn "[$NAME] Java 物料传输失败"; record_status "$NAME" failed "Java 物料传输失败"; FAILED+=("$NAME"); continue
    fi
  fi
  log "[$NAME] 执行节点安装..."
  if "${SSHC[@]}" "$RUSER@$RIP" "cd '$ND_DST' && PATH=\$HOME/.local/bin:\$PATH bash install-node.sh"; then
    log "[$NAME] 完成"
    record_status "$NAME" ok "远程安装完成"
  else
    warn "[$NAME] 安装脚本执行失败, 请登录节点查看日志"
    record_status "$NAME" failed "远程安装脚本执行失败"
    FAILED+=("$NAME")
  fi
done

echo ""
if [ ${#FAILED[@]} -gt 0 ]; then
  warn "以下节点未成功安装: ${FAILED[*]}"
  warn "修复后可重跑: ./distribute.sh ${FAILED[*]}  (或重跑 ./deploy.sh, 会自动重试分发)"
  exit 1
fi
log "全部节点安装完成"
