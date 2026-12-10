# 中间件离线部署包 (Local Bundle Studio)

简体中文 | [English](README_EN.md) | [更新说明](CHANGELOG.md)

在本地 Web 界面上选好中间件、端口、密码、数据库、备份策略，一键打出**只含本次所需物料**的离线包；
服务器上解压后执行 `./deploy.sh` 一条命令，全程零交互完成 Docker/Compose 离线安装和全部中间件部署，
部署完自动生成《部署报告》并贴出日常运维命令。

> 适用场景：内网/隔离机房/无公网的服务器交付。服务器不需要能上网，不需要预装任何网络工具，
> 部署时也不会问任何问题——所有决策在打包时已完成。

**在线演示**：<https://litianyanaa-pixel.github.io/middleware-offline-deploy/packer.html>
（静态演示版：界面与配置流程可完整体验；打包/预览/物料检查需要本地后端）
项目主页：<https://litianyanaa-pixel.github.io/middleware-offline-deploy/>

> 改了前端后同步演示站：`python tools/sync_pages.py`（刷新服务目录 → 重建两份产物 → 跑同步门禁），
> 再提交推送 docs/ 即可。

```
本地(Windows / macOS / Linux)                  服务器(离线内网)
┌────────────────────────────────┐  一个 tar.gz  ┌───────────────────────────┐
│ python packer.py  Web 打包器    │ ───────────→ │ tar -xzf xxx.tar.gz       │
│ (生成 compose/.env/manifest/   │  + .sha256    │ cd xxx                    │
│  nginx 站点/备份策略/SQL)       │  U盘/内网传输  │ ./deploy.sh   ← 只此一条   │
└────────────────────────────────┘              └───────────────────────────┘
```

## 功能亮点

- **零交互部署**：端口、密码、数据库来源、备份策略全部在打包时决定，服务器上不问任何问题
- **Java 运行时**：Temurin JDK 8/17/21 双架构(amd64/arm64)作为基础中间件随包分发——服务器池按台勾选部署目标，
  多版本共存 + 默认版本写 `JAVA_HOME`，sha256 校验后解压 `/data/java`（目录可自定义）；`python prepare_java.py --download` 可预下载(打包时缺料也会自动补齐)
- **按需打包**：只打包勾选的中间件和对应架构，典型项目（nginx+mysql8+redis+xxljob）约 0.7GB，不搬全量仓库
- **打包进度可视化**：仓库已有的物料自动跳过下载并逐项打 ✓（「已缓存 N/M」统计），缺失物料逐个显示
  独立下载子进度条（字节 / 个数 / 不确定进度三种形态）；缺失的中间件镜像打包时自动 docker pull+save
  补齐到仓库，不再直接报错拦截
- **打包记录落库**：打包历史、过程日志、配置模板进本地 SQLite（`mw_packer.db`，纯标准库零依赖，
  单文件随目录迁移）——失败的打包也留得住配置现场；历史抽屉点「详情」回看当时的**脱敏配置快照与
  物料清单**（密码一律打码，明文不落库）；整套配置可按名存为模板，换机一键载入，
  首启内置 6 个常用组合模板（密码留空待填）
- **幂等可重跑**：deploy.sh 重复执行安全——已装 Docker 跳过、已有表跳过导库、自己的端口占用放行、旧配置自动备份
- **增量升级**：重跑 deploy.sh 自动对比新旧编排，明确列出"将重建/新增/移除/保持"的服务清单，
  未变更的服务不重建，被移除的服务自动清理孤儿容器
- **中英双语**：打包器顶栏一键切换 中/EN（选择记忆在浏览器）；物料目录、部署摘要、
  校验提示全链路双语；服务器端《部署报告》按打包时选择的语言输出（中文/English）
- **不挑服务器**：磁盘/端口预检只用 `df/du` 和内核 `/proc/net/tcp(6)`，HTTP 健康实测 `curl→wget→bash /dev/tcp` 三级降级——精简/离线系统没装任何网络工具也能跑
- **健康实测**：容器健康检查 + 宿主机 HTTP 实测双保险，每项结果 ✓/✗ 打进部署摘要和部署报告
- **部署报告**：部署完成自动在部署目录生成 `部署报告.txt`（环境/清单/健康/账号/备份/运维命令），每次重跑自动覆盖
- **反向代理向导**：勾选 NGINX 后按站点配域名/前后端转发/真实IP/WebSocket/上传限制，**HTTPS 证书随包分发**，部署即配好 SSL
- **数据库自动化**：Nacos/XXL-Job 建库建表 SQL 自动导入（本地库首启自动导，外部库先测连再导，已存在自动跳过）
- **定时备份 + 一键恢复**：MySQL/PostgreSQL/MongoDB 各自独立的备份计划(crontab), 容器内原生工具按库分文件压缩(mysqldump / pg_dump -Fc / mongodump), 超出保留份数自动轮转；`restore.sh` 一条命令恢复指定库
- **镜像统一 tag**：tar 内镜像无论带什么仓库前缀/tag 后缀，自动归一为短名，并校验架构一致，不符拦截
- **插件化扩展**：新增中间件只需一个插件文件 + 镜像 tar，页面勾选/端口/密码表单/编排生成全自动纳入
- **集群形态**：MySQL 单机 / **主从复制**(一主一从 · GTID 自动同步 · 部署时自动配置复制，8.0 与 5.7 均支持)；
  Redis 单机 / **哨兵高可用**(主 + 从 + 3 哨兵，故障自动切换)
- **MySQL 参数可定制**：自动挂载 `conf/<svc>/my.cnf`（内置 sql_mode 严格模式声明），改参数不用进容器
- **观测三件套闭环**：Node Exporter(主机指标) + Prometheus + Loki/Promtail(容器日志) +
  Grafana 数据源/仪表盘**自动预配**——部署完打开 Grafana 即有现成主机监控面板
- **消息队列**：Apache Kafka(KRaft 单节点, 免 ZooKeeper) + Kafka UI 可视化控制台；
  也可一键切换 **3 节点集群**(KRaft 组合模式, SASL_PLAINTEXT 多用户鉴权, 广播地址部署时自动改写为服务器 IP)

## 界面导览

**基础设置 + 选择中间件**：项目名、部署目录、Docker 数据目录、镜像加速器（一键填入实测可用源）；按卡片勾选中间件，自动识别架构与体积。

![选择中间件](docs/images/zh/ui-basic.png)

**端口映射**：左侧宿主机端口、箭头后为容器内端口；每个服务都支持追加自定义映射，全局查重。

![端口映射](docs/images/zh/ui-port.png)

**反向代理向导**（勾选 NGINX 后出现）：按站点配置静态前端 + 接口转发，或整站反代；WebSocket、上传限制、HTTPS 证书上传、真实 IP 还原都是开关项。

![反向代理向导](docs/images/zh/ui-proxy.png)

**NGINX 子配置**（勾选 NGINX 后出现）：可新增多个自定义配置文件，直接把 nginx 配置片段（server / upstream / location 等，http 上下文）粘贴进去；打包时逐段落为 `nginx/conf/<名称>.conf`，容器内挂载为 `/etc/nginx/conf.d/<名称>.conf`，启动即被 `include` 生效。服务器上手工改过的文件，重新部署时不会被覆盖（保留原文件并附 `.packer-new`）。

**账号密码**：所有密码支持随机生成与强度提示；部署后以 600 权限存于 `.env`。

![账号密码](docs/images/zh/ui-secrets.png)

**数据库来源 + 定时备份**：Nacos/XXL-Job 可选"本次部署的 MySQL"（自动导库）或外部数据库（127.0.0.1 自动改写 host-gateway）；备份策略随包分发为 crontab。

![数据库来源与备份](docs/images/zh/ui-db-backup.png)

**物料仓库状态**：本地 `warehouse/` 的安装包与镜像按架构盘点，缺什么一目了然。

![物料仓库状态](docs/images/zh/ui-warehouse.png)

**生成预览**：打包前可直接查看生成的 docker-compose.yml / .env / manifest.sh。

![生成预览](docs/images/zh/ui-preview.png)

## 一、本地打包

```bash
python packer.py            # 打开 http://127.0.0.1:8765 (纯标准库, 无需装依赖)
python3 packer.py           # Linux/macOS 上若只有 python3 命令
```

`python packer.py` 是主入口，Windows / Linux / macOS 都能这么起。打包器只用 Python 3.9+
标准库，把仓库拷到别的机器直接敲就行，不用装依赖，也不依赖项目里的启动脚本。

`start-packer.bat` 是 Windows 下的兜底，用于 `python` 被 Microsoft Store 别名占位符占用的
情况。它不写死任何机器路径，依次探测 `PY_EXE`、PATH 里的 `python`/`python3`、`py -3` 启动器
和常见安装目录；每个候选都得真跑一段 Python 代码才算数，静默 stub 会被跳过。参数原样转发，
例如 `start-packer.bat --port 9000 --no-browser`。

> **Windows 上敲完命令没反应**：`python packer.py` 回车后完全没有输出就回到提示符，
> 一般是 PATH 里的 `python` 指向了 Microsoft Store 的别名占位符
> (`%LOCALAPPDATA%\Microsoft\WindowsApps\python.exe`)，它不执行脚本、静默退出。
> 这时用 `start-packer.bat`，或者写解释器完整路径 `X:\path\to\python.exe packer.py`，
> 也可以 `set PY_EXE=<解释器完整路径>`。想让 `python` 长期可用，把真实 Python 目录在用户 PATH
> 里挪到 `WindowsApps` 前面，重开终端生效；bat 不需要改环境。
> 打包器本体只要 Python 3.9+ 标准库；`PyYAML` / `pytest` / `playwright` / `paramiko`
> 是开发测试依赖，装了 PyYAML 会用于更严格的 K8s CNI values 校验，不装照样打包。

页面流程：项目名/架构 → 勾选中间件 → 改端口（含自定义映射）→ 反向代理向导（勾选 NGINX 时）→
设密码（可随机生成）→ Nacos/XXL-Job 选数据库 → 配置备份策略 → 生成预览 → 开始打包。

- 产物：`dist/<项目名>-<架构>-<日期>-<时分>-offline.tar.gz`，同名 `.sha256` 校验文件一并生成
- 配置自动保存在浏览器本地，下次打开自动恢复；右上角可导出/导入 JSON 配置，也可整套配置按名
  **存为本地模板**（存于打包端数据库，见下条）一键载入回填
- 打包记录/过程日志/物料快照落在本地 `mw_packer.db`（SQLite 单文件，首次使用自动建库，
  随目录拷贝即迁移）：历史抽屉可按状态/架构/名称过滤，点「详情」回看当时的脱敏配置与物料清单；
  保留最近 200 条自动裁剪；表关系与字段设计见
  [docs/数据库设计说明书.md](docs/数据库设计说明书.md)
- 本机装有 docker 时会自动执行 `docker compose config` 校验生成的编排文件

**关于本机 Docker**：目标服务器的 Docker/Compose 由 `deploy.sh` 从离线包里的静态二进制安装，
打包机一般用不上 Docker。会用到本机 Docker 的只有两处：缺镜像时 `docker pull` 后 `save` 成
离线 tar，以及可选的 `docker compose config` 校验。只有预览结果确实需要它、且 `/api/env`
探测到本机 Docker 不可用时，点「开始打包」才会弹引导框：

- 展示只读检测结果：平台、docker 路径、版本、compose 插件、守护进程是否可达
- 按 Windows / Linux / macOS 给可复制的安装命令和官方文档链接，当前平台默认展开
- 重新检测 / 取消 / 跳过并继续 / 本次不再提示（会话级，取消勾选即可撤销）

工具不会替你安装 Docker：不执行安装命令、不提权、不改 `daemon.json`、不重启服务。跳过也能
继续打包，只是缺镜像自动补齐可能失败，那时改用预置物料或补料脚本（`crane` 兜底，不用 Docker）。
不需要本机 Docker、Docker 已就绪或静态演示模式下，弹窗不会出现，连探测请求都不发。

命令行方式（CI/无人值守）：

```bash
python packer.py --config tests/pack_smoke_config.json   # 用 JSON 配置直接打包
python packer.py --example                               # 生成样例配置
python packer.py --port 8765 --no-browser                # 指定端口/不自动开浏览器
```

MCP 接口（数字员工 / AI Agent）：

`python mcp_server.py` 把打包器暴露成 MCP（Model Context Protocol）stdio 服务端——本机
Agent 客户端（数字员工）以子进程方式拉起它，传一份打包配置就能自动打出一个离线包并拿到
产物路径。纯 Python 3.9+ 标准库实现（JSON-RPC 2.0 over stdio，每行一条 UTF-8 JSON），
不监听任何端口；日志只走 stderr，stdout 专用于协议通道。

Agent 客户端的 `mcpServers` 配置示例：

```json
{"mcpServers": {"middleware-packer":
  {"command": "python", "args": ["<仓库路径>/mcp_server.py"]}}}
```

Windows 下 `python` 被 Store 占位符占用时，`command` 改用 `<仓库路径>\start-mcp.bat`
（Python 探测逻辑同 `start-packer.bat`）。

工具一览（实现见 `packerlib/mcp.py`）：

| 工具 | 作用 |
|---|---|
| `list_services` | 可打包的中间件/架构/端口/版本/依赖/密钥定义与物料就绪状态 |
| `get_example_config` | 配置模板 JSON，照着改即可 |
| `preview_pack` | 校验配置、列缺料与部署摘要（不打包） |
| `start_pack` | 后台启动打包，立即返回（`out_dir` 可选，默认 `dist/`） |
| `get_pack_status` | 轮询进度；结束后返回产物路径/大小/sha256/告警 |
| `cancel_pack` | 取消当前打包任务 |
| `list_bundles` | `dist/` 历史产物与校验值 |

典型链路：`list_services` → `get_example_config` → `preview_pack` → `start_pack` →
轮询 `get_pack_status` 直到结束拿产物路径。同一时刻只有一个打包任务（Web 界面与 MCP
各自进程内单任务，同机请避免两边同时打包）；缺失镜像打包时自动拉取（需打包机 Docker
可用）；打包记录与 Web/CLI 同库落 `mw_packer.db`，历史抽屉同样可见。

### 打包内容物

```
xxx-offline/
├── deploy.sh            # 服务器端部署脚本(零交互/幂等)
├── manifest.sh          # 全部部署决策(端口/密码/数据库/探测清单), deploy.sh 的决策来源
├── manifest.json        # 同上(JSON 形式, 用于留档比对)
├── docker-compose.yml   # 按勾选项生成的编排
├── .env                 # 环境变量(含密码, 包内 600)
├── images.txt           # 镜像 tar → 统一短名 的清单
├── images/              # 本次勾选的镜像 tar(按架构)
├── packages/<arch>/     # docker 静态二进制 + compose 插件(按架构)
├── conf/                # nginx 站点配置/证书、redis.conf 等生成配置
├── sql/                 # 需自动导入的建库 SQL(nacos/xxl-job)
├── backup.sh / backup.conf / restore.sh   # 备份与恢复(配置了备份或部署了本地数据库时)
└── README.txt           # 面向服务器操作者的两步说明
```

## 二、服务器部署

```bash
tar -xzf <项目名>-offline.tar.gz
cd <项目名>-offline
./deploy.sh                 # root 执行, 全程零交互
# 多机部署包无需其他命令: deploy.sh 会自动分发安装 nodes/ 各节点(先库后服务);
# 单独补装/重装某节点才需要: ./distribute.sh <节点名>  (见「多机部署」)
```

> **⚠️ 部署位置提醒**：中间件**默认部署在交付包所在的服务器**（即运行 `./deploy.sh` 的那台机器），
> nginx/redis/mysql 全部跑在本机。需要分散到多台服务器（MySQL 主从 / Redis 哨兵 / Kafka 集群）时，
> 必须在打包器的中间件卡片里配置**多机拓扑**并从「部署服务器池」勾选节点，打包后才会生成 `distribute.sh`
> （deploy.sh 首次分发时若节点未配免密，会提示输入一次 SSH 密码并自动转免密，详见「多机部署」）。

脚本行为（编号对应终端输出的【n/9】，全部幂等，可重复执行）：

0. **完整性校验**：若在解压目录/上级目录找到原始压缩包和 `.sha256`（两者一起拷贝过来即可），
   自动 `sha256sum -c`，不符直接终止；找不到包则跳过并提示手工校验命令
1. **安装 Docker/Compose**：离线安装并设开机自启（已装则跳过；已有 daemon.json 则不动，
   建议配置写到 `daemon.json.packer` 供人工合并）
2. **写 daemon.json**：数据目录(data-root)、日志轮转(100m×3)、加速器、cgroupdriver=systemd
3. **加载镜像并统一 tag**：tar 内镜像无论带什么仓库前缀（`docker.m.daocloud.io/...` 等）、
   tag 是否带 `-amd64/-arm64` 后缀，都会归一为短名（如 `mysql:8.0.46`），
   且校验镜像 architecture 与服务器架构一致，不符直接报错拦截
   （回归测试：`bash tests/normalize_sim_test.sh`）
4. **磁盘与端口预检**：只用 `df/du` 与内核 `/proc/net/tcp(6)` 完成，服务器**没装 `ss/netstat`
   等任何网络工具也能跑**（占用者是本套部署的容器则放行，支持重跑）；
   部署目录/Docker 数据目录所在分区装不下镜像包直接终止，偏紧时按"镜像体积×2+1GB"给出预留提示
5. **生成部署目录**：compose/.env/配置就位；重复部署时旧配置自动备份到包目录 `backup/<时间戳>/`；
   本地 MySQL 已有数据时禁止变更 root 密码（改了也不生效，直接拦下）
6. **数据库初始化**：已有表自动跳过；外部库在启动前导表（连接测试失败会明确报错）
7. **启动**：`docker compose up -d` 并打印访问摘要
8. **数据库定时备份**（打包时配置了才会装）：每种所选数据库一条独立 crontab，备份在对应容器内执行，
   按库分文件 gzip 导出（排除系统库），超出保留份数自动轮转；手工备份：部署目录下 `./backup.sh`
9. **健康实测**：所有带 compose 健康检查的容器(mysql/redis/minio/postgres/kafka/elasticsearch 等插件中间件)等转 healthy；
   nginx/nacos/xxl-job/minio 再从宿主机实测 HTTP 可用性（重试至 60s），客户端三级降级
   `curl → wget → bash 内建 /dev/tcp`（全缺也能跑，https 仅验证端口连通性），
   每项结果（✓/✗ + 排查提示）打进部署摘要，不通过不影响部署完成状态
10. **备份恢复脚本**：部署了本地数据库(MySQL/PostgreSQL/MongoDB)时自动安装 `restore.sh` 到部署目录
11. **部署报告 + 运维命令**：自动在部署目录生成 `部署报告.txt`（环境信息/服务清单/健康实测/
    账号与安全/备份策略/日常运维命令），每次执行自动覆盖重写；终端同时直接贴出日志查看等常用命令

### 终端输出示例

```
[INFO]  【4/9】磁盘与端口预检
[INFO]  磁盘预检: /data 分区可用 51200MB (镜像 946MB, 建议预留 ≥ 2916MB)
[INFO]  端口 80 可用
[INFO]  端口 13307 可用
...
[INFO]  【9/9】服务健康实测
  mysql8       容器健康检查 ...
  nacos        HTTP 实测 http://127.0.0.1:8848/nacos/
...
[INFO]  部署完成! 部署目录: /data/middleware

  NGINX        http://10.0.0.5:80   (配置目录 /data/middleware/nginx)
  MySQL 8.0    10.0.0.5:13307  mysql -h<ip> -P13307 -uroot
  Redis        10.0.0.5:16379
  Nacos 控制台  http://10.0.0.5:8848/nacos  (账号见 .env)

  常用命令(在部署目录下执行, 日志用 docker compose 查看)
  cd /data/middleware
  docker compose ps                      # 容器状态一览
  docker compose logs -f                 # 跟看全部日志
  docker compose logs -f mysql8          # mysql8 日志
  ...
[INFO]  部署报告已生成: /data/middleware/部署报告.txt (每次执行 deploy.sh 自动重写)
```

### 日常运维命令

日志统一用 `docker compose` 查看（部署完终端也会原样贴出）：

```bash
cd /data/middleware            # 部署目录
docker compose ps              # 容器状态一览
docker compose logs -f         # 跟看全部日志
docker compose logs -f nacos   # 跟看单个服务日志(服务名=manifest 里的容器名)
docker compose restart         # 重启全部(单个: docker compose restart <服务名>)
docker compose down            # 停止(数据目录保留, 不删除)
```

## 三、备份与恢复

备份策略在打包时配置（周几/几点/保留份数/目录），部署时自动写入 crontab；也可以手工执行：

```bash
cd /data/middleware
./backup.sh                 # 手工全量备份(按库分文件 gzip, 排除系统库)
./backup.sh mysql_ext       # 只备份外部 MySQL 库(需勾选 MySQL 客户端并启用外部库备份)
./restore.sh list           # 列出全部备份(大小/时间)
./restore.sh mysql8 app_db  # 恢复该库最近一份备份
./restore.sh mysql8 app_db app_20260901_030000.sql.gz   # 恢复指定文件
./restore.sh mysql_ext app_db   # 恢复外部库备份(经 mysql_client 容器导回原实例)
```

- 恢复前自动把目标库当前内容做一次安全备份（`pre_restore_*.sql.gz`）
- 交互确认可加 `--yes` 跳过；backup.sh 与 restore.sh 共用文件锁，不会互相踩
- 引擎矩阵：本地 MySQL / 外部 MySQL(勾选 MySQL 客户端时出现，连接信息随 backup.conf 落盘) /
  PostgreSQL / MongoDB；各引擎独立的 开关/星期/时间/保留份数

## 四、维护（升级中间件 / 新增中间件）

### 升级内置中间件
1. 新镜像放进 `warehouse/images/<中间件>/<版本>/<架构>.tar`
2. 改 `versions.json` 对应条目（版本号、路径、端口默认值）
3. 重新打包即可

### 中间件多版本选择（通用机制）
`versions.json` 的服务条目可选声明 `versions` 字典，打包页卡片上的版本号会变成**下拉框**，
选中即按该版本出镜像与物料。当前支持多版本：NGINX(1.31.5/1.31.8/1.31.10)、Redis(8.8.2/8.10.3)、
XXL-Job(3.3.0/3.4.0/3.5.0)、Nacos(v3.2.4/v3.3.0)、RabbitMQ(4.3.5/4.4.0-management)：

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

- `tag`/`images` 始终是默认版本；不声明 `versions` 的服务行为不变
- 所选版本的镜像 tar 需在仓库（缺料时打包器给出缺失清单；打包机有 Docker 会在打包时自动拉取补齐；
  打包机没有 Docker 时可用 `tools/fetch_images.py` 从任意有 Docker 的服务器远程拉取补料）
- 版本选择写入 `service_versions` 配置并纳入包内契约指纹：换版本重部署会触发变更检测
- compose / 多机节点 / images.txt / 物料检查 / Nacos 建表 SQL（按所选版本从对应镜像提取并缓存）全链路跟随

#### XXL-Job 跨版本升级（3.3.0 → 3.4.0 → 3.5.0）
选 3.4.0/3.5.0 时打包器随包携带升级脚本（`sql/xxl-job-upgrade-*.sql`），deploy.sh 在目标库
**已有表**时自动幂等执行（`mysql -f`，"已存在"类报错可忽略）；新库导完基础 schema 后同样执行一遍补齐索引。
3.5.0 起执行器注册令牌落库（`xxl_job_group.access_token`），打包器会把 SQL 种子值与升级脚本统一替换为
登记的 XXL-Job accessToken，保证与容器的 `--xxl.job.accessToken` 一致，执行器注册不会被拒。

### 新增中间件（可插拔接口）
1. 把镜像按架构放到 `warehouse/images/<中间件>/<版本>/<架构>.tar`
2. 复制 `plugins/_template.py` 为 `plugins/<中间件>.py`，按注释填 `SERVICE_KEY / META / compose_block`
3. 重启 `python packer.py`，页面勾选、端口、密码表单、compose 生成、镜像打包、部署摘要全自动纳入
   （接口契约见 `plugins/README.md`）

已落地的插件（全部双架构，镜像按 `warehouse/images/<中间件>/<版本>/<架构>.tar` 放置，
重启打包器后物料状态表变绿即可勾选）：

| 插件 | 版本 | 默认端口 | 说明 |
|---|---|---|---|
| PostgreSQL | 15.19 | 15432 | compose 自带 `pg_isready` 健康检查 |
| MySQL 客户端 | 8.0.46 | - | 仅 mysql/mysqldump 命令行客户端，不部署数据库服务端；复用 MySQL 8.0 镜像 tar，可连 5.7/8.0 服务端（见下文「仅安装 MySQL 客户端」） |
| RabbitMQ | 4.3.5-management | 5672 / 15672 | AMQP + 管理控制台，账号密码见 `.env` |
| MongoDB | 8.0.30 | 27017 | 稳定版 8.0.x，root 账号仅首次初始化数据目录时生效 |
| Prometheus | v3.14.0 | 9090 | 镜像内置默认抓取配置，数据保留 15 天 |
| Grafana | 13.2.1 | 3000 | 管理员账号密码见 `.env`，数据源加 `http://prometheus:9090` |
| Elasticsearch | 9.3.0 | 9200 | 单节点；部署时自动设置 `vm.max_map_count=262144`；默认关闭安全认证（内网） |
| Kibana | 9.3.0 | 5601 | 与 Elasticsearch **必须同版本**，自动连接同网络 `elasticsearch` 服务 |
| Node Exporter | v1.12.1 | 9100 | 主机指标采集（CPU/内存/磁盘/网络） |
| Loki | 3.7.7 | 3100 | 日志聚合（单节点文件存储），配合 Promtail |
| Promtail | 3.6.11 | - | 采集 `/var/lib/docker/containers` 容器日志推送 Loki |
| Kafka | 4.3.1 | 9092 / 9094 | KRaft 单节点；容器内 `kafka:9092`，宿主机 `localhost:9094`；支持一键切换 3 节点集群(bitnami/kafka 3.7.0, SASL) |
| Kafka UI | v0.7.2 | 18090 | Kafka 可视化管理，自动连接 `kafka:9092` |

### 集群形态（MySQL 主从 / Redis 哨兵）

勾选 MySQL（8.0 / 5.7）或 Redis 后，"选择中间件"卡片下方出现**部署形态**选择：

- **MySQL 主从复制**：主库服务名仍为 `mysql8`（Nacos/XXL-Job 照常连它），从库 `mysql8-replica`
  只读（端口 13308），GTID 自动同步。部署脚本自动完成：创建 repl 复制账号 → 从库
  `CHANGE REPLICATION SOURCE`（幂等，重跑自动跳过）→ 校验 IO/SQL 线程运行状态。
- **Redis 哨兵**：主库 `redis` + 从库 `redis-replica`（端口 16380，`replicaof` 指向主库）+
  3 个哨兵实例（`deploy.replicas: 3`，quorum 2）。应用侧应使用 **sentinel 协议**
  （地址 `redis-sentinel:26379`，master 名称 `mymaster`）实现故障自动切换。
- **Kafka 3 节点集群**：KRaft 组合模式（每节点同时是 broker + controller，免 ZooKeeper），
  镜像切换为 `bitnami/kafka:3.7.0`（双架构）。容器网络内走 `kafka1/2/3:9092` 免鉴权 PLAINTEXT；
  宿主机走 SASL_PLAINTEXT（默认端口 19092/29092/39092，用户 admin，密码见 `.env`），
  广播地址部署时自动改写为服务器真实 IP——跨宿主机客户端（如 Canal）直接可用。
  部署后可在 `.env` 中扩展多用户（`KAFKA_CLIENT_USERS/KAFKA_CLIENT_PASSWORDS` 逗号分隔，数量一致）。
- 注意：MySQL/Redis 的从库与主库**同批首次部署**时才自动全量同步；给已有数据的主库"补挂"从库需手工迁移数据。

### 仅安装 MySQL 客户端（连接远程数据库）

只需要 `mysql` / `mysqldump` 命令连（远程）数据库、不需要本地跑完整数据库实例时，
勾选数据库分类下的 **MySQL 客户端** 卡片即可（不必勾选 MySQL 8.0 / 5.7）：

- 不建端口映射、不落数据目录、不要求 MySQL root 密码；仅部署一个 host 网络的常驻轻容器
  （`sleep infinity`，空闲内存占用极小），镜像复用 MySQL 8.0 同一份离线 tar（可连 5.7 / 8.0 服务端）
- `deploy.sh` 自动在 `/usr/local/bin` 安装 `mysql` / `mysqldump` 包装命令（不会覆盖系统已有同名命令，
  `uninstall.sh` 只清理本工具安装的包装），部署后直接使用：

  ```bash
  mysql -h<数据库IP> -P3306 -uroot -p
  mysqldump -h<数据库IP> ... > dump.sql    # 管道导入/导出同样支持
  # 不想用包装命令时: docker exec -it mysql_client mysql ...
  ```

- 与 Nacos/XXL-Job 的**外部数据库**组合时，部署脚本导表自动复用该客户端镜像（`MYSQL_CLIENT_IMG` 已就绪）
- 勾选客户端后，备份区出现**外部 MySQL** 引擎：填外部实例的地址/端口/账号/密码即可定时
  `mysqldump` 备份其全部业务库（按库分文件、独立保留份数，经 mysql_client 容器远程执行，
  密码以 600 权限存于 backup.conf）；恢复用 `./restore.sh mysql_ext <库名>`

### 多机部署（跨服务器主从 / 集群）

上面的形态可以进一步落到**多台服务器**（打包器强校验节点互异）：

- **MySQL 8.0 / 5.7 主从**：1 主 + 1~2 从，跨机器 GTID 自动同步（5.7 从库自动切换
  `CHANGE MASTER TO` 旧语法）；从库置 `super_read_only`，root 也只读；**主库与从库允许用
  相同宿主端口**（异机端口空间独立，打包器不再判冲突）
- **Redis 哨兵**：1 主 + 2 从，共 3 台不同服务器（`sentinel monitor` 指向主库机 IP，
  announce-ip 自动写本机地址；多机时从库/哨兵端口同样允许与主库相同）
- **Kafka 集群**：3 或 5 台 broker，每节点同一组宿主端口（互联/控制器/SASL），各机独立不冲突

勾选形态后在**多机分配**里为每个服务指定主库/从库落在服务器池的哪台机器。打包产物会多出
`nodes/<节点名>/`（每节点自含安装包）与主目录的 `distribute.sh`。部署流程：

```bash
# ① 主部署机: 解包 → 一条命令完成全部部署
tar -xzf <项目名>-offline.tar.gz && cd <项目名>-offline
./deploy.sh                 # root 执行; 自动先分发安装 nodes/ 各节点(主库优先),
                            # 再导表到主库, 最后启动本机服务 —— "先库后服务"
# ② (可选) 单独补装/重装某个节点(幂等, 复制关系自动重建)
./distribute.sh <节点名>
```

deploy.sh 会自动串跑 distribute.sh（`MW_SKIP_NODES=1` 跳过自动分发改为手工两步）。
节点认证按优先级：**免密 → `MW_SSH_PASSWORD` 环境变量（无人值守）→ 交互输一次密码**。
首次对未配免密的节点会提示输入一次密码（不回显、不落盘），脚本自动把部署机公钥推送到
节点转免密，之后重跑零输入；sshpass 由包内自带二进制（`packages/<架构>/sshpass-linux-*`）
自动补装，离线机无需 yum。注意：交互密码是"所有节点共用"的统一密码——各节点密码不同的
环境请对差异节点手工 `ssh-copy-id`。服务器池里填写的密码仅保存在本打包器，**永不写入离线包**。

行为要点（全部幂等，可重跑）：

- **先库后服务**：deploy.sh 顺序为 节点分发安装(主库先于从库) → nacos/xxl-job 导表到主库
  → compose up 本机服务 → 健康检查；部分节点失败不阻断本机部署，部署摘要与
  《部署报告.txt》会列出各节点安装结果与补装命令
- 节点包解到目标机 `$DEPLOY_DIR/nodes/<节点名>/`，与主部署机目录互不干扰；**主库节点
  是主部署机自身时自动就地安装**（免 ssh/tar 传输）
- `install-node.sh` 自包含：配置桥接 → 加载镜像(含镜像源前缀重打标) → compose up →
  健康等待 → 初始化 SQL（主库建 repl 账号；从库 `STOP+RESET` 后重建复制并启动，
  重复执行不报错）→ 从库 `super_read_only` 写保护
- **节点 Docker 自动自举**：未安装 Docker 的节点，distribute.sh 会把包根的
  `packages/<架构>/docker-*.tgz` 传过去，由 `install-node.sh` 离线安装（systemd unit、
  daemon.json 与主部署机同款，data-root 取自打包配置；已有 daemon.json 的节点保持不变），
  无需任何人工步骤。仅当包内缺 Docker 物料或节点无 systemd 时该节点才被跳过并在摘要中标出
- 验证复制（部署目录的 nodes/<名>/ 下执行，或在从库节点上）：
  `docker exec mysql8 mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -e "SHOW REPLICA STATUS\G"`
  （5.7 为 `SHOW SLAVE STATUS\G`；关注 IO/SQL 线程 = Yes 与 Seconds_Behind = 0）
- 卸载：主目录与各 `nodes/<名>/` 分别执行 `./uninstall.sh --purge-data --yes`
- 端口：从库端口在打包页「端口与反代」随形态出现（默认 13308/13309，可改）

示例（PostgreSQL）：

```
warehouse/images/postgres/15.19/amd64.tar   ← postgres-15.19-amd64.tar 放这里
warehouse/images/postgres/15.19/arm64.tar   ← postgres-15.19-arm64.tar 放这里
```

当前插件边界：插件中间件暂未纳入定时备份/恢复（backup.sh/restore.sh 仅覆盖 MySQL），
需要时可按 `pg_dumpall` / `mongodump` / `rabbitmqctl export_definitions` 思路扩展。

## 五、镜像加速器实测结论（2026-09-09）

| 加速器 | 结果 |
|---|---|
| `https://docker.1ms.run` | ✅ 可用 (/v2/ 401 正常鉴权响应) |
| `https://docker.m.daocloud.io` | ✅ 可用 |
| `https://docker.1panel.live` | ✅ 可用 (匿名 manifest 200) |
| `https://docker.xuanyuan.me` | ✅ 可用 (匿名 manifest 200) |
| `https://hub.rat.dev` | ✅ 可用 |
| `https://docker.aityp.com` | ✅ 可用 |
| `sqy0etea.mirror.aliyuncs.com` | ❌ 阿里云已官方限制个人加速器(403 + 调整公告) |
| `mirror.ccs.tencentyun.com` | ⚠️ 仅腾讯云内网可用 |
| `docker.mirrors.ustc.edu.cn` / `registry.docker-cn.com` / `hub-mirror.c.163.com` / `mirror.baidubce.com` | ❌ 已停服/无响应 |
| `docker.chenby.cn` / `docker.hpcloud.cloud` / `dockerhub.icu` / `docker.ckyl.cn` / `dockerproxy.net` / `dhub.kubesre.xyz` / `hub.docker-mirror.cn` | ❌ 探测无响应(000) |
| `docker.1panel.top` | ⚠️ 429 限流激进, 不建议作为默认 |
| `docker.nju.edu.cn` | ❌ 403 (疑似仅教育网) |

页面默认预填实测可用的六个。注意：加速器只作为 `docker pull` 兜底，
**离线镜像包本身完全不依赖加速器**，可达性以打包机当时网络为准。

## 六、FAQ / 已知事项

**Q: 服务器是精简系统，没装 ss/netstat/curl，能部署吗？**
能。端口预检直接读内核 `/proc/net/tcp(6)`（任何 Linux 恒有），磁盘预检只用 `df/du`；
健康实测没有 curl/wget 时降级为 bash 内建 `/dev/tcp` 裸 HTTP 请求（https 仅验证端口连通性）。
全程不需要联网安装任何东西。

**Q: 重复执行 deploy.sh 安全吗？**
安全。已装 Docker 跳过安装；镜像已加载跳过；已有表跳过导库；端口被本套部署自己的容器占用视为可用；
旧 compose/.env/配置自动备份到 `backup/<时间戳>/`。唯一拦截：本地 MySQL 已有数据时不允许换 root 密码。

**Q: 为什么改了服务器上的配置后再次部署被覆盖/报错？**
打包器生成的配置带「由打包器生成」标记，重新部署时自动覆盖；无标记的人工修改不会被覆盖
（`nginx/ssl/wizard/` 子目录例外，整体覆盖，手工证书请放 `ssl/` 根目录）。
端口/密码等变更请走"本地改配置→重新打包→重新部署"，勿直接改服务器文件。

**其他已知事项**
- MySQL 5.7 官方无 arm64 镜像，打包器在 arm 架构下会禁用该项
- XXL-Job 控制台初始账号 `admin`，初始密码 = 打包时登记的"XXL-Job admin 密码"（部署 SQL 按该值初始化），登录后请修改
- Redis 内存上限默认不限制（需要时在 redis.conf 中取消 `maxmemory` 注释）
- 每个中间件都支持追加自定义端口映射，打包前全局查重
- 密码字符集限制：禁止 空格 `` $ ` " ' \ ; | ``（`$` 会破坏 compose 插值）；`#` 合法，.env 中会自动加引号
- Nacos/XXL-Job 连外部库时若填 `127.0.0.1/localhost`，compose 内自动改写为 `host.docker.internal`
  （host-gateway），请确认外部库监听 0.0.0.0
- SELinux 开启的服务器脚本会自动设置容器文件标签；若仍有挂载权限问题：
  `chcon -R system_u:object_r:container_file_t:s0 <部署目录>`
- 服务器兼容：bash 4.2+、systemd、x86_64/aarch64；内核需支持 overlay2
- 无论服务器是否已装 Docker，部署脚本都会确保 docker/containerd systemd 服务开机自启

## 七、安全

- **打包器 Web API 三道闸**：写操作要求页面注入的 `X-Packer-Token` 请求头（防跨站 drive-by）、
  Host 头回环校验（防 DNS rebinding）、`Content-Type: application/json` 约束（纵深防御）；
  部署脚本中用户可控值经 `printf %q` 安全注入与白名单校验，杜绝引号逃逸注入
- `.env` 与 `manifest.sh` 含全部明文密码，包内权限 600，分发与留存注意管控
- `manifest.json` 为部署决策留档（含密码），建议随发布流程归档，不要进公共仓库
- 本仓库**不含**任何真实部署密码：`versions.json` 里的默认值仅作表单预填（建议打包时点"随机"生成）；
  XXL-Job 控制台初始密码在打包时按登记值自动写入初始化 SQL，无公开的固定口令
- 本仓库**不含**任何物料与产物：`warehouse/`（原始镜像/安装包）与 `dist/`（打包产物）已在 `.gitignore`
  排除，请按内部流程单独保管与传输

## 八、目录结构

```
├── packer.py                  # 打包器入口(Web + CLI 双模式): 兼容薄壳, 实现在 packerlib/
├── packerlib/                 # ★ 打包器实现包(按功能分模块, 见各模块 docstring)
│   ├── validate.py            #   配置校验(单机/多机/K8s/物料齐套)
│   ├── compose.py             #   docker-compose.yml / .env / 备份配置生成
│   ├── cluster.py             #   K8s 集群 inventory/config 生成与离线物料收集
│   ├── multinode.py           #   多机部署每节点产物(compose 片段/安装脚本/分发脚本)
│   ├── builder.py             #   打包主流程(校验→生成→物料收集→tar.gz, 含补料脚本)
│   ├── manifest.py            #   manifest.sh / 部署摘要 / images.txt
│   ├── catalog.py             #   versions.json + plugins/ 插件合并加载
│   ├── paths.py / util.py / progress.py    #   路径约定 / 通用工具 / 进度回调
│   ├── nacos_sql.py / nginx_conf.py        #   Nacos SQL 派生 / nginx 配置生成
│   ├── store.py               #   本地 SQLite 存储(打包记录/过程日志/物料快照/配置模板)
│   └── web.py / cli.py        #   本地 Web 界面 / CLI 入口
├── packer.html                # Web 界面(单文件交付形态, 由 webui/ 构建生成)
├── webui/                     # ★ UI 源文件: template.html(结构) / style.css / app.js
├── build_webui.py             # UI 构建: 改 webui/ 后运行, 同步 packer.html 与 docs/ 副本
├── prepare_cluster.py         # K8s 离线镜像清单/收集(packer 按需动态加载)
├── packer_logos.js            # 中间件品牌 logo(data URI 内嵌)
├── versions.json              # ★ 物料目录: 版本/镜像路径/端口/密码字段 全部定义在这
├── plugins/                   # ★ 可插拔中间件插件目录(_template.py 为模板)
│   └── README.md              #   插件接口契约
├── server/
│   ├── deploy.sh              # 服务器端部署脚本(打进每个离线包, 零交互/幂等)
│   └── deploy-cluster.sh      # K8s 集群部署脚本(打进集群离线包)
├── templates/                 # nginx.conf / default.conf / redis.conf / index.html
├── sql/xxl-job.sql            # XXL-Job 建表脚本
├── tests/                     # 回归测试(pytest 单测 / 冒烟打包 / 集群场景矩阵)
│   └── normalize_sim_test.sh
├── tools/
│   ├── setup-packer-env.sh    # 打包机环境一键准备(Linux 多发行版: Python3/Docker/Go, --check 盘点)
│   ├── sync_pages.py          # 演示站同步单一入口(刷新目录 → 重建双份 → --check)
│   └── update_pages.py        # 同步 docs/logos.js 等静态文件(由 sync_pages.py 调用)
├── third_party/kubekey/       # KubeKey 信创适配源码(Apache-2.0 随仓库分发, 修改声明见其 MODIFICATIONS.md)
├── docs/                      # Pages 站点源目录(落地页 + packer 前端副本 + 截图)
├── docs/images/               # README 截图
├── warehouse/                 # ★ 原始物料仓库(不进 git, 体积大)
│   ├── packages/x86_64/       #   docker-29.8.0.tgz, docker-compose-linux-x86_64
│   ├── packages/aarch64/      #   docker-29.8.0.tgz, docker-compose-linux-aarch64
│   ├── images/<中间件>/<版本>/ #   amd64.tar / arm64.tar
│   └── cluster/               #   K8s 物料(kk/二进制/离线镜像包/chart/信创 OS 包)
├── dist/                      # 打包产物输出目录(不进 git)
└── legacy/deploy.sh           # 旧交互式脚本存档(已被新方案取代)
```

> 开发提示：改打包逻辑 → 定位 packerlib/ 对应模块；改 UI → 改 `webui/` 源文件后运行
> `python build_webui.py`（测试会拦截"改了源忘构建"）；`packer.py` 与 `packer.html`
> 分别是两者的交付形态，不要直接改 `packer.html`。

## 九、Kubernetes 集群离线部署（信创）

除单机中间件外，打包器还能交付 **K8s 集群**（基于 KubeKey，支持信创）：页面勾选
「Kubernetes 集群」卡片（可再叠加任意中间件同包部署）→ 在部署形态区填集群参数并给
服务器池节点分配角色 → 一键打包。服务器上仍是 `./deploy.sh` 一条命令：先建集群、
再装中间件（纯集群包建完集群即结束）。**当前开放 amd64（x86_64）；arm64（鲲鹏/飞腾）
后续开放**（页面勾选时会给提示）。

![Kubernetes 集群卡片](docs/images/zh/ui-cluster-card.png)

集群参数（版本/CNI/CIDR/kube-proxy 模式等双列表单）、部署模式（**纯离线**：二进制+镜像
全本地，镜像按原生 tag 打包收集、部署前导入节点 containerd，全程不访问外网 / **在线**：节点
联网拉取）、按发行版的 OS 依赖包勾选（麒麟/统信UOS/openEuler/龙蜥/阿里云Linux 等 9 种）
与节点角色分配，全部在与 MySQL/Redis/Kafka 多机形态同一处的「部署形态」区完成；
服务器池里改别名/IP，下方角色分配的节点标签实时联动：

![集群参数与角色分配](docs/images/zh/ui-cluster-form.png)

**控制面 HA**：多控制面节点时可选 kube-vip（填同网段空闲 VIP，kk 自动选网卡并漂移）或
haproxy（各节点静态 Pod 本机转发，端点地址填域名或 127.0.0.2）；「集群高级配置」还提供
**运行时选择**（containerd 默认 / docker 离线可用：打包随 kk 缓存携带 docker 静态二进制与 cri-dockerd）、**数据目录**（etcd/kubelet/containerd/docker
可落数据盘，etcd 目录正确写入 `etcd.env.data_dir`）、**etcd 调优**（心跳/选举/压缩/配额等 9 个
白名单参数）、**CNI 扩展**（每节点 Pod 子网掩码、Multi-CNI multus、各 CNI values 原样透传（calico/cilium/flannel/kubeovn）
helm 覆盖 ipipMode/vxlanMode/mtu）、**DNS 覆盖**（CoreDNS/NodeLocalDNS 镜像 tag 与启停）、
**证书与备份**（安装时续期开关、续期 crontab、kubeadm 配置带时间戳备份目录）。

生成预览会多出「集群 inventory」「集群 config」两个标签页，实时展示将打进包里的
inventory.yaml / config.yaml：

![K8s 预览标签页](docs/images/zh/ui-cluster-preview.png)

物料缺失**打包时自动补齐**：二进制组件从国内可达源自动下载（带每组件进度）；
离线镜像包用 Docker Desktop 按原生 tag 自动收集（`docker pull` 国内镜像源 → `docker save`，
v1.28+flannel 实测 639MB，10 个镜像一次收齐）；CNI chart 从 GitHub 镜像源自动下载；
仅无法自动补齐的物料才会提示放置路径：

![历史产物](docs/images/zh/ui-cluster-packdone.png)

本地已用容器化节点（systemd + SSH）完成端到端验证：kk 全流程 340 个任务
0 失败、节点注册、幂等重跑通过，过程与修复记录见
[docs/k8s-容器验证记录.md](docs/k8s-容器验证记录.md)。

物料准备（打过补丁的 kk、离线产物、OS 依赖包）与信创适配矩阵：
[docs/k8s-信创离线部署.md](docs/k8s-信创离线部署.md) · [docs/k8s-README.md](docs/k8s-README.md)

**kk 源码随仓库分发，克隆即构建**：打过信创补丁的 KubeKey 源码已收编入库
`third_party/kubekey/`（上游 Apache-2.0，仅 4 个 YAML 角色文件的信创改动，修改声明见其
[MODIFICATIONS.md](third_party/kubekey/MODIFICATIONS.md)，合规说明见
[docs/THIRD-PARTY.md](docs/THIRD-PARTY.md)）。用户克隆本仓库后：
`python prepare_cluster.py --kk-build` 生成 `build-kk.bat`，本机 Go 1.25+ 一键交叉编译
amd64/arm64（源码默认取库内路径，`set KK_SRC=...` 可指向外部源码）；不想装 Go 也可直接从
[Releases](https://github.com/litianyanaa-pixel/middleware-offline-deploy/releases) 下载现成的
kk 二进制放进 `warehouse/cluster/kk/v4.0.7-xc1/<arch>/kk`。

**Linux 打包机环境一键准备**：`sudo bash tools/setup-packer-env.sh`（幂等，按需装
Python3 / Docker Engine / Go 1.25+），`--cn` 走国内源（golang.google.cn + 阿里云 Docker 镜像），
`--only python|docker|go` 单装一项，`--check` 只盘点（全齐退出码 0）。Windows 打包机用官方
安装包装 Python / Docker Desktop / Go 即可，无需脚本。

## 十、文档索引

| 文档 | 内容 |
|---|---|
| [docs/k8s-信创离线部署.md](docs/k8s-信创离线部署.md) | K8s 纯离线/全在线两种模式与国内源链路 |
| [docs/k8s-容器验证记录.md](docs/k8s-容器验证记录.md) | K8s 容器化端到端验证记录 |
| [docs/问题修复全记录.md](docs/问题修复全记录.md) | **全项目异常总账**（用户反馈+自发现+环境问题 68 条, 按现象→原因→解决→验证组织） |
| [docs/参考文献.md](docs/参考文献.md) | 全部参考过的文献/官方文档/开源社区索引 |
| [docs/真机重建-进行时.md](docs/真机重建-进行时.md) | 真机验证时间线（K8s 集群/中间件 20 服务/多机主从） |
| [docs/e2e-docker-全流程测试报告.md](docs/e2e-docker-全流程测试报告.md) | 容器化多机 E2E 测试报告 |
| [docs/kk-功能对照.md](docs/kk-功能对照.md) | 与 Ansible 的能力对照 |
| [docs/数据库设计说明书.md](docs/数据库设计说明书.md) | 打包端 SQLite 数据库设计说明书（表关系/逐表结构/隐私边界与失败语义等设计决策） |
| [CHANGELOG.md](CHANGELOG.md) | 版本变更记录 |
| [Releases](https://github.com/litianyanaa-pixel/middleware-offline-deploy/releases) | 版本发布与更新说明; 提供**已编译的 kk 二进制**(amd64/arm64)下载 |
