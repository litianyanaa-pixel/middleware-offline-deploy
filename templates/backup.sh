#!/usr/bin/env bash
#===============================================================================
#  数据库定时备份脚本 (由 packer.py 生成到离线包, 部署后位于部署目录)
#  支持: MySQL(mysqldump) / MySQL 外部库(经 mysql_client 容器远程 mysqldump)
#        / PostgreSQL(pg_dump) / MongoDB(mongodump)
#        全部使用容器内自带客户端, 宿主机无需安装任何数据库工具
#
#  用法:   ./backup.sh [mysql|mysql_ext|pg|mongo|all]   缺省 all(执行所有已启用的引擎)
#          crontab 里按引擎分别调度, 每种数据库可有独立的星期/时间/保留份数
#  行为:   按库分文件导出(排除系统库) -> 压缩 -> 各引擎保留最近 N 份
#  配置:   同目录 backup.conf (由打包器按本次所选数据库自动生成)
#===============================================================================
set -euo pipefail

CONF="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/backup.conf"
[ -f "$CONF" ] || { echo "[backup] 缺少 backup.conf"; exit 1; }
# shellcheck disable=SC1090
source "$CONF"

TARGET="${1:-all}"
case "$TARGET" in mysql|mysql_ext|pg|mongo|all) ;; *)
  echo "[backup] 用法: $0 [mysql|mysql_ext|pg|mongo|all]"; exit 2 ;;
esac

log() { echo "[$(date '+%F %T')] $*"; }

mkdir -p "$BACKUP_DIR"
exec 9>"$BACKUP_DIR/.lock"
# flock 用于防止备份并发(服务器端 util-linux 自带); 无 flock 的环境(如本机测试)直接跳过
if command -v flock >/dev/null 2>&1; then
  flock -n 9 || { log "已有备份任务在运行, 本次跳过"; exit 0; }
fi

TS="$(date +%Y%m%d_%H%M%S)"
FAIL=0
healthy() { [ "$(docker inspect -f '{{.State.Health.Status}}' "$1" 2>/dev/null || echo na)" = "healthy" ]; }
rotate()  { # $1=服务目录 $2=文件名通配 $3=保留份数 (文件名含时间戳, 同前缀内字典序=时间序; find 空结果安全)
  local old
  find "$1" -maxdepth 1 -type f -name "$2" | sort -r | tail -n +$(( $3 + 1 )) | while read -r old; do
    rm -f "$old"; log "轮转删除: $(basename "$old")"
  done
}

#================= MySQL (mysqldump 按库导出) =================
do_mysql() {
  [ "${MYSQL_ENABLED:-0}" = "1" ] || return 0
  # 引擎开启但未部署对应服务时数组为空: bash 4.2 set -u 下 () 数组展开会 unbound variable
  for SVC in ${MYSQL_SERVICES[@]+"${MYSQL_SERVICES[@]}"}; do
    [ -n "$SVC" ] || continue
    if ! healthy "$SVC"; then
      log "[$SVC] 容器状态异常, 跳过本次备份"
      FAIL=1; continue
    fi

    mkdir -p "$BACKUP_DIR/$SVC"

    # 枚举用户库(排除系统库), 按库分文件, 便于单库恢复
    DBS="$(docker exec -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" "$SVC" mysql -uroot -N \
      -e "SELECT schema_name FROM information_schema.schemata
          WHERE schema_name NOT IN ('information_schema','mysql','performance_schema','sys');" 2>/dev/null || true)"
    if [ -z "$DBS" ]; then
      log "[$SVC] 未枚举到任何用户库, 跳过"
      FAIL=1; continue
    fi

    for DB in $DBS; do
      OUT="$BACKUP_DIR/$SVC/${DB}_${TS}.sql.gz"
      if docker exec -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" "$SVC" \
          mysqldump -uroot --single-transaction --routines --triggers --events \
          --default-character-set=utf8mb4 --databases "$DB" 2>/dev/null | gzip > "$OUT" \
         && [ "$(stat -c%s "$OUT" 2>/dev/null || echo 0)" -gt 500 ]; then
        log "[$SVC] $DB -> $(basename "$OUT") ($(du -h "$OUT" | cut -f1))"
      else
        rm -f "$OUT"
        log "[$SVC] $DB 备份失败!"
        FAIL=1
      fi
    done

    # 轮转按"库名前缀"分组: 同容器多库时文件名以库名开头, 混在一起按字典序轮转
    # 会优先删掉字典序小的库的备份(audit_* 永远先于 nacos_* 被删), "保留 N 份"
    # 变成只保住字典序大的库; 按前缀轮转则每个库各自保留 N 份。
    # pre_restore_* 安全备份前缀不同, 天然不参与轮转。
    rotate "$BACKUP_DIR/$SVC" "${DB}_*.sql.gz" "${MYSQL_KEEP:-7}"
  done
}

#================= MySQL 外部库 (经 mysql_client 容器远程 mysqldump) =================
do_mysql_ext() {
  [ "${MYSQL_EXT_ENABLED:-0}" = "1" ] || return 0
  if [ -z "${MYSQL_EXT_HOST:-}" ]; then
    log "[mysql_ext] 未配置外部库地址, 跳过"
    FAIL=1; return 0
  fi
  if ! healthy mysql_client; then
    log "[mysql_ext] mysql_client 容器状态异常, 跳过本次备份"
    FAIL=1; return 0
  fi

  mkdir -p "$BACKUP_DIR/mysql_ext"

  # 枚举远端用户库(排除系统库), 按库分文件, 便于单库恢复
  DBS="$(docker exec -e MYSQL_PWD="$MYSQL_EXT_PASSWORD" mysql_client \
    mysql -h"$MYSQL_EXT_HOST" -P"$MYSQL_EXT_PORT" -u"$MYSQL_EXT_USER" -N \
    -e "SELECT schema_name FROM information_schema.schemata
        WHERE schema_name NOT IN ('information_schema','mysql','performance_schema','sys');" 2>/dev/null || true)"
  if [ -z "$DBS" ]; then
    log "[mysql_ext] 未枚举到任何用户库(连接失败或实例无业务库), 跳过"
    FAIL=1; return 0
  fi

  for DB in $DBS; do
    OUT="$BACKUP_DIR/mysql_ext/${DB}_${TS}.sql.gz"
    if docker exec -e MYSQL_PWD="$MYSQL_EXT_PASSWORD" mysql_client \
        mysqldump -h"$MYSQL_EXT_HOST" -P"$MYSQL_EXT_PORT" -u"$MYSQL_EXT_USER" \
        --single-transaction --routines --triggers --events \
        --default-character-set=utf8mb4 --databases "$DB" 2>/dev/null | gzip > "$OUT" \
       && [ "$(stat -c%s "$OUT" 2>/dev/null || echo 0)" -gt 500 ]; then
      log "[mysql_ext] $DB -> $(basename "$OUT") ($(du -h "$OUT" | cut -f1))"
    else
      rm -f "$OUT"
      log "[mysql_ext] $DB 备份失败!"
      FAIL=1
    fi
  done

  # 同 do_mysql: 按库名前缀轮转(每个库各自保留 N 份)
  rotate "$BACKUP_DIR/mysql_ext" "${DB}_*.sql.gz" "${MYSQL_EXT_KEEP:-7}"
}

#================= PostgreSQL (pg_dump 按库导出) =================
do_pg() {
  [ "${PG_ENABLED:-0}" = "1" ] || return 0
  for SVC in ${PG_SERVICES[@]+"${PG_SERVICES[@]}"}; do
    [ -n "$SVC" ] || continue
    if ! healthy "$SVC"; then
      log "[$SVC] 容器状态异常, 跳过本次备份"
      FAIL=1; continue
    fi

    mkdir -p "$BACKUP_DIR/$SVC"

    # 枚举用户库(排除模板库)
    DBS="$(docker exec -e PGPASSWORD="$POSTGRES_PASSWORD" "$SVC" \
      psql -U postgres -At -c "SELECT datname FROM pg_database WHERE NOT datistemplate;" 2>/dev/null || true)"
    if [ -z "$DBS" ]; then
      log "[$SVC] 未枚举到任何用户库, 跳过"
      FAIL=1; continue
    fi

    for DB in $DBS; do
      case "$DB" in *[!A-Za-z0-9_]*) continue ;; esac   # 跳过异常库名
      OUT="$BACKUP_DIR/$SVC/${DB}_${TS}.sql.gz"
      if docker exec -e PGPASSWORD="$POSTGRES_PASSWORD" "$SVC" \
          pg_dump -U postgres --no-owner --no-privileges -d "$DB" 2>/dev/null | gzip > "$OUT" \
         && [ "$(stat -c%s "$OUT" 2>/dev/null || echo 0)" -gt 200 ]; then
        log "[$SVC] $DB -> $(basename "$OUT") ($(du -h "$OUT" | cut -f1))"
      else
        rm -f "$OUT"
        log "[$SVC] $DB 备份失败!"
        FAIL=1
      fi
    done

    rotate "$BACKUP_DIR/$SVC" "${DB}_*.sql.gz" "${PG_KEEP:-7}"
  done
}

#================= MongoDB (mongodump 按库导出, archive+gzip) =================
do_mongo() {
  [ "${MONGO_ENABLED:-0}" = "1" ] || return 0
  for SVC in ${MONGO_SERVICES[@]+"${MONGO_SERVICES[@]}"}; do
    [ -n "$SVC" ] || continue
    if ! healthy "$SVC"; then
      log "[$SVC] 容器状态异常, 跳过本次备份"
      FAIL=1; continue
    fi

    mkdir -p "$BACKUP_DIR/$SVC"

    # 枚举用户库(排除系统库)
    DBS="$(docker exec "$SVC" mongosh --quiet \
      -u "$MONGO_USER" -p "$MONGO_PASSWORD" --authenticationDatabase admin \
      --eval 'db.adminCommand({listDatabases:1}).databases.map(d=>d.name).join("\n")' 2>/dev/null \
      | grep -vE '^(admin|config|local)$' | grep -v '^$' || true)"
    if [ -z "$DBS" ]; then
      log "[$SVC] 未枚举到任何用户库, 跳过"
      FAIL=1; continue
    fi

    for DB in $DBS; do
      case "$DB" in *[!A-Za-z0-9_-]*) continue ;; esac   # 跳过异常库名
      OUT="$BACKUP_DIR/$SVC/${DB}_${TS}.archive"
      if docker exec "$SVC" mongodump \
          -u "$MONGO_USER" -p "$MONGO_PASSWORD" --authenticationDatabase admin \
          --db "$DB" --archive --gzip > "$OUT" 2>/dev/null \
         && [ "$(stat -c%s "$OUT" 2>/dev/null || echo 0)" -gt 200 ]; then
        log "[$SVC] $DB -> $(basename "$OUT") ($(du -h "$OUT" | cut -f1))"
      else
        rm -f "$OUT"
        log "[$SVC] $DB 备份失败!"
        FAIL=1
      fi
    done

    rotate "$BACKUP_DIR/$SVC" "${DB}_*.archive" "${MONGO_KEEP:-7}"
  done
}

case "$TARGET" in
  mysql)     do_mysql ;;
  mysql_ext) do_mysql_ext ;;
  pg)        do_pg ;;
  mongo)     do_mongo ;;
  all)       do_mysql; do_mysql_ext; do_pg; do_mongo ;;
esac

if [ "$FAIL" -eq 0 ]; then log "备份完成[$TARGET]"; else log "备份完成[$TARGET](部分失败, 见上方日志)"; exit 1; fi
