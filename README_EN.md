# Middleware Offline Deploy (Local Bundle Studio)

[简体中文](README.md) | English | [Changelog](CHANGELOG.md)

Pick your middleware, ports, passwords, databases and backup policy in a local web UI, then build an **offline bundle containing only what you need**. On the server, extract it and run `./deploy.sh` — one command, zero interaction, installs Docker/Compose offline and deploys every middleware, then auto-generates a deployment report with day-to-day ops commands.

> Built for: air-gapped / isolated / no-public-network server delivery. The server needs no internet access, no network tools pre-installed, and never asks a single question — every decision is made at packing time.

**Live demo**: <https://litianyanaa-pixel.github.io/middleware-offline-deploy/packer.html>
(Static demo: the UI and configuration flow work fully; packing/preview/material checks need the local backend.)
Project home: <https://litianyanaa-pixel.github.io/middleware-offline-deploy/>

> After changing the frontend, sync the demo site with `python tools/update_pages.py`, then commit and push `docs/`.

```
Local (Windows / macOS / Linux)                Server (offline intranet)
┌────────────────────────────────┐  one tar.gz  ┌───────────────────────────┐
│ python packer.py  web packer    │ ───────────→ │ tar -xzf xxx.tar.gz       │
│ (compose/.env/manifest/nginx   │  + .sha256    │ cd xxx                    │
│  sites/backup policy/SQL)      │  USB/LAN      │ ./deploy.sh   ← just this │
└────────────────────────────────┘               └───────────────────────────┘
```

## Highlights

- **Zero-interaction deployment**: ports, passwords, database sources and backup policy are all decided at packing time; the server asks nothing
- **Java runtime**: Eclipse Temurin JDK 8/17/21, dual architecture (amd64/arm64), shipped as a base middleware — pick per-server deploy targets from the pool, multiple versions coexist with the default one written into `JAVA_HOME`, sha256-verified then extracted to `/data/java` (customizable); `python prepare_java.py --download` pre-fetches materials (packing auto-fetches anything missing). Verified in an isolated environment: single-version install, multi-version coexistence and idempotent re-runs all pass
- **Bilingual UI**: the packer switches 中/EN from the top bar (choice remembered in the browser); the material catalog, deploy summary and validation messages are bilingual end to end; the server-side deployment report follows the language chosen at packing time
- **Pack only what you need**: only the selected middleware and architectures are bundled — a typical project (nginx+mysql8+redis+xxljob) is ~0.7GB, not the whole warehouse
- **Pack history in a local database**: pack records, process logs and config templates persist in a single-file SQLite DB (`mw_packer.db`, stdlib only, moves with the directory) — even failed packs keep their config on record; the history drawer's **Detail** view replays the **masked config snapshot and the material list** of that pack (secrets always `******`, no plaintext in the DB); whole configs save as named templates and reload on any machine with one click, and 6 common-stack templates ship built-in on first start (passwords left empty for you to fill)
- **Idempotent & re-runnable**: re-running deploy.sh is safe — skips installed Docker, skips imported tables, allows its own port bindings, auto-backs up old configs
- **Runs anywhere**: disk/port pre-checks use only `df/du` and the kernel's `/proc/net/tcp(6)`; HTTP health probes fall back through `curl → wget → bash /dev/tcp` — works even on stripped-down offline systems without any network tools
- **Real health checks**: container health checks + host-side HTTP probes, every result (✓/✗) goes into the deployment summary and report
- **Deployment report**: `部署报告.txt` (deployment report) auto-generated in the deploy directory (environment / inventory / health / accounts / backup / ops commands), rewritten on every run
- **Reverse proxy wizard**: with NGINX selected, configure sites by domain, static frontend + API forwarding, real IP, WebSocket, upload limits; **HTTPS certs ship inside the bundle**, SSL ready at deploy time
- **Database automation**: Nacos/XXL-Job schema SQL imported automatically (local DBs import on first boot, external DBs are connection-tested first, existing tables are skipped)
- **Scheduled backup + one-command restore**: independent backup plan per database (MySQL/PostgreSQL/MongoDB, separate crontabs), in-container native tools (mysqldump / pg_dump -Fc / mongodump), per-database compressed files with automatic rotation; `restore.sh` restores a database in one command
- **Unified image tags**: whatever registry prefix/tag suffix the tars carry, images are normalized to short names, with architecture mismatch intercepted
- **Plugin-based extension**: adding middleware takes one plugin file + image tars; checkboxes, port forms, compose generation and deploy summaries all pick it up automatically
- **Cluster modes**: MySQL 8.0 standalone / **primary-replica replication** (one master + one replica, GTID auto-sync, configured at deploy time); Redis standalone / **Sentinel HA** (master + replica + 3 sentinels, automatic failover)
- **MySQL parameters customizable**: `conf/<svc>/my.cnf` is mounted automatically (with a strict sql_mode declaration) — tune parameters without entering the container
- **Observability, closed loop**: Node Exporter (host metrics) + Prometheus + Loki/Promtail (container logs) + Grafana datasources/dashboards **pre-provisioned** — open Grafana after deploy and the host monitoring dashboard is already there
- **Message queue**: Apache Kafka (single-node KRaft, no ZooKeeper) + Kafka UI console; one click switches to a **3-node cluster** (KRaft combined mode, SASL_PLAINTEXT multi-user auth, advertised addresses auto-rewritten to the server IPs at deploy time)

## UI Tour

**Basics + middleware selection**: project name, deploy directory, Docker data root, registry mirrors (one-click fill with tested-working mirrors); select middleware by card with automatic architecture and size detection.

![Middleware selection](docs/images/en/ui-basic.png)

**Port mapping**: host port on the left, container port after the arrow; every service supports extra custom mappings with global duplicate checking.

![Port mapping](docs/images/en/ui-port.png)

**Reverse proxy wizard** (appears when NGINX is selected): per-site static frontend + API forwarding, or full-site reverse proxy; WebSocket, upload limits, HTTPS certificate upload and real-IP restoration are all toggles.

![Reverse proxy wizard](docs/images/en/ui-proxy.png)

**NGINX extra configs** (appears when NGINX is selected): add multiple custom config files and paste nginx snippets directly (server / upstream / location etc., http context); each lands in `nginx/conf/<name>.conf` at pack time, mounted as `/etc/nginx/conf.d/<name>.conf` in the container and included at startup. Hand-edited files on the server are preserved on redeploy (kept as-is with a `.packer-new` copy alongside).

**Accounts & passwords**: every password supports random generation with strength hints; stored at permission 600 in `.env` after deployment.

![Accounts and passwords](docs/images/en/ui-secrets.png)

**Database sources + scheduled backup**: Nacos/XXL-Job can use "the MySQL deployed in this bundle" (auto import) or an external database (127.0.0.1 is auto-rewritten to host-gateway); backup policy ships in the bundle as crontab.

![Database sources and backup](docs/images/en/ui-db-backup.png)

**Warehouse status**: local `warehouse/` packages and images inventoried per architecture — what's missing at a glance.

![Warehouse status](docs/images/en/ui-warehouse.png)

**Preview before packing**: inspect the generated docker-compose.yml / .env / manifest.sh before building.

![Preview](docs/images/en/ui-preview.png)

## 1. Pack Locally

```bash
python packer.py            # opens http://127.0.0.1:8765 (stdlib only, no dependencies)
```

Page flow: project name/architecture → select middleware → adjust ports (incl. custom mappings) → reverse proxy wizard (when NGINX selected) → set passwords (random generation available) → choose DB for Nacos/XXL-Job → configure backup policy → preview → pack.

- Output: `dist/<project>-<arch>-<date>-<hhmm>-offline.tar.gz` with a matching `.sha256` file
- Config auto-saves in browser localStorage and restores on next visit; export/import JSON config from the top-right for team reuse; whole configs can also be **saved as named local templates** (stored in the packer's database, see below) and reloaded with one click
- Pack records / process logs / material snapshots persist in `mw_packer.db` (single-file SQLite, auto-created on first use, migrates with the directory): the history drawer filters by status/architecture/name, and **Detail** replays the masked config and material list of that pack; the newest 200 records are kept automatically. Schema design: [docs/数据库设计说明书.md](docs/数据库设计说明书.md) (Chinese)
- If Docker is installed locally, `docker compose config` validates the generated compose file automatically

CLI mode (CI / unattended):

```bash
python packer.py --config tests/pack_smoke_config.json   # pack directly from a JSON config
python packer.py --example                               # generate a sample config
python packer.py --port 8765 --no-browser                # custom port / no browser
```

### Bundle Contents

```
xxx-offline/
├── deploy.sh            # server-side deploy script (zero-interaction / idempotent)
├── manifest.sh          # every deployment decision (ports/passwords/DB/probe list), deploy.sh's source of truth
├── manifest.json        # same, in JSON (for archiving and diffing)
├── docker-compose.yml   # orchestration generated from your selection
├── .env                 # environment variables (incl. passwords, 600 inside the bundle)
├── images.txt           # image tar → unified short-name manifest
├── images/              # selected image tars (per architecture)
├── packages/<arch>/     # docker static binaries + compose plugin (per architecture)
├── conf/                # generated configs: nginx sites/certs, redis.conf, etc.
├── sql/                 # schema SQL to auto-import (nacos/xxl-job)
├── backup.sh / backup.conf / restore.sh   # backup & restore (when configured / local MySQL)
└── README.txt           # two-step instructions for the server operator
```

## 2. Deploy on the Server

```bash
tar -xzf <project>-offline.tar.gz
cd <project>-offline
./deploy.sh                 # run as root, zero interaction
```

> **⚠️ Where middleware lands**: by default **all middleware deploys on the server hosting the bundle** —
> the machine where you run `./deploy.sh`; nginx/redis/mysql all run locally on it.
> To spread across servers (MySQL replication / Redis sentinel / Kafka cluster), configure the
> **multi-host topology** on the middleware cards in the packer UI and pick nodes from the
> server pool — only then does the bundle include `distribute.sh`
> (deploy.sh chains it automatically; nodes without SSH keys prompt once for a password
> and are switched to passwordless, see "Multi-Host Deployment").

Script behavior (numbers match the terminal's 【n/9】 output, all idempotent, safe to re-run):

0. **Integrity check**: if the original archive and `.sha256` are found next to the extraction directory (copy both together), `sha256sum -c` runs automatically and aborts on mismatch; if not found it skips and prints the manual command
1. **Install Docker/Compose**: offline install with systemd enable (skipped if already installed; if a `daemon.json` exists it is left untouched — the recommended config is written to `daemon.json.packer` for manual merge)
2. **Write daemon.json**: data-root, log rotation (100m×3), mirrors, cgroupdriver=systemd
3. **Load images & normalize tags**: whatever registry prefix (`docker.m.daocloud.io/...` etc.) or `-amd64/-arm64` tag suffix the tars carry, images are normalized to short names (e.g. `mysql:8.0.46`); image architecture is validated against the server's — mismatch aborts
   (regression test: `bash tests/normalize_sim_test.sh`)
4. **Disk & port pre-checks**: uses only `df/du` and the kernel's `/proc/net/tcp(6)` — runs even on servers **without `ss/netstat` or any network tools** (ports occupied by this bundle's own containers are treated as free, supporting re-runs);
   if the partition holding the deploy directory or Docker data root can't fit the images it aborts; when tight, it suggests reserving "image size ×2 + 1GB"
5. **Generate deploy directory**: compose/.env/configs in place; on re-deploy old configs are backed up to `backup/<timestamp>/` in the bundle directory;
   if local MySQL already has data, changing the root password is blocked (it wouldn't take effect anyway)
6. **Database init**: existing tables are skipped; external DBs are imported before startup (connection failures raise a clear error)
7. **Start**: `docker compose up -d` and print an access summary
8. **Scheduled DB backup** (only if configured at packing time): written to crontab automatically; mysqldump runs inside the mysql container, per-database gzipped files (system DBs excluded) with automatic rotation beyond the retention count; manual run: `./backup.sh` in the deploy directory
9. **Health probes**: containers with health checks (mysql/redis/minio/postgres) are waited on until healthy;
   nginx/nacos/xxl-job/minio are additionally probed over HTTP from the host (retry up to 60s) with three-level fallback
   `curl → wget → bash built-in /dev/tcp` (works even if all are missing; https only verifies port connectivity);
   every result (✓/✗ + troubleshooting hints) goes into the summary; failures don't change the deployment completion status
10. **Restore script**: when local MySQL is deployed, `restore.sh` is installed into the deploy directory
11. **Report + ops commands**: `部署报告.txt` (deployment report) auto-generated in the deploy directory (environment / service inventory / health / accounts & security / backup policy / daily ops commands), rewritten on every run; common commands like log viewing are also printed to the terminal

### Sample Terminal Output

```
[INFO]  【4/9】Disk & port pre-checks
[INFO]  Disk check: /data partition 51200MB free (images 946MB, reserve ≥ 2916MB recommended)
[INFO]  Port 80 available
[INFO]  Port 13307 available
...
[INFO]  【9/9】Health probes
  mysql8       container health check ...
  nacos        HTTP probe http://127.0.0.1:8848/nacos/
...
[INFO]  Deployment complete! Deploy directory: /data/middleware

  NGINX        http://10.0.0.5:80   (config dir /data/middleware/nginx)
  MySQL 8.0    10.0.0.5:13307  mysql -h<ip> -P13307 -uroot
  Redis        10.0.0.5:16379
  Nacos console http://10.0.0.5:8848/nacos  (credentials in .env)

  Common commands (run in the deploy directory; view logs with docker compose)
  cd /data/middleware
  docker compose ps                      # all container states
  docker compose logs -f                 # follow all logs
  docker compose logs -f mysql8          # mysql8 logs
  ...
[INFO]  Report generated: /data/middleware/部署报告.txt (rewritten on every deploy.sh run)
```

### Daily Ops Commands

Logs are viewed uniformly via `docker compose` (also printed at the end of deployment):

```bash
cd /data/middleware            # deploy directory
docker compose ps              # all container states
docker compose logs -f         # follow all logs
docker compose logs -f nacos   # follow one service (service name = container name in manifest)
docker compose restart         # restart everything (single: docker compose restart <service>)
docker compose down            # stop (data directories are kept, nothing deleted)
```

## 3. Backup & Restore

The backup policy is configured at packing time (day of week / hour / retention count / directory) and installed into crontab at deploy time; manual execution also works:

```bash
cd /data/middleware
./backup.sh                 # manual full backup (per-database gzip, system DBs excluded)
./backup.sh mysql_ext       # back up only the external MySQL DB (select the MySQL Client card + enable external-DB backup)
./restore.sh list           # list all backups (size/time)
./restore.sh mysql8 app_db  # restore the latest backup of that database
./restore.sh mysql8 app_db app_20260901_030000.sql.gz   # restore a specific file
./restore.sh mysql_ext app_db   # restore an external-DB backup (run through the mysql_client container against the original instance)
```

- Before restoring, the target database's current content gets a safety backup (`pre_restore_*.sql.gz`)
- Skip the interactive confirmation with `--yes`; backup.sh and restore.sh share a file lock so they never collide
- Engine matrix: local MySQL / external MySQL (appears when the MySQL Client card is selected; connection info stored in backup.conf) / PostgreSQL / MongoDB — each engine has its own toggle / weekday / hour / retention settings

## 4. Maintenance (Upgrade / Add Middleware)

### Upgrading built-in middleware
1. Put the new image in `warehouse/images/<middleware>/<version>/<arch>.tar`
2. Update the entry in `versions.json` (version, paths, default ports)
3. Pack again

### Middleware multi-version selection (generic mechanism)

A service entry in `versions.json` can optionally declare a `versions` dict — the version label on
the pack-page card becomes a **dropdown**, and the selection drives images and materials. Currently
multi-version: NGINX (1.31.5/1.31.8/1.31.10), Redis (8.8.2/8.10.3), XXL-Job (3.3.0/3.4.0/3.5.0),
Nacos (v3.2.4/v3.3.0), RabbitMQ (4.3.5/4.4.0-management):

```json
"nginx": {
  "tag": "1.31.5",
  "images": { "amd64": "warehouse/images/nginx/1.31.5/amd64.tar", "...": "..." },
  "versions": {
    "1.31.5": { "images": { "amd64": "warehouse/images/nginx/1.31.5/amd64.tar", "...": "..." } },
    "1.31.8": { "images": { "amd64": "warehouse/images/nginx/1.31.8/amd64.tar", "...": "..." } },
    "1.31.10": { "images": { "amd64": "warehouse/images/nginx/1.31.10/amd64.tar", "...": "..." } }
  }
}
```

- `tag`/`images` stay the default version; services without `versions` behave as before
- The selected version's image tars must be in the warehouse (missing materials are listed at pack
  time; with local Docker they are auto-pulled and saved; without Docker use `tools/fetch_images.py`
  to pull remotely from any Docker-enabled server)
- The choice is written to `service_versions` and folded into the bundle contract fingerprint:
  switching versions and redeploying triggers change detection
- compose / multi-host nodes / images.txt / material checks / Nacos schema SQL (extracted and cached
  from the selected version's image tar) all follow the selection

#### XXL-Job cross-version upgrade (3.3.0 → 3.4.0 → 3.5.0)
When 3.4.0/3.5.0 is selected, the bundle carries upgrade scripts (`sql/xxl-job-upgrade-*.sql`); deploy.sh
runs them idempotently when the target DB **already has tables** (`mysql -f`, "already exists" errors are
harmless); freshly imported schemas run them once too, to add the extra indexes. Since 3.5.0 the executor
registration token is persisted (`xxl_job_group.access_token`) — the packer rewrites the SQL seed value
and the upgrade-script placeholder to the registered XXL-Job access token, so executor registration is
not rejected.

### Adding middleware (plugin interface)
1. Save the image per architecture to `warehouse/images/<middleware>/<version>/<arch>.tar`
2. Copy `plugins/_template.py` to `plugins/<name>.py` and fill in `SERVICE_KEY / META / compose_block` per the comments
3. Restart `python packer.py` — the checkbox, port form, password form, compose generation, image packing and deploy summary all pick it up automatically
   (interface contract: `plugins/README.md`)

Shipped plugins (all dual-arch; images at `warehouse/images/<middleware>/<version>/<arch>.tar`;
after restarting the packer the warehouse table turns green and they become selectable):

| Plugin | Version | Default ports | Notes |
|---|---|---|---|
| PostgreSQL | 15.19 | 15432 | compose includes a `pg_isready` health check |
| MySQL Client | 8.0.46 | - | mysql/mysqldump CLI client only, no database server; reuses the MySQL 8.0 image tar, reaches 5.7/8.0 servers (see "Install only the MySQL client") |
| RabbitMQ | 4.3.5-management | 5672 / 15672 | AMQP + management console, credentials in `.env` |
| MongoDB | 8.0.30 | 27017 | stable 8.0.x; root account only takes effect on first data-dir initialization |
| Prometheus | v3.14.0 | 9090 | default scrape config baked into the image, 15-day retention |
| Grafana | 13.2.1 | 3000 | admin credentials in `.env`; datasource `http://prometheus:9090` |
| Elasticsearch | 9.3.0 | 9200 | single node; `vm.max_map_count=262144` set automatically at deploy; security (auth) off by default (intranet) |
| Kibana | 9.3.0 | 5601 | **must match the Elasticsearch version**; auto-connects to the `elasticsearch` service on the same network |
| Node Exporter | v1.12.1 | 9100 | host metrics (CPU/memory/disk/network) |
| Loki | 3.7.7 | 3100 | log aggregation (single-node file storage), works with Promtail |
| Promtail | 3.6.11 | - | scrapes `/var/lib/docker/containers` and pushes to Loki |
| Kafka | 4.3.1 | 9092 / 9094 | KRaft single node; `kafka:9092` in-container, `localhost:9094` from the host; one click switches to a 3-node cluster (bitnami/kafka 3.7.0, SASL) |
| Kafka UI | v0.7.2 | 18090 | Kafka visual console, auto-connects to `kafka:9092` |

### Install only the MySQL client (connect to a remote database)

When you only need the `mysql` / `mysqldump` CLIs to reach a (remote) database — without running a
full database instance on the server — select the **MySQL Client** card in the database category
(no need to select MySQL 8.0 / 5.7):

- No port mapping, no data directory, no MySQL root password required; deploys one host-network
  always-on light container (`sleep infinity`, minimal idle memory), reusing the same offline tar
  as the MySQL 8.0 server image (an 8.0 client reaches 5.7 / 8.0 servers)
- `deploy.sh` installs `mysql` / `mysqldump` wrapper commands into `/usr/local/bin` (never overwriting
  existing same-name system commands; `uninstall.sh` only removes the wrappers this tool installed),
  so after deployment you can run directly:

  ```bash
  mysql -h<db-ip> -P3306 -uroot -p
  mysqldump -h<db-ip> ... > dump.sql    # piping import/export works the same
  # without the wrappers: docker exec -it mysql_client mysql ...
  ```

- Combined with **external databases** for Nacos/XXL-Job, the deploy script reuses this client image
  for schema import (`MYSQL_CLIENT_IMG` is ready-made)
- With the client selected, an **external MySQL** engine appears in the backup area: fill in the
  external instance address/port/credentials and it backs up all business databases on schedule
  (per-database files, independent retention, executed remotely through the mysql_client container,
  password stored at permission 600 in backup.conf); restore with `./restore.sh mysql_ext <db>`

### Cluster Modes (MySQL primary-replica / Redis Sentinel)

With MySQL 8.0 (or 5.7) or Redis selected, a **deployment mode** chooser appears below the middleware cards:

- **MySQL primary-replica**: the primary keeps the service name `mysql8` (Nacos/XXL-Job connect to it as usual); the replica `mysql8-replica` is read-only (port 13308) with GTID auto-sync. The deploy script automatically: creates the repl account → `CHANGE REPLICATION SOURCE` on the replica (idempotent, skipped on re-run) → verifies IO/SQL thread status. MySQL 5.7 replication is supported the same way (replica port 13309).
- **Redis Sentinel**: master `redis` + replica `redis-replica` (port 16380, `replicaof` pointing at the master) + 3 sentinel instances (`deploy.replicas: 3`, quorum 2). Applications should use the **sentinel protocol** (address `redis-sentinel:26379`, master name `mymaster`) for automatic failover.
- Note: automatic full sync only happens when replica and primary are **first deployed in the same batch**; attaching a replica to an existing populated primary requires manual data migration.

### Multi-Host Deployment (cross-server primary-replica / cluster)

The modes above can also span **multiple servers** (the packer enforces distinct nodes):

- **MySQL 8.0 / 5.7 primary-replica**: 1 primary + 1-2 replicas across machines, GTID auto-sync
  (5.7 replicas automatically use the legacy `CHANGE MASTER TO` syntax); replicas get
  `super_read_only` so even root cannot write
- **Redis Sentinel**: 1 master + 2 replicas on 3 distinct servers (`sentinel monitor` points at
  the master IP, `announce-ip` written automatically)
- **Kafka cluster**: 3 or 5 brokers, same host port group on every node (inter-broker/controller/
  SASL), no conflicts between machines

After choosing a mode, assign primary/replica placement in the **multi-host** allocation UI.
The bundle then also contains `nodes/<node>/` (self-contained per-node packages) and a
`distribute.sh` in the bundle root. Deployment flow:

```bash
# 1) Main host: extract — one command deploys everything
tar -xzf <bundle>.tar.gz && cd <bundle>
./deploy.sh                 # run as root; auto-installs nodes/ first (databases before
                            # services), imports schemas into the master, then starts
                            # local services
# 2) (optional) re-install a single node (idempotent, replication rebuilt)
./distribute.sh <node>
```

deploy.sh automatically chains distribute.sh (set `MW_SKIP_NODES=1` to keep the manual
two-step flow). Node authentication order: **passwordless SSH -> `MW_SSH_PASSWORD` env
(unattended) -> one interactive password prompt**. On the first run, nodes without SSH keys
prompt once for a password (not echoed, never persisted); the script pushes the deploy
machine's public key to each node and switches to passwordless SSH, so re-runs need no
input. sshpass is bundled (`packages/<arch>/sshpass-linux-*`) and auto-installed — offline
servers need no yum. Note: the interactive password is a single shared password; with
per-node distinct passwords, run `ssh-copy-id` manually for the differing nodes. Server-pool
passwords live only in the local packer and are **never written into the bundle**.

Key behaviours (all idempotent):

- **Database before services**: deploy.sh order is node distribution (master before
  replicas) -> schema import into the master -> compose up local services -> health checks;
  partial node failures do not block the main host — the deploy summary and
  部署报告.txt list per-node results with a re-install command
- Node packages are extracted to `$DEPLOY_DIR/nodes/<node>/` on each target, never mixing with
  the main deploy dir; when a master node IS the main host, it is installed **in place** (no
  ssh/tar round-trip)
- `install-node.sh` is self-contained: config bridging -> image load (with mirror-prefix
  retagging) -> compose up -> health wait -> init SQL (repl account on masters; replicas run
  `STOP+RESET` before re-configuring replication, safe to re-run) -> `super_read_only`
  write protection on replicas
- **Docker auto-bootstrap on nodes**: nodes without Docker get the bundle's
  `packages/<arch>/docker-*.tgz` pushed by distribute.sh, then `install-node.sh` installs
  Docker offline (same systemd units and daemon.json as the main host; data-root from the
  pack config; existing daemon.json is left untouched). No manual step. A node is only
  skipped if the bundle lacks the Docker tgz or the node has no systemd — flagged in the summary
- Verify replication: `docker exec mysql8 mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -e "SHOW REPLICA STATUS\G"`
  (`SHOW SLAVE STATUS\G` on 5.7; look for IO/SQL threads = Yes and Seconds_Behind = 0)
- Uninstall: run `./uninstall.sh --purge-data --yes` in the main dir and in each `nodes/<node>/`
- Replica ports appear under "Ports" once a mode is chosen (defaults 13308/13309, changeable)

Example (PostgreSQL):

```
warehouse/images/postgres/15.19/amd64.tar   ← postgres-15.19-amd64.tar goes here
warehouse/images/postgres/15.19/arm64.tar   ← postgres-15.19-arm64.tar goes here
```

Current plugin boundary: plugin middleware is not yet covered by scheduled backup/restore (backup.sh/restore.sh are MySQL-only);
extend along the `pg_dumpall` / `mongodump` / `rabbitmqctl export_definitions` approach if needed.

## 5. Registry Mirror Test Results (2026-09-09)

| Mirror | Result |
|---|---|
| `https://docker.1ms.run` | ✅ works (/v2/ 401 is a normal auth response) |
| `https://docker.m.daocloud.io` | ✅ works |
| `https://docker.1panel.live` | ✅ works (anonymous manifest 200) |
| `https://docker.xuanyuan.me` | ✅ works (anonymous manifest 200) |
| `https://hub.rat.dev` | ✅ works |
| `https://docker.aityp.com` | ✅ works |
| `sqy0etea.mirror.aliyuncs.com` | ❌ Alibaba Cloud has officially restricted personal mirrors (403 + notice) |
| `mirror.ccs.tencentyun.com` | ⚠️ only reachable from Tencent Cloud intranet |
| `docker.mirrors.ustc.edu.cn` / `registry.docker-cn.com` / `hub-mirror.c.163.com` / `mirror.baidubce.com` | ❌ shut down / no response |
| `docker.chenby.cn` / `docker.hpcloud.cloud` / `dockerhub.icu` / `docker.ckyl.cn` / `dockerproxy.net` / `dhub.kubesre.xyz` / `hub.docker-mirror.cn` | ❌ no response on probe (000) |
| `docker.1panel.top` | ⚠️ aggressive 429 rate limiting, not recommended as default |
| `docker.nju.edu.cn` | ❌ 403 (likely education network only) |

The page pre-fills the six tested-working mirrors by default. Note: mirrors are only a fallback for `docker pull`;
**the offline image bundles themselves don't depend on mirrors at all** — reachability depends on the packing machine's network at that moment.

## 6. FAQ / Known Issues

**Q: The server is a stripped-down system without ss/netstat/curl — will deployment work?**
Yes. Port pre-checks read the kernel's `/proc/net/tcp(6)` directly (present on every Linux), disk checks use only `df/du`;
without curl/wget, health probes fall back to raw HTTP over bash's built-in `/dev/tcp` (https only verifies port connectivity).
Nothing is ever installed over the network.

**Q: Is re-running deploy.sh safe?**
Yes. Installed Docker is skipped; loaded images are skipped; imported tables are skipped; ports occupied by this bundle's own containers count as free;
old compose/.env/configs are auto-backed up to `backup/<timestamp>/`. The only hard block: changing the MySQL root password when the local database already has data.

**Q: Why did my manual server-side config get overwritten / cause an error on the next deploy?**
Generated configs carry a "generated by the packer" marker and are overwritten on re-deploy; manual edits without the marker are never overwritten
(the `nginx/ssl/wizard/` subdirectory is an exception — it's replaced wholesale; put manual certs in the `ssl/` root instead).
Port/password changes should go through "edit locally → repack → redeploy", not direct server-side file edits.

**Other known issues**
- MySQL 5.7 has no official arm64 image; the packer disables that option on arm
- XXL-Job console initial account `admin`; the initial password is the "XXL-Job admin password" registered at packing time (the deploy SQL initializes it accordingly) — change it after login
- Redis memory limit is unlimited by default (uncomment `maxmemory` in redis.conf if needed)
- Every middleware supports extra custom port mappings, globally deduplicated before packing
- Password charset restrictions: no space `` $ ` " ' \ ; | `` (`$` breaks compose interpolation); `#` is legal and auto-quoted in .env
- When Nacos/XXL-Job connect to an external DB at `127.0.0.1/localhost`, compose rewrites it to `host.docker.internal`
  (host-gateway); make sure the external DB listens on 0.0.0.0
- On SELinux-enforcing servers the script sets container file labels automatically; if mounts still fail:
  `chcon -R system_u:object_r:container_file_t:s0 <deploy dir>`
- Server compatibility: bash 4.2+, systemd, x86_64/aarch64; kernel must support overlay2
- Whether or not Docker is pre-installed, the script ensures docker/containerd systemd services start on boot

## 7. Security

- **Packer Web API triple gate**: write operations require the page-injected `X-Packer-Token` header (blocks cross-site drive-by), Host header loopback validation (blocks DNS rebinding), and `Content-Type: application/json` enforcement (defense in depth); user-controlled values in deploy scripts are injected via `printf %q` with allowlist validation, closing quote-escape injection
- `.env` and `manifest.sh` contain all plaintext passwords, permission 600 inside the bundle — control their distribution and retention
- `manifest.json` archives deployment decisions (incl. passwords); archive it with your release process, never in a public repo
- This repo contains **no real deployment passwords**: defaults in `versions.json` are form pre-fills only (use the "random" button when packing);
  the XXL-Job console initial password is written into the init SQL from your registered value at packing time — no public fixed password
- This repo contains **no materials or artifacts**: `warehouse/` (raw images/packages) and `dist/` (build outputs) are excluded via `.gitignore`; keep and transfer them via your internal process

## 8. Directory Structure

```
├── packer.py                  # packer entry (web + CLI, stdlib only): thin compatibility shell, implementation in packerlib/
├── packerlib/                 # ★ packer implementation package (modular by concern, see each module's docstring)
│   ├── validate.py            #   config validation (single-host / multi-host / K8s / material completeness)
│   ├── compose.py             #   docker-compose.yml / .env / backup config generation
│   ├── cluster.py             #   K8s cluster inventory/config generation & offline material collection
│   ├── multinode.py           #   per-node artifacts for multi-host deploy (compose snippets / install & dist scripts)
│   ├── builder.py             #   main packing flow (validate → generate → collect materials → tar.gz, incl. refill scripts)
│   ├── manifest.py            #   manifest.sh / deploy summary / images.txt
│   ├── catalog.py             #   merged catalog from versions.json + plugins/
│   ├── paths.py / util.py / progress.py    #   path conventions / shared utils / progress callback
│   ├── nacos_sql.py / nginx_conf.py        #   Nacos SQL derivation / nginx config generation
│   ├── store.py               #   local SQLite storage (pack records / process logs / material snapshots / config templates)
│   └── web.py / cli.py        #   local web UI / CLI entry
├── packer.html                # web UI (single-file deliverable, built from webui/)
├── webui/                     # ★ UI sources: template.html (structure) / style.css / app.js
├── build_webui.py             # UI build: run after editing webui/, syncs packer.html and the docs/ copy
├── prepare_cluster.py         # K8s offline image manifest / collection (loaded by the packer on demand)
├── packer_logos.js            # middleware brand logos (inline data URIs)
├── versions.json              # ★ material catalog: versions / image paths / ports / secret fields all defined here
├── plugins/                   # ★ pluggable middleware plugins (_template.py is the template)
│   └── README.md              #   plugin interface contract
├── server/
│   ├── deploy.sh              # server-side deploy script (bundled into every offline bundle, zero-interaction / idempotent)
│   └── deploy-cluster.sh      # K8s cluster deploy script (bundled into cluster bundles)
├── templates/                 # nginx.conf / default.conf / redis.conf / index.html
├── sql/xxl-job.sql            # XXL-Job schema script
├── tests/                     # regression tests (pytest unit / smoke packing / cluster scenario matrix)
│   └── normalize_sim_test.sh
├── tools/update_pages.py      # sync the GitHub Pages demo site (docs/)
├── docs/                      # Pages site source (landing page + packer frontend copy + screenshots)
├── docs/images/               # README screenshots
├── warehouse/                 # ★ raw material warehouse (not in git, huge)
│   ├── packages/x86_64/       #   docker-29.8.0.tgz, docker-compose-linux-x86_64
│   ├── packages/aarch64/      #   docker-29.8.0.tgz, docker-compose-linux-aarch64
│   ├── images/<middleware>/<version>/ #   amd64.tar / arm64.tar
│   └── cluster/               #   K8s materials (kk / binaries / offline image tars / charts / Xinchuang OS packages)
├── dist/                      # bundle output directory (not in git)
└── legacy/deploy.sh           # archived legacy interactive script (superseded)
```

> Dev tips: packing logic → locate the module in `packerlib/`; UI → edit the `webui/` sources then run
> `python build_webui.py` (tests fail on "sources changed without a rebuild"); `packer.py` and
> `packer.html` are the two deliverable forms — do not edit `packer.html` directly.

## 9. Kubernetes Cluster Deployment (Xinchuang-ready)

Beyond middleware, the packer also delivers a **Kubernetes cluster** (based on KubeKey):
tick the "Kubernetes cluster" card (optionally stack any middleware into the same bundle) →
fill cluster parameters and assign roles to the server-pool nodes → pack with one click.
On the server it is still `./deploy.sh`: the cluster is provisioned first, then middleware
(a cluster-only bundle finishes after the cluster). **amd64 (x86_64) only for now;
arm64 (Kunpeng/Phytium) will open later** (the UI hints when selected).

![Kubernetes cluster card](docs/images/en/ui-cluster-card.png)

Cluster settings (version / CNI / CIDR / kube-proxy mode in a two-column form), deploy
mode (**fully offline**: binaries + images all local — images are collected under their
native tags and imported into node containerd before deploy, no internet access at all /
**online**: nodes pull from the network), per-distro OS package selection (Kylin / UOS /
openEuler / Anolis / Alibaba Cloud Linux etc., 9 distros) and node role assignment all
live in the same "deployment topology" area as the MySQL/Redis/Kafka multi-host forms;
renaming a server in the pool updates the role-assignment labels live. Role assignment,
basic settings and advanced settings are all collapsible sections with live status badges:

![Cluster settings & role assignment](docs/images/en/ui-cluster-form.png)

**Control-plane HA**: with multiple control-plane nodes, choose kube-vip (provide a free
VIP in the same subnet; kk picks the NIC and drifts it) or haproxy (static pod per node,
endpoint as a domain or 127.0.0.2). The "advanced settings" section — ordered by actual
KubeKey deploy sequence (runtime/data dirs → kubeadm backup dir → etcd → kubelet → CNI →
DNS → certs → mirrors → NTP → storage → private registry) — provides the **runtime
choice** (containerd by default / docker works offline: docker static binaries and cri-dockerd travel in the kk cache), **data directories**
(etcd/kubelet/containerd/docker can land on a data disk; the etcd dir is correctly written
to `etcd.env.data_dir`), **etcd tuning** (9 whitelisted params — heartbeat/election/
compaction/quota etc. — pre-filled as commented default templates; uncomment a line to
apply), **CNI extensions** (per-node Pod subnet mask, Multi-CNI multus, and helm values
pass-through for all four CNIs: calico/cilium/flannel/kubeovn via `cni.<type>.values`,
each keeping its own override when switching), **DNS overrides** (CoreDNS/NodeLocalDNS
image tags and toggles) and **certs & backup** (renew-at-install toggle, renewal crontab,
timestamped kubeadm-config backup directory).

Generate Preview gains "Cluster inventory" and "Cluster config" tabs showing the exact
inventory.yaml / config.yaml that go into the bundle:

![K8s preview tabs](docs/images/en/ui-cluster-preview.png)

Missing materials are **auto-completed at pack time**: binaries are downloaded from
China-reachable mirrors (with per-component progress); offline image tars are collected
automatically via Docker Desktop under their native tags (`docker pull` from domestic
mirrors → `docker save` — measured 639MB / 10 images in one go for v1.28+flannel);
CNI charts are downloaded from GitHub mirror sources; only materials that cannot be
auto-fetched prompt for a path:

![Artifacts history](docs/images/en/ui-cluster-packdone.png)

Validated end-to-end with containerized nodes (systemd + SSH):
340 kk tasks with 0 failures, all nodes joined, idempotent re-run passed — see
[docs/k8s-容器验证记录.md](docs/k8s-容器验证记录.md) (Chinese).

Material preparation (patched kk, offline artifact, OS packages) and the Xinchuang
compatibility matrix: [docs/k8s-信创离线部署.md](docs/k8s-信创离线部署.md) ·
[docs/k8s-README.md](docs/k8s-README.md) (Chinese).

**The patched KubeKey source ships with this repository** — `third_party/kubekey/`
(upstream Apache-2.0, snapshot v4.0.7-xc1; only 4 YAML role files changed for
Xinchuang distro support, no Go code changes; modification notice in its
`MODIFICATIONS.md`, compliance notes in [docs/THIRD-PARTY.md](docs/THIRD-PARTY.md)).
After cloning: `python prepare_cluster.py --kk-build` generates `build-kk.bat` for a
one-click cross-compile (amd64/arm64, local Go 1.25+; override the source dir with
`KK_SRC`); or grab a prebuilt kk binary from
[Releases](https://github.com/litianyanaa-pixel/middleware-offline-deploy/releases)
and drop it into `warehouse/cluster/kk/v4.0.7-xc1/<arch>/kk`.

**One-shot Linux packer-machine bootstrap**: `sudo bash tools/setup-packer-env.sh`
installs Python3 / Docker Engine / Go 1.25+ as needed (idempotent; `--cn` for China
mirrors, `--only python|docker|go`, `--check` to audit only). Windows packer machines
just install Python, Docker Desktop and Go from official installers.

## 10. Documentation Index

| Doc | Content |
|---|---|
| [docs/k8s-信创离线部署.md](docs/k8s-信创离线部署.md) | K8s offline/online modes & CN mirror chain (Chinese) |
| [docs/k8s-容器验证记录.md](docs/k8s-容器验证记录.md) | K8s containerized end-to-end verification (Chinese) |
| [docs/问题修复全记录.md](docs/问题修复全记录.md) | **Single ledger of all project issues** (68 entries: user-reported + self-found + environment, Chinese) |
| [docs/参考文献.md](docs/参考文献.md) | Index of all references: papers/docs/open-source communities (Chinese) |
| [docs/真机重建-进行时.md](docs/真机重建-进行时.md) | Real-machine verification timeline (Chinese) |
| [docs/e2e-docker-全流程测试报告.md](docs/e2e-docker-全流程测试报告.md) | Containerized multi-host E2E report (Chinese) |
| [docs/kk-功能对照.md](docs/kk-功能对照.md) | Capability comparison with Ansible (Chinese) |
| [docs/数据库设计说明书.md](docs/数据库设计说明书.md) | Packer-side SQLite database design spec (relations / per-table structure / privacy boundary & failure semantics, Chinese) |
| [CHANGELOG.md](CHANGELOG.md) | Release notes |
| [Releases](https://github.com/litianyanaa-pixel/middleware-offline-deploy/releases) | Releases & notes; provides **pre-built kk binaries** (amd64/arm64) |
