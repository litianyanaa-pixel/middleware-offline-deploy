# 更新说明 (Changelog)

按时间倒序记录每次功能与修复。`docs/` 演示站随前端改动同步更新。

## 2026-12-23 新增: MySQL 表名大小写不敏感开关 (lower_case_table_names=1)

用户需求: 数据库部署时要能选「大小写不敏感」。落成步骤 2 勾选 MySQL 5.7 / 8.0 后出现的部署形态开关「表名大小写不敏感 (lower_case_table_names=1)」: 勾选后生成的 docker-compose command 追加 `--lower-case-table-names=1`, 作用于该实例的全部容器——单机/主从(主库+从库必须一致否则复制中断)/多机节点(`multinode.py` 节点 compose 同样追加)。配置存 `features.lower_case_mysql8` / `features.lower_case_mysql57`(按实例独立开关), validate.py 归一化只保留已选服务的键, features 本就在契约 `_CONFIG_KEYS` 指纹内, 改开关即触发重部署 diff。UI 提示写明关键约束: **MySQL 8.0 该参数只在数据目录首次初始化时生效**, 已有数据的实例改此项会拒绝启动(需清空数据目录重新部署), 请在首次部署前确定; 5.7 改后重启生效。文案双语走 EN_DICT 词典, 未勾选 MySQL 时开关配置随 prunePx 清理不留残留。测试: `test_mysql_lower_case_table_names`(默认关闭不出现/开启时单机+主从主从库共 2 处/多机节点主从均带/未选服务键被丢弃) + 浏览器 `test_ui_mysql_lower_case_toggle_flows_to_export`(步骤 2 勾选 → 步骤 5 导出配置带 `features.lower_case_mysql8=true`); 后端 127 条、浏览器 22 条全绿。

## 2026-12-21 真机踩坑修复: Kafka 日志目录持久化 + 镜像补料架构红线 + xxl-job arm64 物料验真

三处真机部署暴露的问题一并修复。其一, 单节点 apache/kafka 镜像的 wrapper 生成最终 server.properties 时会丢掉自带 log.dirs, Kafka 回退内建默认 /tmp/kafka-logs(真机实测), `./kafka/data` 挂载形同虚设, 容器重建消息与 KRaft metadata 全丢——插件 compose 显式补 `KAFKA_LOG_DIRS: /var/lib/kafka/data`(集群/多机走 bitnami, 其默认持久化根即挂载点, 不受影响)。其二, `prepare_cluster.py ensure_service_images` 补料补 `--platform linux/<arch>` 按**目标架构**拉取, save 后新增 `_tar_image_arch()` 复核 tar 内 manifest 的 architecture 字段(纯标准库解析, 不依赖 docker), 不符即删 tar 报失败——否则 amd64 打包机会把宿主机架构镜像错存成 arm64.tar; `builder.py` 打包时传入 arch。其三, xxl-job 官方镜像仅 amd64, 上游无 arm64: versions.json 摘除 3.3.0/3.4.0 的虚假 arm64 物料路径并加注说明, 仅 3.5.0 保留自建 arm64 镜像(官方 jar 换 arm64 JRE 基底, 仅 FROM/COPY 无 RUN 不需 QEMU); 新增 `test_xxljob_arm64_material_is_real` 扫包内 Config.architecture 验真。

## 2026-12-07 修复: 未勾选 NGINX 时残留反代站点/子配置硬错挡预览

用户实测暴露: 曾勾选 NGINX 并配置过子配置(或反代站点), 后来取消勾选 NGINX, 下次生成预览直接报错「配置了 NGINX 子配置, 但中间件未勾选 NGINX」——而取消勾选后这两张卡片在界面上是隐藏的, 残留数据看得见报错却摸不着删除入口, 对用户就是死局(只能重新勾选 NGINX 才能解除)。`validate_config` 里两处守卫(反代站点 / NGINX 子配置)从硬 `PackError` 改为**忽略归一为空 + 双语提醒**「本次忽略; 重新勾选 NGINX 即恢复生效」: 前端 `state.nginxConfs`/`state.proxies` 原样保留(localStorage 不丢), 重新勾选 NGINX 后子配置/站点原样回来; 契约指纹按归一化后的空列表计算, 不会因残留数据产生假 diff。该口径同时覆盖 Web 预览/打包、CLI `--config`、MCP `preview_pack` 三条入口。测试: `test_nginx_extra_confs_validate_and_normalize` 的「未勾选 NGINX」分支改断言忽略+提醒; 新增 `test_proxy_sites_ignored_when_nginx_unchecked`。

## 2026-12-04 多机部署"一键到底": deploy.sh 自动分发节点 + 交互密码自动免密

真机部署暴露三连缺陷：其一, 多机 MySQL 由 `./distribute.sh` 单独安装但 `deploy.sh` 全程只字不提（提示只存在于打包时警告）, 漏跑后库没装、nacos/xxl-job 导表 `ERROR 2003` 连不上主库、nacos 起不来——部署摘要还打印"复制关系已由各节点自动建立"的误导话术; 其二, 服务器池填写的 SSH 密码在打包时被刻意清空不进包（防凭据随离线包扩散）, 而密码登录又要求部署机装 sshpass, 离线机没有 yum 源装不了, 密码模式形同虚设, 远端节点必被跳过; 其三, 旧顺序"先 compose up 后导表", nacos 首启时库还不存在。

**一键到底**：`deploy.sh` 新增 `install_nodes()`（`NODES_COUNT>0` 且包内有 `distribute.sh` 时自动串跑, `MW_SKIP_NODES=1` 回退两步模式）, 失败不阻断本机部署、摘要与《部署报告.txt》新增"多机节点"块（数据源为 distribute.sh 落盘的 `nodes/.install-status`, 列出每节点 ✓/✗ 与补装命令）。**先库后服务**：多机导表分支从 `import_sql_local` 抽成 `import_sql_multihost()`, main() 顺序改为 `install_nodes → import_sql_external → import_sql_multihost → startup → import_sql_local`——nacos/xxl-job 首启时库和表都已就绪, 一次起健康。

**认证升级**：distribute.sh 认证顺序改为 免密 → `MW_SSH_PASSWORD`（无人值守）→ 交互输一次密码（`read -rs` 不回显不落盘, 非交互终端自动降级并给 ssh-copy-id 指引）; 部署机无密钥时自动生成 ed25519（老系统回退 rsa2048）, 用密码**幂等推送公钥转免密**（`grep -qF` 防重）, 之后重跑零输入; 系统无 sshpass 时从包内 `packages/<架构>/sshpass-linux-<架构>` 补装到 `~/.local/bin`。sshpass 物料取 EPEL7 rpm（glibc 2.17 兼容, CentOS 7+ 全适用）纯 stdlib 提取 ELF（扫 xz/gzip magic → cpio newc 解析, 不依赖 Docker/rpm 工具链）, `prepare_cluster.py` 新增 `ensure_sshpass()`（aliyun/huawei/fedora-archive 三源）, `--download` 双架构自动备齐, pack 时缺失自动补料、仍缺则与 docker tgz 同级硬报错; versions.json 新增 `sshpass.packages` 登记。限制：交互密码为所有节点统一密码, 各节点密码不同的环境对差异节点手工 ssh-copy-id; 节点仍需预装 Docker（README 已注明）。

测试：`test_multihost_distribute_and_install_scripts` 重写密码流断言（推公钥/密钥生成/read -rs/sshpass 补装/.install-status, **保留"密码不得写进离线包"断言**）; 新增 main() 顺序断言（install_nodes→import_sql_multihost→startup→import_sql_local, 先库后服务）; 新增 check_warehouse sshpass 物料测试（多机必查/单机不查）; `_main_harness` 桩表补 install_nodes/import_sql_multihost; 顺手修存量缺陷 `test_mysql_client_shim_lifecycle`（切片只含函数定义无调用点, 本机此前跑不了全套 pytest 未暴露——harness 追加显式调用）; 基线 `multi/java.distribute_sh` 重生成审阅。全量 `tests/test_packer.py` 98 passed + 其余单测 66 passed。打包器 UI 文案同步（一键部署说明/服务器池密码"仅本打包器保存"）并重建 packer.html; mcp.py 产物提示同步。

真机复测追加（同日 1443 包）：上次部署把 data-root 设到 `/data1/lib/docker` 后该目录被外部清掉, 运行中的守护进程仍持旧状态, 第二次部署 `docker load` 报 `stat /data1/lib/docker/tmp: no such file or directory` 直接终止。`install_docker` 的"已装 Docker 且有 daemon.json 跳过安装"分支原本不校验数据根（只有全新安装路径会 mkdir）——补自愈：按 `docker info` 实际生效的 DockerRootDir 检查 `<根>/tmp` 是否存在, 缺失则重建目录并重启守护进程（目录完好时不动正在运行的容器）。新增 `test_deploy_sh_self_heals_missing_docker_data_root` 断言 + 顺手去掉重复定义的 `test_deploy_sh_retag_integration`。

真机复测追加二（同日 1443 包首轮一键分发）：① **Java 物料从未分发到节点**——distribute.sh 的 `HAS_JAVA` 按 `nodes/<名>/java` 判定, 而 Java 物料在**包根 `java/`** 共享单份, 该路径恒不存在 → 9 个节点全部 `cd java` 失败, 又被 java_segment 笼统的 `|| die "sha256 校验失败"` 掩盖成哈希错误（dist 包取证确认 sha 文件/tar 成员/行尾完全自洽, 排除物料问题）。修复：`gen_distribute_sh` 渲染 `JAVA_NODES` 名单（取 gen_nodes 的 java_versions 非空节点）, HAS_JAVA 改按名单判定, 空名单渲染 `""` 占位（空数组 set -u 兼容, bash 4.2 同规）; java_segment 拆分"缺 java/ 物料"与"sha 不符"两种报错。② **import_sql_local 多机守卫随拆分重构丢失**——多机部署在 compose up 后误入单机导表分支, 拿空容器名做鉴权探活, 超时 die 中断部署（日志特征 `等待  可用(账号鉴权)` + `invalid container name or ID: value is empty`）。补回 `[ "$MYSQL_MULTIHOST" = 1 ] && return 0`。新增 `test_import_sql_local_guarded_in_multihost`（守卫必须先于任何本地探活）与 JAVA_NODES 渲染断言; 顺带确认本轮交互密码链路真机全部走通（8 台远端节点免密推送一次成功）。全量 tests/ 213 passed。

真机复测追加三（同日 1547 包）：① **1547 仍带旧模板**——15:47 打包时磁盘代码已修复, 但打包器是常驻进程, `packerlib` 模块与 `_TPL_CACHE` 模板缓存在进程启动时加载, `server/deploy.sh` 又是每次打包现读磁盘——于是出现"新 deploy.sh（有自动分发）+ 旧 distribute/java 模板（无 JAVA_NODES）"的混血包。**改打包器代码后必须重启打包器进程再打包**（已记入项目记忆）。② **nginx 挂载真因**——compose 报 `not a directory: trying to mount a directory onto a file`: 早上首启时宿主机 `nginx/nginx.conf` 不存在, docker 对缺失的文件挂载路径自动建**目录**, 之后每次启动必炸（前两轮的 `Restarting (1)` 与本轮的创建失败同源）。`prepare_deploy_dir` 双层自愈: conf 桥接遇目录占用先删后落物料 + compose 全部单文件挂载逐个核对（包内有对应物料文件才纠正, 目录挂载如 `./nginx/conf` 不动）。新增 `test_prepare_deploy_dir_fixes_dir_occupied_file_mounts`。全量 tests/ 214 passed。

真机复测追加四（同日, 用户确认 43 从库机无 Docker 后拍板"直接做完整流程"）：**节点 Docker 离线自举**——多机链路最后一个人工前提取消。distribute.sh 对无 Docker 的远端节点不再跳过, 而是把包根 `packages/<架构>/docker-*.tgz` 传到节点目录 `packages/` 下; `install-node.sh` 新增自举段: 解压装二进制到 /usr/local/bin → 写 systemd unit（与 deploy.sh 安装段同款）→ 写 daemon.json（data-root 渲染自打包配置 `DDROOT` 键, 与主部署机同口径, 已有则保持不变）→ `enable --now containerd docker` 并鉴权探活; 包内缺料或节点无 systemd 才跳过并在摘要标出。纯 Java 节点走 install_node_java_only 模板不受影响; docker-compose 二进制沿用 distribute 既有补装块。新增/更新断言（自举传输/自举安装段/data-root 渲染）, gen_node_install_sh 对最小化 cfg 的 docker_data_root 键 get 兜底。全量 tests/ 214 passed。至此多机部署全链路: 解包 → `./deploy.sh` 一条命令 → 节点免密(交互一次密码) → 无 Docker 自动装 → Java/镜像/服务全自动 → 复制建立 → 导表 → 本机服务 → 健康检查, 零人工。

## 2026-12-01 MCP 接口：数字员工经 stdio 直连打包器

第三种打包入口：`python mcp_server.py` 把打包器暴露成 MCP（Model Context Protocol）stdio 服务端，本机 Agent 客户端（数字员工）以子进程拉起后传配置即自动打包——Web 界面给人点、CLI 给 CI 跑、MCP 给 AI 调。实现 `packerlib/mcp.py`（纯标准库 JSON-RPC 2.0，换行分隔 UTF-8，stdout 专用协议通道、日志全走 stderr，Windows 管道强制 UTF-8 防 GBK 污染；不监听任何端口），根入口 `mcp_server.py` 照 `packer.py` 兼容薄壳模式，`start-mcp.bat` 复用 `start-packer.bat` 的 Python 探测（echo 全部重定向 stderr，不污染协议流）。

协议层支持 initialize（回显 2024-11-05/2025-03-26/2025-06-18 之一 + instructions 使用引导）/ping/tools/list/tools/call，未知方法 -32601、解析错 -32700、通知不回复、批量消息兼容；工具层 7 个：`list_services`（目录 + 每服务×架构物料就绪视图）、`get_example_config`（配置模板）、`preview_pack`（校验/缺料/摘要，复用 validate_config + check_warehouse + build_summary_lines + materials_preview）、`start_pack`（校验通过后台线程打包，同一时刻单任务，`out_dir` 可选——`web.start_pack_async` 顺带加该参数透传，Web 行为不变）、`get_pack_status`（PackProgress 快照 + 产物 path/size_mb/sha256/warnings + 两步部署提示）、`cancel_pack`、`list_bundles`。业务错误按 MCP 惯例转 `isError` 可读文本（双语串经 `tr()` 取半边），数字员工可直接转述给用户。

测试：新增 `tests/test_mcp.py` 21 条——协议层（握手/版本回显/通知/批量/错误码）、工具层（七工具全量，preview 缺料检查 monkeypatch 免物料依赖）、打包生命周期（stub pack 验证 store 成功/失败落库、占用中二次启动被拒、取消链路）、子进程 stdio 端到端（stdout 恰好 2 行协议消息）。真实冒烟：nginx 单服务 18s 出包 155MB（物料全命中缓存），产物 sha256/记录入库（历史抽屉可见）验证通过。全量回归 193 passed，16 条失败为本机 WSL-bash stub 已知集合（与改动前完全同集）。遗留观察：`store.connect()` 的建表标记是全局的，测试里跨用例切换库路径 + 残留 worker 线程会掩盖新文件的首次建表（本批测试通过「用例结束先等打包线程退出再清场」规避，生产单库无此问题）。

## 2026-11-29 (四) 配置快照只留所选服务的端口/密码

实际打包发现：只勾 nginx 打一个包，历史详情里的配置快照却列着 26 个端口和 21 个密码键（全部 `******`，但一眼看上去完全不像"这个包的配置"）。根因不在脱敏——`record_start` 存的是浏览器提交的整套表单状态，而前端 `state.ports`/`state.secrets` 会为渲染过配置区块的服务攒下全套默认值，哪怕本次只选了 nginx；真正的打包产物用的是 `pack()` 内部 `validate_config` 规范化后的参数（只含所选服务的键），入库的快照却停留在规范化之前。

修复：新增 `builder.cfg_for_record(cfg, catalog)`（校验通过返回规范化配置，失败原样返回——失败的打包留原始提交才好排查），Web worker 与 CLI 两条打包入口的 `record_start`、以及页面「保存配置模板」接口都改走这份规范化配置，与包内 contract 同口径（顺带让记录里的 config_sha 与包契约指纹一致了）。历史脏数据用库代数清理：`SEED_VERSION` 3→4，首连时逐条把旧快照重写为规范化口径（损坏/校验不过的行保留原文，任何失败只告警），已在真实库验证：maotiao 两条记录 26 端口→3（nginx_http/https/extra）、21 密码键→0。

测试：`test_store.py` 新增 2 条（快照按所选服务裁剪 + 指纹按规范化配置计算、v3 旧库升级迁移含损坏行保留原文），模板接口用例补裁剪断言。前端无改动，packer.html 无需重建。

## 2026-11-29 (三) 历史抽屉页面适配修复 + 配置模板预置常用组合

两处实际使用反馈：其一，历史产物抽屉 8 列表格在 680px 抽屉宽度下必然溢出，想看全得拉整个抽屉底部的横向滚动条——抽屉加宽到 `min(860px, 96vw)`（模板/详情/物料仓库四个抽屉同口径），抽屉内表格列距收紧、操作列不换行，桌面端整表放下；表格包一层 `.tbl-scroll`（`overflow-x:auto`），手机等窄屏上滚动条贴着表格而不是全抽屉底部，≤700px 时抽屉全屏。顺带修了详情抽屉两个可读性小毛病：配置快照 `<pre>` 换浅底后没覆盖泛型 `pre` 的浅灰文字色，浅色模式下白底白字基本看不清（现在显式取主题文字色，深浅模式各自正确），字号 11.5px→12px；抽屉头部的记录名+时间超长时省略号截断。

同日第三条反馈：历史抽屉点「详情」后没有回到列表的路径——`openDrawer` 原本先全关再开，点关闭/Esc 又是全关，从详情只能回主页面。改为下钻层叠语义：详情压在历史抽屉之上（`openDrawer('detail', 'out')` 保持下层打开），详情头新增「返回列表」按钮，详情内的关闭/遮罩/Esc 只关最上层（`closeTopDrawer`），回到列表后再关才是主页面。

其二，「配置模板」抽屉开箱是空的，新用户没有一个可参考的起点——新增 `packerlib/seed_templates.py` 预置 6 个常用组合（常用后端栈 MySQL+Redis+Nacos+XXL-Job / 仅 MySQL 8 / NGINX+Redis / RabbitMQ / 可观测性套件 Prometheus+Grafana+Loki / ES+Kibana），首次建库（含老库升级，`PRAGMA user_version` 一次性门槛，老库下次启动也会补上）自动灌入。种子口径：密码一律留空（不夹带明文密码，与打包记录隐私边界一致，载入后就绪度条引导补齐）；端口取自服务目录默认值不在种子里硬编码第二份；Nacos/XXL-Job 的数据库走「本次部署的 MySQL 8」本地建库。用户删掉的种子不会在下次启动复活，与已有同名模板冲突不覆盖。

测试：`test_store.py` 新增种子用例（灌入数量与口径、secrets 为空、端口取目录默认、删除后模拟重启不复活），模板 CRUD 用例先清场。浏览器与全量回归随后续构建验证。

## 2026-11-29 (二) 打包记录补全：脱敏配置快照 + 物料快照表 + 详情抽屉

在上午 SQLite 存储层之上补两个可追溯性缺口：其一，`pack_record` 新增 `config_json` 列——打包开始时把整套配置经 `contract.mask_secrets()` 脱敏后随记录入库（顶层 secrets 区整体打码；其余按键名命中 password/passwd/secret/token，如 servers[].password SSH 密码、镜像仓库密码、外部库备份密码；`auth:"password"` 这类模式标记保留）。此前记录只有 config_sha 指纹，事后想看"这次打包到底用了什么配置"只有碰巧存过同名模板才能对上；现在失败的打包也留得住配置现场，且明文密码依旧不入库——"什么算机密"只在 contract.py 定义一处，指纹（secret_fingerprints）与脱敏（mask_secrets）共用同一判定。旧库平滑迁移：`CREATE TABLE IF NOT EXISTS` 不会给已存在的表补列，首次连接时 PRAGMA 探测缺列则 ALTER 补齐（空串=未存快照），已在真实 mw_packer.db 上验证。其二，新增 `pack_material` 物料快照表（pack_record 1:N，外键级联）：打包成功后由 `manifest.material_snapshot()`（新增，与 gen_images_txt 同源解析，先过一遍 validate_config 保证与 pack() 同口径）把本包实际用到的离线物料定格落库——镜像 tar（镜像短名 image:tag + 仓库相对路径 + 体积 + .sha256 边车摘要）、Docker/Compose 安装包（版本号）、K8s 集群物料（kk/artifact/二进制缓存目录/离线镜像包，目录行记聚合体积），回答"这个包是用仓库里哪个版本的哪个文件打出来的"；缺料不造假行，任何异常只削减快照绝不打断打包；不做镜像 tar 全量哈希（数百 MB，最终产物整体已有 sha256 覆盖完整性）。

接口与前端：`GET /api/history/get?id` 返回单条记录全文（记录字段 + config 脱敏快照 + materials 清单），挂在 startswith("/api/history") 之前（前缀路由次序敏感）；Web worker 与 CLI `--config` 在 record_finish 后同口径落物料快照。历史抽屉每行新增「详情」按钮，打开详情抽屉：上半脱敏配置快照（pre 展示，旧记录显示"未存快照"空态）、下半物料清单表（归属/版本镜像/物料文件/体积），双语与暗色模式同步。设计文档：新增 `docs/数据库设计说明书.md`（概述/选型依据/存储边界、ER 关系图与表关系表、4 张表逐列逻辑结构设计表、关键设计决策（隐私边界/失败语义/并发/合并裁剪/迁移/入库时序）、存储层与 REST 接口清单、运行维护），作为论文 4.6 数据库设计与交付导师"数据库设计表"的直接素材。

测试：`tests/test_store.py` +5 条（快照脱敏/原配置不动/指纹同源/列表不携带正文、物料落库与级联、损坏快照按未存展示、旧库迁移补列、/api/history/get 处理函数与路由次序断言）；新增 `tests/test_material_snapshot.py` 4 条（镜像+安装包行装配与缺料跳过、纯集群包不带安装器+目录聚合体积、异常逐段吞掉永不外抛、缺安装包架构跳过）；浏览器新增 1 条（详情抽屉：快照脱敏渲染、物料行、旧记录空态）。全量非浏览器 148 passed + 16 条已知 WSL-bash 环境失败（与改动前完全同集，无回归），浏览器 21/21。

## 2026-11-29 打包端 SQLite 存储：打包记录/过程日志入库 + 配置模板管理

给打包端加了本地存储层（`packerlib/store.py`，Python 标准库 `sqlite3`，零新依赖，单文件 `mw_packer.db`），落三类数据：**打包记录**（此前只是 dist/ 目录扫描，无成败/耗时/配置关联）、**打包过程日志**（此前随页面关闭即丢）、**配置模板**（此前只在浏览器 localStorage，换机即失）。中间件目录（versions.json/plugins）明确不落库：文件本身就是唯一事实来源，入库反而制造第二份要同步的目录。隐私边界与「导出配置」同口径：模板按原样保存整套配置 JSON（含服务密码）存于打包机本地；打包记录只存契约配置指纹（密码仅进带盐摘要），不落明文。

记录生命周期挂在 Web worker（`start_pack_async`）与 CLI `--config` 两条入口：打包开始登记 running 行，成功回填包名/体积/SHA256/镜像数/告警数/耗时，失败（含取消）记录错误与耗时；`LoggedProgress` 代理把阶段切换/压缩文件/完成/失败同步落 `pack_log`（外键级联删除），`/api/progress` 轮询仍读原始进度对象不受影响。失败语义：写入类接口吞数据库异常仅告警——存储挂了不能影响打包；查询类抛 PackError 由 API 转 400。历史查询合并 dist/ 遗留产物（功能上线前的包标记 source=disk，恒为 success），每行带 `file_exists`（产物被手工清理时页面给 ⚠ 提示）；记录上限 200 条自动裁剪最旧。并发模型：每操作独立连接（WAL + busy_timeout 5s）+ 库级 RLock 写串行——首版用非重入 Lock 且在持锁状态下调 connect() 触发自死锁（测试套件挂死暴露），RLock 同线程重入放行修复。

接口与前端：`GET /api/history`（limit/offset/status/arch/q 过滤，total 为过滤后全量数——不能在 SQL 里 LIMIT 后再数）、`GET/POST /api/templates`、`POST /api/templates/get|delete`、`POST /api/history/delete`（`/api/bundles` 原样保留）。历史抽屉升级为记录表（状态徽标 成功/失败/进行中、架构、体积、耗时 mm:ss、SHA256 短码、失败行以「项目名 · 架构」兜底、两段式删除确认——首次点变红「确认删除?」，3 秒不点自动还原）；新增「配置模板」抽屉：保存当前整套配置（名称必填 ≤64 字符、单模板 ≤512KB、同名覆盖）、一键载入回填、删除同口径两段确认。双语词条与暗色模式同步补齐，`build_webui.py` 重建 packer.html。

测试：新增 `tests/test_store.py` 14 条（生命周期/失败降级——库不可用时 record_* 静默返回 None 不打断打包、历史过滤与分页、磁盘遗留合并、删除级联日志、裁剪上限、模板 CRUD 与校验、LoggedProgress 代理落库、8 线程并发写不丢行、Web 处理函数与路由源码级断言）；浏览器新增 1 条（历史/模板双抽屉：徽标渲染、status=failed 传参、两段式删除请求体、保存携带整套配置、载入回填项目名并关抽屉、空名不发请求），全套 20 条浏览器用例通过。测试里 dist/ 与库文件均按用例隔离（仓库真实 dist/ 有历史产物，不能混入统计）。

## 2026-11-27 NGINX 子配置：新增 conf.d 文件并直接粘贴配置片段

用户要点名两个能力：NGINX 能"新增子配置"，且"自粘贴配置片段放进该子配置里"。落成步骤 3 勾选 NGINX 后出现的「NGINX 子配置」卡片（反代向导旁）：「+ 新增子配置」逐条落行，每行一个名称 + 一个大粘贴框，内容原样进包。落位链路沿用既有 conf.d 挂载：打包写 `conf/nginx/conf/<名称>.conf` → deploy 到 `<部署目录>/nginx/conf/` → compose 已有 `./nginx/conf:/etc/nginx/conf.d` → 主配置 `include /etc/nginx/conf.d/*.conf` 启动即生效——所以零脚本改动，纯数据流打通。两个关键设计：其一，**名称收敛为单层文件名**（`[A-Za-z0-9][A-Za-z0-9._-]{0,63}`，输入带 `.conf` 后缀自动剥掉；`default` 被反代向导占用故保留），因为主配置的 include 是单层 `*.conf` glob，允许子目录会造成"配了但不生效"的静默坑；其二，**文件头带「由打包器生成」标记**，走契约三态的 overwrite 策略——重新部署自动更新，用户在服务器上手工改过（标记被抹掉）则保留原文件并附 `.packer-new`，与反代向导生成物同语义。校验（validate.py 反代段之后）：未勾选 NGINX 报错（与 proxies 同口径）、名称规则/保留名/重名(大小写不敏感)/数量≤50、内容空/含二进制/>200KB 报错、CRLF 归一 LF（跨系统粘贴 sha 稳定）、花括号不配对只提醒不阻断（注释/正则里合法花括号太多，硬错会误伤；先剥整行注释再计数，注释里的花括号不触发误报）。`nginx_extra_confs` 进契约 `_CONFIG_KEYS` 指纹，增删/改内容都触发重部署 diff（conf sha256 线双保险）。

前端：卡片随 nginx 勾选显隐（与 sec-proxy 同规则）、步骤空态判定计入；`state.nginxConfs` + `buildConfig()`（全空占位行丢弃，只填一半保留给后端提示——与自定义端口行同口径）+ `applyConfig()` 归一回显；双语文案走 I18N/t()，placeholder 里的 nginx 示例片段一并翻译。测试：pytest 2 条（校验归一全矩阵 + gen/contract/指纹三元组，另加 builder 源级断言防 update 调用被删）+ 浏览器 1 条（增行/粘贴/buildConfig 断言/导入回显/空行丢弃/删行/取消勾选隐藏卡片）；另做真实打包冒烟（nginx-only 155 MB）：`myapp.conf`/`half.conf` 进包、契约条目 policy=overwrite、CRLF 已归一、坏片段出提醒。全套 144 passed（16 条 bash 用例仍为本机 WSL stub 限制）。



## 2026-11-27 NGINX 新增 1.31.10 + 打包完成一键「打开本地目录」

两件事：其一，NGINX 版本表登记 1.31.10（`versions.json` 三版本并存 1.31.5/1.31.8/1.31.10），物料按仓库规范落位 `warehouse/images/nginx/1.31.10/{amd64,arm64}.tar`，用 crane 从国内镜像源逐架构拉回（免守护进程，不依赖打包机 Docker）；docs/versions.json 合并目录与 versions.js 随构建重建。其二，用户点名"打完包时弹出打开本地目录，方便找到制品"——后端 `web.py` 新增 `open_output_folder()` 与 `POST /api/open_folder`：Windows 走 `os.startfile`、macOS `open`、Linux `xdg-open`，路径参数收敛为 dist/ 内的相对路径（拒绝绝对路径与 `..` 穿越段，resolve 后二次校验仍在 dist 内），服务本就只监听 127.0.0.1 且接口有 token/host 双防护，不向浏览器暴露任意路径打开能力；目录缺失、打开器失败都转 PackError 友好报错。前端三处入口共享一个 openDist 处理器：打包完成弹窗完成态出现「打开本地目录」按钮（进行中隐藏，新轮询重置），历史产物抽屉头部加常驻「打开目录」，点击 toast 反馈。测试新增 pytest 1 条（路径收敛/穿越拒绝/三平台分发/打开失败转译，monkeypatch 打开动作不真开窗口）+ 浏览器 1 条（stub api 注入完成结果走真实 poll() 分支，断言按钮显隐与两入口都以 POST {} 调 /api/open_folder，顺带验证遮罩下先关弹窗再开抽屉的真实顺序）。顺手修存量用例的环境误红：`test_ui_version_select_syncs_on_config_apply` 依赖"仓库缺 1.31.8 tar"这一会过期的前提（本机 amd64 tar 已补齐后必挂），改成与兄弟用例同口径的 `files_present` 强制判缺，不再随仓库状态漂移。16 条 bash 用例仍因本机 WSL stub 受限（历史已知，非本轮引入）。



## 2026-11-12 全项目审计：稳健性修复 + 性能优化 + 可维护性收敛

三个维度过了一遍全项目（打包核心 / 服务器脚本 / 前端各一路审计 + 逐项亲手复核），修掉一批真机上会咬人的问题，并全部在 10.100.11.112/113 真机验证。

**稳健性（bash 4.2 / 锁 / XSS / 健壮性）**：备份与节点脚本还有三处裸 `${arr[@]}` 展开——CentOS 7 的 bash 4.2 在 `set -u` 下遇空数组即 unbound variable 中止（backup.sh 的 MYSQL/PG/MONGO_SERVICES 在"引擎开但未选服务"时会生成空数组；install_node.sh.tpl 的 HEALTH_WAIT 无兜底，与上次真机踩过的 CONTRACT_DIFF_LINES 同类），三处循环全部换 `${arr[@]+"${arr[@]}"}` 防护 + HEALTH_WAIT 渲染空占位 `("")`；restore.sh 声称与 backup.sh 共用锁但从未 `flock`，恢复与定时备份可并发抓走不一致中间态，现于真正动库前 `flock -n 9` 互斥（`list` 只读不受影响）；前端三处 `value="'+…+'"` 未过 `esc()`（端口框 ×2、外部库端口），导入恶意配置 json 即可注入属性执行脚本，全部转义；反代站点 listen 非数字时抛裸 ValueError 让 /api/preview 500，改为 PackError 友好报错。113 真机（bash 4.2.46）实测：旧式展开确以 unbound variable 复现、防护展开优雅跳过、HEALTH_WAIT 空占位正常、三模板 `bash -n` 全过。

**真机新发现的存量 bug——备份轮转跨库误删**：`rotate()` 对整个服务目录按文件名字典序轮转，同容器多库时文件名以库名开头，`audite2e_*` 永远排在 `nacos_*` 前面被优先删除，"保留 N 份"实际变成只保住字典序最大的库（112 实测 audite2e 刚导出即被删）。四个引擎全部改为按库名前缀 `${DB}_*.sql.gz` 轮转，每库各自保留 N 份，pre_restore 安全备份天然不参与。

**性能**：kk artifact（GB 级）与集群缓存的哈希原是 `read_bytes()` 整读进内存，改 4MB 分块流式（`_file_hash`）；集群物料校验 `_tar_valid`（全量解压扫描）一次打包最多跑 3 轮、Web 预览每次刷新都重扫，加 (大小, mtime) 缓存（补料替换后自动失效）；`/api/catalog` 全仓扫描加 2s TTL 缓存（versions.json 改写即失效）；`gen_manifest_sh` 重算 `gen_nodes`、`gen_upgrade_sh` 重读目录重载全部插件，均改为复用调用方已持有的结果；`build_summary_lines` 同请求算两遍收敛为一。前端：10 处 `JSON.parse(JSON.stringify())` 深拷贝换 `structuredClone` 回落 JSON；就绪度刷新路径上的 `movePill`（强制同步布局）加签名缓存（徽标文本未变即跳过，resize 失效）；输入防抖 120→200ms；Java/备份/反代/集群勾选触发的整块重渲染加 `withFocus` 焦点还原（键盘/读屏用户不再每次勾选掉回 body）。

**可维护性**：13 个插件 compose 镜像行统一走 `svc_image(cfg, SERVICE_KEY, META)`（将来加多版本不必逐个改插件）、7 处本地 `.env` 引号函数收敛到 `util.env_quote`；manifest 里 mysql8/57 两套近似复制块参数化（基线字节级不变护航）；KRaft 集群 ID 三处维护收敛到 `util.KRAFT_CLUSTER_ID` 单一来源；插件跨服务硬依赖（promtail→loki、kibana→elasticsearch、kafka-ui→kafka）此前无校验、单选会静默出连不上的包，插件 META 声明 `requires` + validate 阻断报错；死代码清理（`gen_random_password`/`gen_nacos_token`/`add_image`/`updateSvcWarn`、CSS 旧套件样式与 `.tbtn.warn`/`.ksec`/`.krow2`、未用的 `--glass`/`--acc-h`，未定义的 `--f-sans` 引用改回 `--f-body`）；根目录 ~18GB 历史调试产物清理（tmp_e2e 的 23 个场景配置留档 backups/），`.gitignore` 补 `.pytest_cache/`。

**浏览器端顺带修的交互缺陷**：多版本下拉原挂在 label 下方、恰好横跨卡片正中（`.wstep select` 的 30px 高度作用其上），点卡片中部会点进下拉而非勾选——下拉挪到底部与体积/架构徽章同行，卡片点击处理器加交互控件守卫，并新增"点卡片正中必须切换勾选"的浏览器回归用例。

测试：新增单测 9 条 + 浏览器 1 条（空数组防护/占位渲染/锁次序/listen 报错/XSS 转义/插件 svc_image/依赖校验/轮转前缀），全套 120 passed（16 条 bash 依赖用例受限于本机无 bash，其行为已由 113 真机 bash 4.2 覆盖验证），浏览器 14/14；golden 基线仅 node_install 两项按预期更新（HEALTH_WAIT 防护行），其余字节级一致。真机：S5 标准包（mysql8+nacos+redis+nginx）e2e 10/10（部署/健康/备份/任意 cwd 恢复列表/重部署配置保留/卸载清理），深度审计 7/7（真实导出/持锁互斥拒绝/删库恢复回环数据回来/空数组优雅跳过），两机现场清理干净。

## 2026-11-12 修复：镜像缺料的步骤归属（误记到「基础设施」）

用户在预览页看到「NGINX 镜像(1.31.8)」的阻断却挂在第 1 步徽标上——镜像缺料在就绪度收集里被硬编码 `step: 1`，而版本下拉实际在「选择中间件」页，用户要在第 2 步换个版本才能消除阻断，报错却把人指去基础设施页。现按性质拆分归属：docker/compose 二进制缺料仍归步骤 1（基础设施），镜像 tar 缺料归步骤 2（携带 svc 键）；两步徽标计数、徽标 hover 明细、徽标点开的明细面板（面板按当前步骤过滤 materials 条目）三条链路同步；点明细项「定位」从无脑开物料仓库抽屉改为：镜像缺料跳到中间件页并高亮对应服务卡片（当场可换版本），二进制缺料保持原跳转。选回有物料的版本徽标即恢复。仓库事实核对：nginx 1.31.8 的 tar 确实未补料（仓库只有 1.31.5），阻断本身是真实且正确的，仅归属错。新增浏览器回归用例（强制判缺 1.31.8 → 徽标落在 #badge2 且 hover 写明 NGINX → 面板定位高亮卡片 → 换回 1.31.5 徽标恢复）。

**顺带挖出的存量分叉 bug（用户第二张截图命中）**：修复后用户刷新页面，出现"下拉明明显示 1.31.5、阻断却报 1.31.8"——根因是 `init()` 先 `renderSvcGrid()` 整卡重画（下拉按默认值渲染），后 `restoreLocal()→applyConfig()` 把 state 里的 `service_versions` 灌回，而 applyConfig 只走 `renderSvcGridSync()`，该函数出于"select 选中值由 option 自持"的假设从不碰版本下拉——该假设只在用户经下拉切换时成立，导入配置/启动恢复路径全部中招（显示旧版本、state 新版本，就绪度按 state 报缺料）。修法：`renderSvcGridSync` 同步把下拉选中值对齐 `svcTag(k)`（选项存在才设置，程序赋值不触发 change 无回环）。新增浏览器回归用例（state 直改 1.31.8 + 仅 sync → 下拉必须显示 1.31.8 且徽标指向一致；state 回 1.31.5 → 下拉与阻断同时恢复），浏览器 16/16，pytest 不变（16 条 bash 用例仍为本机环境限制）。

## 2026-11-12 修复：全部中间件品牌 logo 丢失（源文件被占位固化 + 构建守卫）

用户发现所有服务卡片退化为字母头像。排查链：`packer_logos.js`（logo 唯一源，44KB、19 个服务的内联 SVG data URI）此前清理时被误删 → `build_webui.py` 第 69 行对缺失源**静默回退** `const LOGOS={}` 覆盖了发布文件 logos.js / docs/logos.js → 事后"从发布文件恢复源"把空占位拷回 packer_logos.js，"内容一致"校验通过（一致地空），三份文件固化成 16 字节，之后每次构建继续扩散。git 对象库/backups 全无副本（logo 文件从未提交），最终从 GitHub Pages 在线演示站（更新晚于腐化）拉回完整原始 44KB 内容，恢复源并重建，19 键（nginx/mysql/mysql57/mysql8/redis/nacos/xxljob/kafka/rabbitmq/postgres/mongodb/minio/elasticsearch/kibana/prometheus/alertmanager/grafana/loki/promtail）全部回归。三道防再犯：`build_webui.build_logos_js()` 对缺失/空占位（<1KB）源**拒绝构建**并附恢复 URL，不再静默覆盖；单测 `test_logos_source_is_real_not_placeholder` 直接校验源真实性（>1KB + 12 个关键条目），同步测试只拦"不一致"拦不住"一致地空"；`test_build_webui_refuses_empty_logo_source` 锁死构建守卫行为；浏览器用例确认卡片渲染 `<img>` 品牌 logo 且字母兜底保留。浏览器 17/17。

**logo 版本核对与更新（同日追加）**：用户指出部分 logo 不是最新版。与 Simple Icons CDN 当前版逐键做路径级比对（21 键全量）：redis/nginx/mongodb/rabbitmq/kafka/minio/prometheus/grafana 路径与颜色均与当前版一致（redis 已是 2023 改标后的"R"标记，此前误判为旧版）；实际过时并替换 6 条目——postgres（原为手绘简化象 → 官方完整大象标）、elasticsearch/kibana（品牌色随 Elastic 改标更新为藏青 #005571）、mysql/mysql57/mysql8（官方色 #00758F → #4479A1）。Simple Icons 无条目的 loki/promtail/alertmanager/nacos/xxljob/kafka-ui/node-exporter 保持自绘/官方源版本。顺带确认 MySQL 的"海豚+字标"横排构图是官方 lockup 原样（path bbox 24×16.3 纵向居中），头像显小属正常。

## 2026-11-11 多版本扩展到 Redis/Nacos/XXL-Job/RabbitMQ + XXL 跨版本升级 SQL

多版本机制铺开到四个中间件：Redis(+8.10.3 双架构)、Nacos(+v3.3.0)、XXL-Job(+3.4.0/+3.5.0)、RabbitMQ 插件(+4.4.0-management)。两处必须跟着动的联动：其一，nacos 建表 SQL 的缓存原来是全局单份 `warehouse/sql/nacos-mysql.sql`，选 v3.3.0 会静默沿用 v3.2.4 的 schema——改成按版本分文件缓存、从所选版本的镜像 tar 提取，缺 tar 给出带版本与路径的明确报错；其二，RabbitMQ 是插件，镜像行走 META 硬编码，改成 `svc_image(cfg, ...)` 版本感知。XXL-Job 的跨版本升级做成一等能力：版本条目声明 `sql_upgrades` 累计清单（3.4.0 建索引/改列长，3.5.0 access_token 落库+title→name 改名+alarm_status 索引），随包携带，deploy.sh 三条导表路径（外部库/多机主库/本地库）在"已有表"时不再只是跳过，而是逐个幂等执行升级脚本（`mysql -f` 容忍已存在类报错），新库导完基础 schema 也补一遍索引。最关键的联动是 accessToken：3.5.0 起执行器注册凭据落在 `xxl_job_group.access_token`，打包器把 SQL 种子值(`'default_token'`)与升级脚本占位符统一替换为登记的 XXL_JOB_ACCESS_TOKEN，否则执行器注册会被拒。

配套：打包机没有 Docker 时补新版本物料的新工具 `tools/fetch_images.py`（paramiko 到任意有 Docker 的服务器 `docker pull --platform` + `docker save` 经 SFTP 拉回仓库，密码走 QA_SSH_PASSWORD 环境变量，带国内镜像源重试）；版本维度全线接入 UI——物料仓库抽屉每个可选版本独立一行（默认/可选标注、就绪/缺失/体积），就绪检查与底部物料合计按所选版本判缺料与计体积（选了没补料的版本会明确阻断并带版本号），补料脚本(`missing_materials`)与卡片徽章同样跟随；`test_webui_sources_build_sync` 之前还暴露了 Redis 版本表让旧用例里"单版本服务"的样例失效——顺带换成 minio。测试新增 6 条，全套 65 passed。

## 2026-11-11 通用服务多版本选择（NGINX 增加 1.31.8）

用户要在 NGINX 上加 1.31.8 版本，并点名"做成有版本控制功能的，后续其他中间件也会增加多版本"——于是做成通用机制而非 nginx 专属。catalog 服务条目新增可选 `versions` 字典（键=版本号，各版本自带 images 物料路径；`tag`/`images` 保持默认版本，不声明的服务行为不变），配置新增 `service_versions`（进契约指纹，换版本触发重部署 diff），打包页多版本服务的卡片版本号变成行内下拉（阻断冒泡防误触勾选）。此前 `meta["tag"]`/`meta["images"]` 在 compose(7 处，其中 nginx 还是独立硬编码形态)/manifest/multinode(6 处)/check_warehouse 共 15 处直接消费，收敛到 util.py 的三个解析助手 `svc_version / svc_image / svc_images_rel`，全链路跟随所选版本；kafka 集群的 bitnami 特例路径不动。NGINX 目录登记 1.31.5 / 1.31.8 两个版本——1.31.8 的 tar 待补料（打包机有 Docker 时打包自动拉取，缺料有明确清单提示）。

测试：4 条新用例（助手解析/选版本后 compose 与 images.txt 跟随且默认不变/非法版本报可选列表+未选服务丢弃/契约指纹变化），默认配置产物与现状一致（既有基线护航），全套 62 passed。

## 2026-11-11 外部 MySQL 定时备份（mysql_ext 备份引擎）

接着「MySQL 客户端」往下做：勾选客户端后，备份区出现第四个引擎**外部 MySQL**——填外部实例的地址/端口/账号/密码即可定时备份它的全部业务库（排除系统库，按库一个 .sql.gz，独立星期/时间/保留份数）。服务器上 `backup.sh` 经 `docker exec mysql_client mysqldump -h<host>` 远程导出（客户端是 host 网络容器，127.0.0.1 直达本机），密码以 600 权限存于 backup.conf；`restore.sh` 新增 `mysql_ext` 分支，恢复前安全备份后导回原实例，运行检查对象自动换成 mysql_client。实现上沿用既有引擎链路：`backup_crons`/`gen_backup_conf`/validate 校验/BACKUP_CRONS crontab 全部按引擎键泛化，唯一要绕的坑是 `mysql_client` 不能进 `DB_BACKUP_SERVICES`——`s.startswith("mysql")` 会把客户端容器名混进本地引擎的 MYSQL_SERVICES 数组。连接信息存引擎字典内（contract 自动纳入 diff 指纹），校验复用外部库凭证的 USERNAME_RE/PASSWORD_RE 规则；未勾客户端时启用沿既有口径警告并忽略。

测试：`test_packer.py` 新增 4 条（全链路字段保留/backup.conf/BACKUP_CRONS、未勾客户端忽略、连接信息五类非法值报错、backup.sh 与 restore.sh 分支齐备），`test_restore_default_backup_dir_is_current` 的安全备份计数 3→4；打包冒烟验证包内产物齐全。

## 2026-11-11 新增「MySQL 客户端」：只装连接工具，不装数据库

需求来源：有的服务器只需要 `mysql` 命令连（远程）数据库，不需要也不想让工具在上面跑一个完整的 MySQL 实例。做成第 21 个插件 `plugins/mysql_client.py`（数据库分类新卡片「MySQL 客户端」，就排在 MySQL 8.0/5.7 旁边）：不勾服务端、不配端口映射（host 网络容器映射端口会被 compose 拒绝，`validate.py` 显式报错提示）、不要求 MySQL root 密码；部署的是一个 host 网络的常驻轻容器（`sleep infinity`，无数据卷，manifest 也不登记 data/log 目录）。镜像复用 MySQL 8.0 服务端同一份 tar（8.0 客户端兼容连 5.7/8.0），为此 `gen_images_txt` 按仓库路径去重——mysql8 与客户端同勾时 780 MB 的 tar 只进包一次；`resolve_db` 让客户端勾选时也填 `MYSQL_CLIENT_IMG`，Nacos/XXL-Job 外部库导表直接复用，不再依赖隐藏副作用。`deploy.sh` 新增 `install_mysql_client_shims`：往 `/usr/local/bin` 装 `mysql`/`mysqldump` 包装命令（交互 `-it`、管道自动降级 `-i`；带 `mw-mysql-client` 标记，系统已有同名命令不覆盖只告警），`uninstall.sh` 卸载时只清理本工具装的包装。

测试：`test_packer.py` 新增 10 条（插件注册、单勾校验/compose 形态、端口映射拒绝、镜像去重三场景、外部库不重复带镜像、manifest 登记、摘要、deploy.sh shim 生命周期跑真 bash：安装/幂等/不覆盖系统命令），打包冒烟（mysql8 + mysql_client + nacos 外部库）产出 883 MB 包，包内 compose/manifest/images.txt/.env/deploy.sh/uninstall.sh 逐项核对通过。

顺手修了一个用户当天就撞上的静态页缺陷：`packer.html` 在 `file://` 双击直开时 LOGO 全部退化成字母头像——11/06 前端把 logo 从内联改为外链 `<script src="logos.js">` 后，只有 `docs/`（Pages 部署目录）手工放了 logos.js，根目录一直缺这个文件，`build_webui.py` 也从不生成它（在线模式走 `/logos.js` 路由所以没暴露）。现在 build_webui 把 `packer_logos.js` 同步为根目录与 docs/ 两份 `logos.js` 并纳入 `--check` 校验，`test_docs_static_site_packer_html_sync` 加了根目录守护；顺带把过期的 `versions.js`/`docs\versions.js` 重建出来（双击页面的静态目录此前也没有 mysql_client 卡片），plugins/README 步骤 4 补上 build_webui 这一步。在线模式（python packer.py）实测 21 枚 LOGO、39 处引用全部正常加载。

## 2026-11-11 密码强度提示错一位

用户截图发现：Nacos 密码条上是「强」，下面提示却是「≥8 位, 建议 12 位以上…」；XXL-Job/Redis 只是「良好」，提示却写「符合推荐强度」。条与标签的打分（`pwStrength`）一直是对的，错的是提示行——`strRule(s)` 用 `[strRule1..strRule4][s]` 取文案，数组 0 起始而 s 取 1..4，整体错一位：良好(3)拿到 strRule4「符合推荐强度」，强(4)越界 undefined 又回退成 strRule1 的弱级建议。改成 `[s-1]` 并加注释说明。`test_ui_browser.py` 新增 `test_ui_password_strength_hint_matches_level`：切到第 4 步，对 强/良好/弱 三档真实 fill 输入，断言条标签、提示文案、标红三者同源一致；全套 13 个浏览器用例通过。

## 2026-11-06 发版 v1.4.0

从 10-15 到现在这一批改动一起发了 v1.4.0：契约化、前端重做、启动零依赖、几轮真机与浏览器走查。
在线演示站和 GitHub Release 同步更新，下面按时间倒序列出各轮做了什么。

## 2026-11-06 浏览器走查

拿 Playwright 开着系统 Edge 把 5 步向导从头点了一遍，连导入导出、各下拉框、两个抽屉、中英切换、深色和 800px 窄屏都过了一次，边点边记控制台报错和横向溢出。又揪出 5 个问题。

1. 英文界面里 Java 卡片还留着「按台分发」，物料抽屉把「Java 运行时包」翻成了半吊子的 `Java runtime包`。改成整行双语走 `trLabel()`，`IP未填` 顺手一起改。
2. 端口填 0 时报错是「端口 HTTP 端口 超出范围 1-65535」，label 自带「端口」又拼了一遍前缀。`validate.py` 三处去掉重复，中英文半边都改了。
3. 预览失败后只剩一条红字和一屏空白，空态卡片还写着「勾选组件后…」，可用户明明选了组件。现在空态按未选 / 已选待预览 / 上次预览失败三种情况给不同文案，红条加标题，「去修正配置」直接展开明细并跳到出问题的字段。
4. 点「+ 添加自定义端口」会先落一条双空行，没填就点预览直接 400，还甩一句 `{'host': '', 'container': ''}`。前端 `cleanExtraPorts()` 丢掉空行，后端 `validate_config()` 也跳过，CLI 配置同样受益。只填一半仍报错，但提示改成「宿主机 → 容器: 18090 → 」。
5. JDK 卡片的 `IP未填` 是硬编码，一并双语化。

另外确认几个不是 bug：首步「上一步」和末步「下一步」禁用、空选择时预览与打包禁用、首次预览没有历史时 diff 禁用、搜索按显示名过滤。

测试：浏览器用例 9 → 12，后端补 2 条，全套 105 passed / 1 skipped。复跑走查 0 报错、0 溢出、0 文案残留；带空端口行的配置也真打出了 155 MB 的包，sha256、包内契约和 4 个 sh 的语法都过了。

## 2026-11-06 本机 Docker 改成只检测、给指引

之前讨论过要不要让工具自动装 Docker。把依赖点摊开看，目标服务器的 Docker 和 compose 一直都是 `deploy.sh` 从包里的静态二进制装的，打包机平时根本用不上；真正会用到本机 Docker 的只有两处：缺镜像时 `docker pull` 再 `save` 成离线 tar，以及可选的 `docker compose config` 校验。为这两件事去提权装 Docker 不划算，最后定了方案 A：只读探测加可复制的安装命令，工具自己不动系统。

后端 `packerlib/web.py` 加了 `env_probe()` 和 `/api/env`，只跑 `--version` / `compose version` / `info`，每条命令带超时，失败就当不可用。前端加了 `<dialog id="dockerHelp">`，写清楚为什么需要、检测结果，按 Windows / Linux / macOS 给命令和官方文档链接（当前平台展开，其余折叠），按钮是重新检测 / 取消 / 跳过并继续 / 本次不再提示（会话级，取消勾选即可撤销）。只有点「开始打包」且预览结果确实需要本机 Docker 时才弹；预览页放个静态入口。不需要 Docker、守护进程已就绪、静态演示模式这几种情况连探测请求都不发。

弹窗是照着截图一点点调出来的。视图测试里抓到 3 个布局问题：全局样式把 `<dialog>` 的 margin 清成 0，弹窗贴在左上角（补 `margin:auto`）；底部声明和勾选项被埋在整块滚动区下面（改成只让平台列表滚动）；macOS 那栏要滚才看得见（改成当前平台展开、其余折叠）。顺手修了静音没法撤销、守护进程正常时仍显示「未运行」、深色弹窗正文偏暗。

测试：浏览器用例 6 → 9，全套 100 passed / 1 skipped。真实 `/api/env` 与 `/api/catalog`、`file://` 静态演示、155 MB 小包都验过。README 补了「关于本机 Docker」，顺手删掉上一轮留下的本机专属路径 `E:\dev\Python313\python.exe`。

## 2026-11-05 启动脚本去本机化，K8s 卡片去重

`start-packer.bat` 之前写死了本机解释器路径，换台电脑就废了。现在改成纯探测：`PY_EXE` → PATH 里的 `python`/`python3` → `py -3` → 常见安装目录，找不到给通用安装提示；加 `PACKER_NO_PAUSE` 方便 CI。调试时还发现旧版的探测循环其实从没生效过：`for /f` 里带引号的 exe 路径加带引号的 `-c` 参数会被 cmd 解析错，以前全靠首选路径直接命中才没露馅。现在让候选执行 `sys.exit(42)`，用退出码判断，Store 那个静默 stub 返回 0 就被跳过。README 写清楚 `python packer.py` 才是跨平台主入口，bat 只是兜底；上一轮调本机 PATH 只是修这一台机器。

K8s 卡片上「缺料会在打包时补齐」说了三遍：版本行的徽章、卡内蓝色信息条、卡片下方 hint。现在 `warnline` 只留给 ARM64 这种真要人改配置的阻断，缺料由徽章写缺什么、hint 写怎么补、明细面板给细节；浏览器测试加了「同一条缺料信息只出现一次」的断言。

跨机器模拟 4/4：bat 无硬编码路径、受控 PATH 下靠探测起服务、没 Python 时明确报错、干净解释器直接 `python packer.py` 起服务。全套 96 passed / 1 skipped。

## 2026-11-05 「清空选择」和 K8s 的假告警

用户说「清空选择」要点一下中间件才出现。查下来根本不是要先选中：页面一打开就默认全选了 19 项，但 `init()` 先渲染分类 chips，`restoreLocal()` 之后才填充默认选择，而且只调了 `renderDynamic()`，chips 没重绘，按钮按 `selected=0` 生成。现在默认全选后显式 `renderSvcChips()`，按钮始终占着位置，没勾选时是禁用态，工具栏不再跳变。

选 K8s 报「1 处问题」却找不到问题在哪：`collectReadiness()` 把「物料未就绪」和「真要人改的配置」混在一起，步骤条一律染红，底部却写「可以打包」，点一下还只把整个大分区闪 1.5 秒。按用户说的，缺料在打包时会自动下载，不该算问题。现在分三级：阻断（红，物料/端口/密码）、提醒（黄，未分配控制面、缺服务器池这类）、信息（蓝，打包时自动补齐的缺料，不进计数也不染红）。步骤徽标区分问题和提醒，hover 能看具体条目；点 chip 或徽标弹出常驻明细，每条能定位，K8s 缺料徽章用蓝环高亮，不再套红色闪烁。

另一条是 Windows 上的复盘：用户级 PATH 里 `WindowsApps` 排在真实 Python 前面，新开 cmd 的 `python` 命中 0 字节的 Store 别名，静默退出，所以「敲完命令立刻回提示符」而 bat 能用。把真实 Python 目录前置到用户 PATH 即可，重开终端生效，README 补了排查步骤。

浏览器用例 4 → 6，全套 96 passed / 1 skipped；模拟新 PATH 后真起服务 `/api/catalog` 返回 200。

## 2026-11-05 `python packer.py` 起不来的真因

README 写着「纯标准库，无需装依赖」，代码却在 `validate.py` 里用 `yaml.safe_load` 校验 K8s CNI values，`compose.py` 和 `cluster.py` 还各挂一个完全没用到的 `import yaml`。三个顶层 import 让没装 PyYAML 的解释器在导入阶段就崩，命令行窗口一闪而过什么都看不见。之前一直没暴露，是因为测试都用装了 PyYAML 的解释器。另一个独立诱因是 Windows 的 `python` 可能指向 Store 别名占位符，不执行脚本、零输出直接返回。

修法是把依赖彻底去掉，而不是让人换个解释器。新增 `packerlib/yamlcompat.py` 作为唯一 YAML 入口：装了 PyYAML 就走严格解析，没装就降级到内置的 YAML 子集解析器，只用来判断这段 values 是不是合法 mapping（嵌套 mapping / list / 引号 / 注释 / 块标量 / flow 集合都认）。两个死 import 删掉，`validate.py` 统一调 `safe_load()`。`packer.py` 顶层对 `ImportError` 给双语可读提示，不再是裸 traceback。同时加了 `start-packer.bat` 逐个探测解释器、跳过静默 stub，支持 `PY_EXE` 覆盖和参数转发。

新增 2 条回归（缺 PyYAML 时整条导入链可用、降级解析器接受合法 Helm values 且拒绝破损 YAML），全套 94 passed / 1 skipped。四个启动场景都真起服务并请求 `/api/catalog` 返回 200，包括用户原本那条 `python packer.py --no-browser` 在默认 8765 端口。

## 2026-11-05 包内契约、前端重做、工程化

这轮改动最大。以前「哪些配置能覆盖」「部署了什么版本」这些约定散在文件头标记、注释和几份脚本里，靠人记，接连出了几个「声明与实现不一致」的 bug。现在收拢到 `packerlib/contract.py` 的同一份 dict：扩展已有的 `manifest.json`（加 `schema_version` 和 `contract`），字段含服务/端口/密码带盐指纹/镜像 sha256/配置三态策略/配置 sha256/部署与备份目录/可 diff 的规范化行；`gen_contract_sh()` 把同一份数据投影成 `manifest.sh` 末尾可 source 的 `CONTRACT_LINES` 和 `CONF_POLICY` —— 服务器只有 bash，没 python3 也没 jq。没另起 `bundle.json`，免得再多一份真相。导出的配置带 `schema_version: 1`，旧配置静默迁移，高版本拒绝。

`deploy.sh` 拿这份契约做三件事：启动时打印与上次部署的 +/- 变更清单和只读预检（磁盘/内存/SELinux/防火墙/时钟）；配置覆盖改查三态策略（overwrite / preserve / material，老包回退文件头判定）；报告加「本次配置变更」并产出《部署报告.json》。`--dry-run` 只预检不部署，基线只在正式部署成功后落盘。顺手堵了个安全口子：多机 `distribute.sh` 不再把 SSH 密码明文写进包，改由 `MW_SSH_PASSWORD` 注入或走免密。

前端 7 项：端口/密码页左侧粘性锚点加搜索折叠、底部状态条改成能点进阻塞字段的打包就绪度、预览代码块行号/按服务折叠/高亮/与上次 diff/三级提示、步骤条错误态与焦点管理、密码批量随机加规则说明和凭据导出、套件降成轻分组、深色模式和 `aria-live`，双语也开始往 `data-i18n` + `t()` 迁（旧词典仍兜底）。

工程化补了 `ROADMAP.md`、`tools/sync_pages.py`、17 条生成脚本 golden 基线、参数化真机 e2e 框架（默认只打印计划，不联网）。浏览器测试从 0 到 4 条，用系统 Edge 真启本地服务跑 5 步向导，当场抓到窄屏步骤条撑出 58px 横向溢出、深色模式下拉箭头被 `background` 简写重置成平铺、预览生成后空状态没隐藏三个视图问题。

全套 92 passed / 1 skipped；真实打包校验契约字段和 sha256 通过，golden 基线刷新到当前生成器产物。这轮没上真机，`--dry-run` 和契约 diff 由本地 bash harness 覆盖。

## 2026-11-05 全库通读复核，真机验证

把整个仓库通读了一遍，找出 5 处「注释这么说、代码那么干」的遗留问题，逐条修掉。

1. `restore.sh list` 永远列不出备份。`do_list` 把服务目录压成短名后用相对路径 `ls`/`du`/`date`，只要不在备份目录里执行就全部落空。改成全路径列 `*.sql.gz` / `*.archive`，过滤 `pre_restore_*`，脚本内兜底目录从 `/data/backup/mysql` 同步成 `/data/backup/db`。
2. `uninstall.sh` 和 `backup.sh` 锁的不是同一个文件。卸载脚本没 source `backup.conf`，`BACKUP_DIR` 恒空，锁落在部署目录里，并发保护形同虚设。现在以 `backup.conf` 为准，读不到才回退。
3. 重部署会冲掉手工改过的配置。原来只要目标文件头有「由打包器生成」就 `cp -f`，跟 `redis.conf` / `index.html` 里「只补齐不覆盖」的承诺对着干。改成按新包内文件头判定：声明可覆盖且目标仍带生成标记才更新，其余保留并把新包默认配置另存 `<文件名>.packer-new`。`nginx/html/index.html` 藏在子目录里，原来走整目录 `cp -a` 绕过了判定，也改成逐文件同步。
4. 部署报告残留 `__NODE_IP__`。多机 Kafka 摘要改成逐个列节点真实 SASL 地址，`manifest.py` 主库兜底改 `__IP__`，`deploy.sh` 的报告和终端摘要都加了 `__NODE_IP__` 兼容替换，老包和第三方插件也能兜住。
5. 首次恢复提示了一个并不存在的安全备份文件。这个真机删库恢复时才撞见：目标库原先不存在、跳过恢复前安全备份，末尾却仍打印 `pre_restore_*.sql.gz` 文件名。MySQL/PostgreSQL/MongoDB 三处统一改成 `-f "$PRE"` 判定后才提示，否则明说本次没生成。

`plugins/README.md` 和 `_template.py` 补了 `conf_files` 钩子、`ctx["bash_quote"]`、配置覆盖标记这些约定。`pytest` / `PyYAML` 装到 E 盘解释器，新增 8 条回归（3 条真跑 bash），全套 84 passed / 1 skipped；交付包 `dist/smoke1105-x86-20261105-1023-offline.tar.gz`（426 MB）包内 8 项断言和 sha256 都过了。

真机用隔离目录和独立端口跑通部署，没碰原有 `/data/backup` 和 Docker 配置。单机包连跑三次 `deploy.sh` 都 EXIT=0、健康实测全过；从 `/` 执行 `restore.sh list` 能列备份，删库恢复后 2 行数据回来了；`uninstall.sh` 的锁落在 `backup.conf` 指定目录，cron 清干净，原有 postgres 容器没动；重部署 13 项配置覆盖断言全过。多机 Kafka 摘要在真机 bash 4.2 上 6 项断言通过；MySQL 主从免密分发成功，复制线程 Yes、延迟 0、数据同步、`super_read_only=1`。测完把测试目录、加载的镜像、crontab、`daemon.json.packer` 都还原了。

## 2026-11-02（节点脚本模板化重构 + 备份变量注入修复）

- **重构: 节点安装/分发脚本模板化**: install-node.sh / distribute.sh / Java 安装段的
  bash 正文从 multinode.py 的 Python 内嵌字符串迁至 `templates/nodes/*.tpl`
  （@@KEY@@ 占位符——不与 bash 变量、printf 的 %、docker inspect 的 Go 模板 {{...}}
  冲突; 残留占位符打包时即报错, 不让坏脚本进包）。模板文件即交付文档, 可直接阅读与
  shellcheck。改造方法: AST 机械抽取模板原文 + 22 个脚本全分支基线逐字节比对,
  产物与旧实现完全一致（76 测试原样通过）; 旧实现快照存 backups/20261102-node-scripts-templating/。
- **fix: install-node.sh 备份变量未注入, 主库配置完 crontab 后以 unbound variable 中止**:
  backup_lines 算好后占位符遗漏从未进模板, 而 `set -u` 下脚本末尾 `mkdir -p "$BACKUP_DIR"`
  要求变量已定义——MySQL 主库节点启用定时备份时必崩（crontab 已写入、节点被标记失败）。
  现将 BACKUP_DIR/MYSQL_* 等变量注入脚本头部（与包内 backup.conf 同值）, 并补回归断言。
- install-node.sh 模板内 POST_SQL 鉴权等待块缩进与全脚本对齐（原粘贴遗留 4 空格缩进,
  仅外观, 产物 diff 归一化空白后与基线一致）。
- **fix: install-node.sh 备份段在无 cron 系统上 set -e 裸退**: 节点未装 crontab 命令
  （minimal 系统常见）或 crontab 写入失败时, `(...) | crontab -` 无兜底直接 exit 1——
  且发生在 MySQL 已就绪、复制已配置之后, 无任何错误提示, 排查困难（本地 dind 容器
  实测踩坑）。现 warn 降级并打印手动 crontab 行, 不让已就绪的节点判死; 脚本新增 warn()
  函数。dind 实测同步验证: 多节点分发/主从复制(延迟 0)/镜像断点续 load 后损坏重置/
  幂等重跑/crontab 写入全通过; 随后真机复测(主库与主部署机同机 / 从库 SSH 密码分发): 全流程 EXIT=0, 主从复制秒级追平, crontab 成功写入, 幂等重跑通过。
- **fix: 节点备份 crontab 缺 # mw-backup 标记, 卸载后残留**: install-node.sh 的 CRON_LINE
  未带标记(主部署机 deploy.sh 带), uninstall.sh 按 `# mw-backup` 清理匹配不到节点行——
  真机卸载实测发现节点 crontab 残留一行; 现与 deploy.sh 同规补标记, 卸载可完整清理。

## 2026-10-15（真机部署时长基准测试 + 多机节点鉴权等待修复）

- **人工 vs 工具部署对照实测**(详见 docs/实测-部署时长与可复现性数据.md):
  单机 mysql8+redis 人工 30min/20步/3错 vs 工具 服务器侧 56s/4命令/0错(≈32倍);
  多机主从 人工 ≈60min/23步/4错 vs 工具 161s/3命令/0错(≈22倍), 从节点
  零登录, 复制 ≤10s 追平; 同配置连打 3 次产物逐字节一致, 卸载→重装报告仅时间戳
  一行之差, 幂等重跑全过。缺陷详档: docs/缺陷修复-真机基准测试两例.md。
- **fix: install-node.sh 补 MySQL 真实鉴权等待**: mysqladmin ping 健康检查在首启
  初始化临时 server 阶段误报 healthy, POST_SQL(建 repl 账号)撞初始化窗口必现
  Access denied, 多机主从复制建立失败; 现于 POST_SQL 前逐容器 SELECT 1 探活等待
  (与 deploy.sh wait_mysql_ready 同防护)。
- **fix: distribute.sh 本机节点免 SSH 彻底化**: 预检 is_local_ip 分支提前, 本机节点不再
  要求自身 SSH 免密(此前未配自免密的机器上本机节点会被误导性提示跳过); compose 检查/补装
  同步本地化——此前该段仍经 SSH 探测, 未配自免密时误报"缺少 compose/传输失败"且包内
  compose 二进制装不上, 现就地检查并拷至 ~/.local/bin(安装路径已带该 PATH 前缀)。
- **fix: /api/catalog 响应补发 java 字段**: 前端 Java 版本选择读 CATALOG.java.majors,
  后端响应缺该字段导致本地 UI 永远走硬编码 ['8','17','21'] 兜底——versions.json 增删
  majors 后静态演示站正确、本地真实环境反而不同步; 现与静态目录 versions.json 同源。
- **fix: packer.html 本地双击(file://)打开页面半瘫**: file:// 下浏览器拦截 fetch 同目录
  versions.json, loadCatalog 兜底分支自身抛异常致 init 中断——服务池/集群卡片空白、
  向导胶囊停在默认 80px。现改三级回退: API → versions.json(fetch) → versions.js
  (<script>, build 随包生成, file:// 下经典 script 不受 CORS 限制) → 空骨架兜底;
  build_webui.py 同步生成 versions.js(root+docs, 取材 docs/versions.json 插件合并目录),
  后端补 /versions.js 路由, 演示横幅措辞覆盖「本地双击」场景。

## 2026-10-14（kk 源码随仓库分发 + 打包机环境一键准备脚本）

- **KubeKey 源码收编入库 `third_party/kubekey/`**（上游 Apache-2.0，快照版本 v4.0.7-xc1，
  排除 bin/构建产物/日志后约 17MB）：克隆仓库即可构建 kk，不再依赖 `E:\project\kubekey`
  外部目录（历史目录仍可用 `KK_SRC` 环境变量指定）。
  开源合规：目录内保留上游 LICENSE，新增 `MODIFICATIONS.md` 声明全部改动
  （仅 4 个 YAML 角色文件的信创适配，无 Go 代码改动，符合 Apache-2.0 §4(b)）；
  项目级声明见 `docs/THIRD-PARTY.md`；README 目录结构/文档索引同步
- **kk 构建脚本指向库内源码**：`python prepare_cluster.py --kk-build` 生成的
  `build-kk.bat` 默认从 `third_party/kubekey` 构建（KK_SRC 可覆盖），源码缺失时给出
  库内路径提示
- **新增 `tools/setup-packer-env.sh` 打包机环境一键准备**（Linux 多发行版：
  Debian/Ubuntu/UOS/Deepin 与 RHEL/CentOS/Rocky/openEuler/kylin/anolis 等）——
  按需安装 Python3 / Docker Engine(get.docker.com, 国内可走阿里云镜像) /
  Go 1.25+ 官方 tarball(golang.google.cn + GOPROXY=goproxy.cn)，幂等可重跑，
  `--check` 盘点、`--cn` 国内源、`--only` 单装；Windows 打包机无需脚本(官方安装包)

## 2026-10-14（物料缓存命中展示 + 逐物料子进度条 + 中间件镜像自动补齐）

- **预览页新增「待下载物料」标签页**: 生成预览时即列出本次打包涉及的全部物料(集群控制端 kk/
  artifact、集群二进制、K8s 离线镜像包、私有仓库镜像 tar、CNI/存储 chart、Java 运行时、中间件
  镜像), 深底彩色行渲染——绿色 ✓ 已缓存 / 橙色高亮 ↓ 待下载一眼可辨; 待下载项直接展示下载源
  URL(带序号)并注明「按顺序逐源尝试, 失败自动换下一源(30 秒无速度判失败)」; 汇总「已缓存 N/M」。
  仅静态存在性检查不做网络探测, 预览速度不受影响。
- **物料行内换源(免改配置文件)**: 集群二进制(含 kube 三件套)与 chart 行带「换源」按钮, 展开编辑
  框直接改源列表(每行一个, 支持 http(s):// 与 GH/ 前缀, 按顺序尝试), 保存即写回 versions.json
  的 cluster.download_mirrors.component_sources / chart_sources(新增接口 /api/material_sources,
  校验 URL 协议白名单/条数/键名)并自动重新生成预览——源失效不再需要手工改配置文件。kube 三件套
  与 chart 源相应支持 versions.json 覆盖。
- **物料缓存命中展示**: 打包进度弹窗新增「已缓存 N/M」统计(绿色 chip, 悬浮显示命中名单)——
  warehouse 已有的物料(集群二进制/chart/registry 镜像 tar/k8s 镜像包/Java/中间件镜像)在收集阶段
  逐项打 ✓ 标记跳过下载, 命中明细直接可见; 统计从收集开始一直保留到打包完成(全缓存不触发收集时
  由主页物料清单兜底展示)。
- **进度三连修(实测反馈)**: ①预览「待下载物料」计数与打包实际拉取数不一致——镜像包缺失时
  预览只算 1 项, 打包却逐镜像拉取 11 个; 现在预览把缺失的 K8s 镜像包展开为逐镜像明细(并入
  同一分组不再单列 tar 行), 并用一次 docker image inspect 批量探测本地已有镜像(与打包时的
  跳过逻辑同口径; 部分缺失时 inspect 返回码为 1 属正常, 不误报「未能检测」; Docker 未运行时
  明细按待拉取计并注明)。②「拉取镜像 x/N」计数行此前在第一个镜像拉完才出现——补 0/N 起始
  事件(拉取与导出阶段各一), 待拉镜像逐个先入「排队待下载」队列, 拉哪个清哪个。③流光动画条
  卡顿——进度盒此前每 800ms 轮询整体重建 innerHTML, 动画元素反复重建归零; 改为结构不变时只
  更新数字/条宽(DOM 复用), bytes 条加 0.5s 宽度过渡, 动画连续顺滑。
- **全缓存分类也计入「已缓存 N/M」**: cache 模式下各收集器无条件调起(全缓存时只做文件检查
  零开销直返), 某分类完全命中仓库时照常发 plan/skip——修复「本轮只有镜像包缺失时, 已缓存的
  9 个二进制不显示、统计只剩 0/1」的问题。registry 镜像收集器按仓库类型(docker-registry)
  门控, 避免非该类型配置被连带下载; 顺带修复镜像包多版本收集时仅最后一个版本的返回值被计入。
- **速度双通道 + 物料就绪提示**: 修复拉取 docker 镜像期间左下角速度恒显示 0 的观感问题——
  此前速度只统计压缩阶段字节流。现在速度取「当前活跃通道」: 收集阶段=网络下载速率(bytes 型
  子进度增量, 约 8 秒滑动窗口), 压缩阶段=压缩字节流速率; docker pull 无字节回调、窗口无流量时
  明确显示「镜像拉取/处理中(无字节统计)」而非误导性的 0。物料收集转入压缩打包时弹一次
  「物料准备完毕, 开始压缩打包」提示(打包线程阶段文案同步, CLI 日志亦可见)。
- **取消即时生效 + 原子落盘**: 取消信号此前只在压缩打包阶段被检查, 下载/收集阶段完全不响应
  (点取消后 docker pull/文件下载继续跑数分钟); 现在取消钩子(abort_check=prog.check)穿透全部
  下载循环与 docker pull/save(可取消 Popen 轮询, 约 0.4s 内杀进程停止), 并根治两处会把取消
  吞成普通失败的 except(自动补料/中间件拉取的 except Exception; fetch_simple 的网络异常分支;
  prepare_java 换源循环)。落盘全部原子化(先写 .tmp 完整后改名): fetch_simple/fetch_parallel
  合并/OCI tar 合并/docker save —— 进程被杀只会留下不入物料库的 .tmp, 不再可能产生
  「截断但 >1MB 过检」的半截 kube 二进制/镜像 tar。
- **下载源可见 + 卡死快断 + 可自行换源**: curl 全部加停滞检测(30 秒速度 <1KB/s 判失败换
  下一源, 替代此前连接假死最长干等 30 分钟且零反馈); 正在尝试的源/源失败换源实时显示在
  进度状态行(src/srcfail 事件); 组件下载源支持 versions.json
  `cluster.download_mirrors.component_sources.<组件名>` 覆盖默认源(源失效自行改配置换源,
  下载失败提示附指引)。排查确认 crictl/helm 各源 HEAD 均 200——「一直下不了也无提示」实为
  传输假死 + 零反馈 + 取消无效三者的叠加, 由本条与上条共同根治。
- **物料状态全程追溯**: 收集过程四态可见——「· 排队待下载」(提前知道要下哪些)、「下载中」
  实时条、「↓ 已下载」常驻行(修复完成行立即消失导致看不出下载过什么的问题)、「✓ 已缓存」;
  标题行双 chip: 已缓存 N/M + 本次下载 N。prepare_cluster 事件协议扩展 pending/downloaded
  (事件名编码沿用, CLI 旧回调零兼容), Java/中间件镜像/集群物料全链路接入。
- **逐物料独立子进度条**: 打包器所有自动收集链路全部接上子进度: 集群二进制(字节)、chart(字节,
  fetch_simple 新增逐 MiB 回调)、k8s 镜像收集(个数: 拉取镜像 x/N + 导出镜像 tar x/N)、registry
  镜像(不确定进度动画条)、Java 运行时(字节, 曾完全无进度)、中间件镜像(个数 + 当前镜像动画条)。
  进度行按单位分流显示: MB / 个数 / 下载中…(dlc=个数、dli=不确定, 事件名编码, CLI 旧回调零兼容风险)。
- **中间件镜像缺失自动拉取(行为变更)**: 此前 warehouse 缺中间件镜像 tar 时打包直接报错拦截; 现在
  打包时自动 docker pull(国内源候选逐试 + retag 原生名) + docker save 落盘 warehouse(单镜像 save
  规避 Docker Desktop 流式 502), 拉取后仍缺才报错。validate.check_warehouse 移出 validate_config
  (打包器不再被缺物料直接拦截), /api/preview 改为警告提示; docker/compose 安装包仍需手工放置。
- **修复**: ensure_charts 混合缓存时命中项不发 skip 事件的怪癖(曾只在全缓存时发); 收集阶段状态
  文本不再污染阶段标签(file() 的「压缩打包」副作用改由新增 status() 承担); PackProgress 私有属性
  `_downloads` 直捅改为公开 API(download/download_done/downloads_reset)。
- 验证: pytest 71 passed 1 skipped(新增 test_progress.py; test_auto_download_wiring 扩展锁死
  plan/skip/dl/dlc/dli 事件映射; 新增备料层事件协议 + service 镜像三态测试) + build_webui 同步门禁。

## 2026-10-12（上线前全检修复 + 真机部署验证）

- **上线前全检**: 产品 / 安全 / QA 三视角并行审查(代码审查 + 安全审计 + 测试基线核查),
  修复全部 P0/P1 发现。产品结论: 代码达到可上线水平。
- **Web 打包器 API 三道闸(安全修复)**: ①写操作要求 `X-Packer-Token` 请求头(token 由页面
  注入, 浏览器跨站简单请求无法携带自定义头, 挡 drive-by CSRF); ②Host 头回环校验(挡
  DNS rebinding); ③写接口强制 `Content-Type: application/json`(纵深)。GET 页面不受影响。
- **部署脚本注入面根治(安全修复)**: deploy-cluster.sh 中用户可控值(数据目录等)弃用
  sed 占位符 / heredoc 直接展开, 改为 `printf %q` 注入脚本头变量(IMP_*), 引号逃逸
  即 RCE 的链路关闭; 配套校验器白名单加固(Linux 路径字符集、crontab 表达式、YAML
  文档标记)。
- **打包产物权限**: 集群配置(含凭据)在包内 0o600; BUNDLE_README 增加明文凭据警告。
- **测试门禁**: pytest conftest 增加 check() 断言钩子(有失败必 ERROR, 杜绝"记录了但
  没人看"的虚假绿灯); CI 跑全量测试 + 三个部署脚本 bash -n + shellcheck。
- **部署健壮性**: 打包自动补料(compose/registry 物料)接线修复; 镜像 save 失败路径
  清理残缺 tar; docker 引擎未就绪时自动拉起自愈; 节点 docker < 25 版本预检 fail-fast
  (离线镜像为 OCI 合并 tar, 旧引擎 load 不支持)。
- **真机验证**: 本地安全矩阵 curl 8/8(伪造 token/Host/Content-Type 全拒) + jsdom 全链路
  e2e 5/5(从真实 HTTP 服务取页面防假阳性) + 真实打包产物核验(690MB 包内权限/manifest);
  **真机部署验证**: deploy.sh 中间件九步
  全过、健康实测通过、密码替换正负验证全过(mysql/redis 对密码通过、错密码/无密码拒绝),
  测试后服务器恢复原状。

## 2026-10-10（docker CRI 离线支持 + 私有仓库账号密码/数据目录）

- **docker 运行时离线可用**: 去掉「docker 仅在线安装」限制。docker 静态二进制 tgz 与
  cri-dockerd 按 kk 缓存布局(binary_dir/docker|cri-dockerd/...)随包携带(版本对齐 kk 各
  minor 内置的 docker_version, 如 v1.28→28.5.2 / v1.30+→29.6.2), 部署脚本在无 docker
  节点预装(写 daemon.json: data-root 与 config 一致 + systemd unit)并以 `docker load`
  导入离线镜像; 离线模式 kk config 写 `cri.docker.daemon_policy: override`, kk 以同版本
  跳过重装并重写 daemon.json(带镜像加速器), 数据目录一致重启不丢镜像; artifact 模式 +
  docker 给出建议 cache 的告警。备料多源(阿里云/USTC/docker 官方静态包), 打包时按需
  自动下载(containerd 用户不会被连带 87MB 的 docker 包)。
- **私有镜像仓库账号密码**: 「私有镜像仓库」新增账号/密码(留空走 kk 默认 admin/Harbor12345,
  只填一个拒绝), 写入 kk config `image_registry.auth`, 由 kk 下发到仓库部署配置与各节点
  CRI 配置(containerd hosts.toml / docker certs.d)。
- **私有仓库数据目录**: docker-registry 类型新增数据目录(默认 kk 的
  /var/lib/docker-registry/data), 写入 `docker_registry.storage.filesystem.rootdir`;
  并修复 kk 原生 compose 不挂数据卷的缺陷——部署完成后自动把数据目录 bind 进
  docker-compose.yml 并重启仓库容器(幂等, 数据真正落盘到主机)。
- **私有仓库离线物料补齐**: docker-compose 二进制与 registry:2.8.3 镜像 tar(打包时
  docker pull+save 自动收集)随 kk 缓存携带, 修复离线部署私有仓库缺料问题。
- **UI**: 切换仓库类型即时显示/隐藏账号密码数据目录(修复选了类型表单不刷新); 双语
  README 同步。
- 验证: pytest 62 passed 1 skipped(新增 registry auth/rootdir、docker daemon_policy、
  manifest CLUSTER_CRI/DOCKER/REGISTRY 变量、deploy 脚本分支断言) + jsdom 全链路端到端。

## 2026-10-10（角色多选 + kube-proxy ipvs 模式）

- **集群角色分配支持多选**: 每节点由单选下拉改为「控制面 / 工作节点 / 镜像仓库」三个
  复选框, 同一台机器可兼任多角色(如控制面兼工作节点); 兼任控制面的节点在 kk Inventory
  中同时进入 kube_control_plane 与 kube_worker 组(kk 官方语义), 并提示默认 NoSchedule
  污点需手动去除才能调度业务 Pod; 兼容旧版单值配置。
- **kube-proxy 模式补齐 ipvs**: 下拉新增 `ipvs (大集群推荐, 需内核 IPVS 模块)`, 选中时
  打包告警提示节点需加载 ip_vs/ip_vs_rr/ip_vs_wrr/ip_vs_sh/nf_conntrack 模块(缺模块时
  kube-proxy 会静默回退 iptables); 写入 kk config `kube_proxy.mode: "ipvs"`。
- **修复**: 部署私有镜像仓库时校验器在角色解析前引用未定义的节点列表会直接报错
  (角色解析前移至镜像仓库校验之前)。
- 新增单测 test_cluster_multi_role_and_ipvs_proxy_mode + jsdom 全链路端到端验证
  (复选框→localStorage→/api/preview→Inventory 双组/config ipvs/双重告警); pytest 61 passed 1 skipped。

## 2026-10-10（Java 表单合并两行 + 角色分配间距收紧）

- **Java 运行时表单合并**: 「启用/版本」合为一行、「默认版本/Java 安装目录」合为一行
  (未启用时仅显示启用行); 标签 140px 对齐规范不变。
- **集群角色分配间距**: 双列网格中节点标签不再拉伸占满单元格, 紧贴自己的角色下拉框。

## 2026-10-10（角色分配双列 + 镜像加速归位 + Java 真机安装测试）

- **集群角色分配双列显示**: 节点角色下拉改为两列网格(与表单区同宽 780px), 每格
  「节点别名 · IP」左对齐 + 角色下拉 150px, 服务器多时更紧凑。
- **镜像加速归位**: 「镜像加速 (docker.io)」从证书/NTP 附近移到「containerd 版本覆盖」
  行的下一行(运行时/镜像相关字段聚拢), 相关提示文案同步更新。
- **Java 运行时真机安装测试通过**: 用打包管线生成纯 Java 节点安装脚本 + 真实 Temurin
  物料, 在容器环境实测两轮:
  - 单版本 jdk17: sha256 校验 → 解压 `/data/java/jdk17` → `java -version`
    (Temurin-17.0.20.1+1) → `/etc/profile.d/java.sh` 写入 `JAVA_HOME=/data/java/jdk17`;
  - 多版本 jdk8+jdk17 共存: 两版本并行解压独立可运行(`1.8.0_504` / `17.0.20.1`),
    默认版本 JAVA_HOME 指向 jdk17;
  - 幂等重跑: 第二次执行识别已安装并跳过, 不重复解压。

## 2026-10-09（集群高级配置: 部署顺序重排 + 默认值注释模板 + 全 CNI values 覆盖）

- **高级配置字段按 kk 部署顺序重排**: 运行时/数据目录 → kubeadm 备份目录(置顶, 配置生成
  先于 etcd/kubelet 安装) → etcd → kubelet → CNI → DNS → 证书 → 镜像 → NTP → 存储 → 私有仓库。
- **默认值注释模板预填**: etcd 高级参数(9 个白名单参数+kk 默认值)、kubelet 扩展参数/扩展配置
  的输入框预填带中文注释的常用默认值(行首 `#` 不生效), 取消注释即生效; 后端校验跳过注释行。
- **CNI values 覆盖泛化到四种插件**: 此前无论选什么 CNI 高级配置恒显示「Calico values 覆盖」;
  现按所选 CNI 动态显示对应 values 模板(calico/cilium/flannel/kubeovn, 各插件覆盖内容独立保留),
  后端写 `cni.<type>.values` 透传 helm -f(kk v4 四种 CNI 角色均支持, 已核对上游 role tasks),
  注释-only 内容归一为空不写入 config, 非当前 CNI 的 values 忽略并告警。
- 新增测试 `test_cluster_cni_values_per_plugin_and_comments`(values 透传/注释跳过/非法 YAML 拒绝)。
- i18n: CNI values 行标签与提示词条、高级配置 summary 概要更新。

## 2026-10-09（K8s 集群配置全折叠化）

- **集群角色分配 / 集群基础配置改为可折叠**: 与集群高级配置、Java 运行时同款 `<details>`
  折叠样式(▸ 旋转箭头 + 圆角边框), 重渲染后保持展开状态。
- **状态徽章**: 角色分配折叠头显示当前分配概要(如「1 控制面 · 2 工作节点」, 未分配时置灰
  「未分配」); 基础配置折叠头显示「K8s 版本 · CNI」概要。
- 高级配置的展开状态保持逻辑改按 `data-dtl` 标识区分(此前取首个 details, 多折叠块后失效)。
- Java 运行时块同步移至中间件底座卡片最底部(镜像加速器之后), 池联动保留。
- i18n: 新增「未分配」词条。

## 2026-10-09（目录命名区分 + 启用行对齐）

- **两个安装目录明确区分**: 「部署目录」标签改为「**中间件部署目录**」(提示:
  docker-compose 应用安装于此: compose / .env / 数据 / 日志 / 配置), Java 区块的「安装目录」
  改为「**Java 安装目录**」——中间件与 Java 各用各的目录, 不再混淆。
- **启用行对齐修复**: Java 启用行复选框标签补 `height:32px`(与右侧 32px 行高的行标签垂直
  居中对齐, 修复复选框文字偏高)。
- i18n: 新增 中间件部署目录/Java 安装目录/新提示 的英文词条; Java 提示词条同步最新文案。

## 2026-10-09（Java 运行时: 移入中间件底座卡片）

- **区块位置再调整**: Java 运行时折叠块从「部署服务器池」移入「中间件底座」卡片, 紧跟
  「目标服务器架构」选择之下——先选架构再配 Java 的顺序更自然(物料按架构准备); 卡片标题
  说明同步改为「Docker/Compose 与 Java 运行时离线安装」。
- 实现拆分: `renderPool` 只渲染服务器池, 新增 `renderJavaCard`(渲染 #javaBox)与
  `bindJavaEvents`(Java 事件); 服务器池增删/改名/改 IP 仍联动刷新 Java 部署目标标签;
  CSS 作用域 `#poolBox .jdetails/.jbadge/.kform` → `#javaBox`。
- 部署目标提示补充「从上方部署服务器池选择」; jsdom 端到端验证: 区块位置/启用表单/折叠
  状态保持/版本多选/池→Java 标签实时同步/localStorage 持久化全部通过, 无 JS 报错。

## 2026-10-09（Java 运行时: 第二轮反馈修正）

- **默认安装目录改为 `/data/java`**（原 `/usr/local/java`）: 前端默认值/兜底、validate 归一化、
  manifest 与多机节点脚本默认值、测试断言全链路同步; 已有自定义目录的配置不受影响。
- **Java 折叠框宽度自适应**: 去掉 `max-width:820px`, 灰框跟随卡片宽度铺满(与集群高级配置一致)。
- **架构切换可见反馈**: 切换 x86_64/ARM 后始终 toast 确认; 切到 ARM 时若自动取消了 K8s 集群
  (集群暂仅 x86_64)或 MySQL 5.7, 明确说明原因。经 jsdom 全页加载实测: arch 选择器绑定正常、
  切换生效、无 JS 报错——此前"不能选择"多为旧页面缓存/未感知 ARM 下集群自动取消所致, 请
  Ctrl+F5 强刷后重试。
- **物料仓库 Java 行按架构拆分**: 每个版本拆为 x86_64/aarch64 两行(原聚合为一行), 架构筛选
  可用, 状态逐架构准确; arm64 的 JDK 8/21 物料已下载补齐, 双架构 6 个包全部就绪。
- UI 提示补充: `/etc/profile 登录时自动加载 /etc/profile.d/*.sh`。

## 2026-10-09（新增: Java 运行时作为基础中间件）

- **Java 运行时(Temurin JDK 8/17/21, 双架构)作为基础中间件集成**, 非插件形式(不进 compose
  服务网格), 与 Docker 同层的宿主机运行时; 配置区块在「部署服务器池」卡片顶部: 启用开关 +
  版本多选 + 默认版本 + 部署目标(本机/每台服务器勾选), arm64 完整支持。
- **物料下载器 `prepare_java.py`**: Adoptium API 运行时解析各 major 最新 GA(文件名/sha256/
  链接), 下载走清华 TUNA → GitHub → GH 三镜像, 4 连接分段下载 + sha256 校验, 结果回填
  versions.json 的 `java.resolved` 供离线打包复用; `--check`/`--download` CLI; 打包时缺料
  自动补齐(与集群物料同模式)。
- **部署链路**: 包内顶层 `java/jdk<N>.tar.gz` 共享单份 + `jdk.sha256` 清单; deploy.sh 新增
  `install_java()`(【0.3/9】, 集群部署前执行): sha256 校验 → 解压 `/data/java/jdk<N>`
  (`--strip-components=1`, 幂等跳过已装) → 写 `/etc/profile.d/java.sh`(JAVA_HOME 指向默认
  版本) → `java -version` 实测; 多版本共存, 未勾选部署目标的主部署机自动跳过。
- **多机支持**: 服务器池按勾选分发(可勾纯 Java 节点——该节点无需 Docker); 纯 Java 节点生成
  精简 install-node.sh(不含容器段), 混合节点 Java 段置于 Docker 检查之前; distribute.sh 预检
  按节点类型条件化(docker 检查/仅 SSH), Java 物料随 tar 管道分发到节点。
- **校验与测试**: pytest 新增 5 个 Java 用例(归一化/多机节点计划/纯 Java 脚本/manifest 变量/
  目标豁免), 真实打包验证(java/ 产物结构 + manifest 变量 + 三版本 sha256 逐一致); 物料仓库
  页签新增「Java 运行时包」状态行(就绪/打包时下载); 演示站快照同步。
- **新依赖**: prepare_java.py 需打包机联网(仅首次), api.adoptium.net 获取元数据 + 清华/GitHub
  镜像下载; resolved 回填后离线打包不再需要外网。

## 2026-10-09（Java 运行时: 六点反馈修正）

- **区块位置**: Java 运行时折叠块移到「+ 添加服务器」按钮下方(不再在服务器池卡片顶部)。
- **自定义安装目录**: 新增 `install_dir` 配置(默认 `/data/java`), 表单可编辑, validate
  归一化(绝对路径/禁特殊字符), install 脚本与 manifest 全链路生效。
- **折叠样式对齐集群高级配置**: `<details>` 折叠 + ▸ 旋转箭头 + 状态徽章, 重渲染后保持展开
  状态; 表单字体统一为与集群/K8s 表单一致的 kform 规范。
- **部署目标标签实时同步**: 服务器输入框的 IP/别名变更时, Java 部署目标勾选行标签即时更新
  (oninput 直改文本, 不重渲染、不抢焦点), 与 K8s 角色标签同一事件链。
- **修复纯 Java 目标节点计划缺口**: 无任何多机拓扑时 `gen_nodes` 直接返回空, 勾选的服务器
  Java 目标被忽略; 现按 `targets` 是否含非 local 判断, 纯 Java 目标节点同样建计划并生成
  精简安装脚本(端到端验证: 计划/脚本变量/manifest 变量/bash -n 全通过)。
- UI 文案补充 Temurin 说明(Eclipse Temurin, Adoptium 发行版); pytest 59 passed 1 skipped,
  双冒烟 11+11 全绿, 演示站快照同步。

## 2026-10-09（代码复查: 六处小修复）

- **物料仓库「离线镜像包」行误显示就绪**：后端 catalog 接口把该键从布尔改为"已收集 CNI 名数组"
  后，物料仓库页签仍用 `!== false` 判定——空数组(尚未收集任何镜像包)会被当成"就绪"；现按数组
  长度判定，与集群卡片「缺料徽章」同口径（卡片侧 `clusterMaterialStatus()` 本就按 `includes(cni)`）。
- **部署形态切回单机时 kafka multihost 状态被错误覆盖**：重置块的 `else` 挂在了 redis 判断上，
  kafka 切回 single 会被重置成 mysql 形状（丢 count/brokers 结构，下游有兜底未产生坏产物）；
  改为 `else if` 三分支明确归位。
- **style.css 孤儿关键帧碎片清理**：`body::before` 环境光后残留的两个裸 `50%{...} 100%{...}`
  关键帧选择器（历史删除 @keyframes 只删了头尾），浏览器静默丢弃，已删除。
- **web.py CNI 段提取健壮化**：离线镜像包文件名 `k8s-<ver>-<cni>-amd64-images.tar` 的 CNI 段
  此前用 `split("-")[2]`（依赖 CNI 名无短横线，当前四个 CNI 均满足），改为剥固定前缀/后缀提取，
  未来新增含短横线的 CNI 名也不会切错；顺带修整该行被压缩成单行的书写异常。
- **nginx 整站反代 upstream 防御加固**：`mode=proxy` 的 `location /` 直接引用 `px_<n>` upstream，
  但 upstream 只在 `api_prefix` 非空时生成——现被 validate_config 兜住（proxy 模式强制
  `api_prefix="/"`），仅绕过校验直调才会生成坏配置；现 proxy 模式无条件生成 upstream。
- **打包 arcname 去版本硬编码**：docker/compose 安装包在包内的路径此前硬编码
  `docker-29.8.0.tgz`/`docker-compose-linux-<sub>`，与 versions.json 登记路径存在双份版本号；
  现从 catalog 路径取实际文件名（deploy.sh 本就按 `docker-*.tgz`/`docker-compose-linux-*`
  通配引用），未来升级版本只改 versions.json 一处。
- 测试：pytest 53 passed 1 skipped；真实打包冒烟 11 项 + 集群场景 11 项全绿；
  build_webui 同步校验通过。

## 2026-10-09（修复演示站主页截图 404）

- **docs/index.html 截图更新**：演示站（GitHub Pages，发布源为 `docs/` 目录）主页「界面一览」
  仍引用重制前的旧图 `images/ui-*.png`（已删除）导致全部 404；现更新为 11 张中文新截图
  `images/zh/ui-*.png`（与 README 界面导览/K8s 集群章节一一对应），并补充英文版 README_EN 链接。

## 2026-10-08（README 截图双语重制 + 补料分流 + 英文残留清零）

- **README 截图全面更新**：11 张界面截图按当前向导式界面重拍，中文 README 配中文界面截图
  (`docs/images/zh/`)、英文 README 配英文界面截图 (`docs/images/en/`)，移除旧版单页 UI 的过时截图。
- **补料入口分流**：「补料脚本」按钮的 K8s 提示改为只报当前所选集群版本(与集群卡片缺料徽章同源，
  复用 `clusterMaterialStatus()`)，不再罗列全部 11 个版本的下载命令；K8s 物料与中间件物料分开提示，
  `pull_missing_images.sh` 头部注明"仅中间件镜像物料, K8s 物料打包时自动补齐或用 prepare_cluster.py"。
- **英文模式残留清零**：反代表单(Static+API/Upload limit/Enable)、集群高级配置折叠区(kubelet 扩展、
  etcd 调优、Calico values 等占位符)、OS 依赖闭源提示、预览面板后端生成注释(compose/manifest/集群
  config 头部)、仓库弹窗、HA/连接账号等 disabled 输入值——共补 30+ 词条；两处硬编码中文输入值改为
  渲染时过词典；「清空选择」「完成」等遗漏词条补齐。
- **英文模式步骤胶囊错位修复**：词条替换会改变页签宽度，`gotoView` 延迟 350ms 按最终宽度重校胶囊，
  i18n MutationObserver 翻译落定后防抖重算，初始加载后同样重算——英文界面胶囊不再停留在错误页签上。

## 2026-10-08（英文翻译补全 + toast 堆叠淡出动画）

- **中英互译补全**：修复 `toast()`/`msg()` 只按 `zh|en` 管道分流、从不查英文词典的问题——
  英文模式下所有无 `|` 的动态提示(打包进度、读写分离开关、物料缺失、部署形态切换等)此前全是中文；
  `applyI18n` 对 title/placeholder 先切 `|` 半边再清残留中文(修「补料脚本」按钮 title 中英混排)；
  词典补齐 60+ 词条(K8s 物料三态行、服务器池表头、拓扑选项、步骤空态、镜像源说明、代理优化整句等)；
  英文模式全页扫描残留中文清零(仅语言切换按钮显示「中文」属预期)
- **多条 toast 堆叠淡出生硬**：此前上方提示消失瞬间，下方提示直接跳上来；
  现在淡出时高度/内边距同步收缩(300ms ease)并抵消 flex gap 残留，
  下方提示跟随平滑上移(rAF 采样 66 帧验证连续过渡)
- GitHub 仓库 About 补英文介绍(双语描述)并新增 topics(kubernetes/kubekey/air-gapped 等 15 个)

## 2026-10-08（物料仓库 K8s 独立页签）

- 「物料仓库」弹窗顶部新增两个页签：**中间件物料**（Docker/Compose 安装包 + 各中间件镜像，
  原「类型/架构」筛选只作用于这一页）与 **K8s 集群物料**（kk 二进制、各版本 artifact 产物/
  二进制缓存/离线镜像包、OS 依赖包，独立成页不再和中间件混在一张表里）；
  K8s 物料均为 amd64 且不分安装包/镜像，切到该页签时类型与架构筛选自动隐藏

## 2026-10-08（读写分离配置残留修复）

- 勾选过读写分离后，取消部署对应数据库（或把部署形态切回单机、切 arm64 架构）时，
  「端口与反代」里的读写分离端口组不再残留：开关与端口随服务取消一并清除，
  重新勾选也不带旧状态；恢复/导入一份带残留开关的旧配置同样自动对齐当前勾选。
  端口组渲染加了双保险——只有"该 MySQL 仍勾选且为主从形态"时才显示

## 2026-10-08（三条界面问题修复：端口标红/读写分离归属/待配置误报）

- 多机部署同端口不再标红：端口实时校验与打包校验同口径——多机的 MySQL 主从、Redis 哨兵
  各角色分布在不同机器，主/从/哨兵同端口合法（Kafka 多机节点组端口本就每台一致）；
  同机主从同端口仍会标红（那才是真冲突）
- 读写分离改为每个主从 MySQL 独立一个 ProxySQL 实例：同时部署 MySQL 5.7 与 8.0 时各自有
  独立开关并明确标注"只针对哪套主从"，独立入口/管理端口（8.0: 16033/16032，5.7: 16035/16034），
  配置不再混在同一对 hostgroup 里（旧版两套集群的读流量会互串）；顺带补上同机主从的
  读写分离支持（旧版会生成空 mysql_servers 的废配置）；旧配置（布尔开关/单实例端口键）
  自动迁移，单实例时容器名仍为 proxysql，部署布局不变
- 「账号与数据」tab 的"1 项待配置"误报修复：按实际勾选的应用逐项判断（旧版勾了 nacos/xxljob
  任一个就要求两个都初始化）；告警 Webhook 这类后端允许留空的项不再计入待配置
- 测试：pytest 53 passed 1 skipped（新增双实例隔离与同机主从读写分离用例、旧端口键迁移用例）；
  浏览器实测三场景通过

## 2026-10-08（重构后文档同步）

- 文档对齐 packer.py→packerlib/ 与 packer.html→webui/ 拆分：README 目录树把 packerlib
  14 个模块列全；README_EN.md 目录结构整段同步（packerlib/ / webui/ / build_webui.py +
  开发提示，顺带补上此前缺失的 prepare_cluster.py / deploy-cluster.sh / warehouse/cluster
  等 K8s 条目）；docs/k8s-README.md 与 docs/k8s-信创离线部署.md 中"逻辑都在 packer.py"
  的旧指向改为 packerlib/cluster.py 等。`python packer.py` 用法不变，无需改操作习惯

## 2026-10-08（集群高级配置折叠状态不再被联动重渲染重置）

- **修复**：勾选 K8s 集群后，展开「集群高级配置」折叠块，只要在别处切换选项（安装模式
  纯离线/在线、HA 类型、节点角色、一键填源、增删服务器等都会触发 `renderInfraTopology()`
  重建该区块），折叠块就被强制收起。现在重建前读取当前 `<details>` 的展开状态并原样
  继承，展开与否完全由用户控制（收起后重渲染也不会被强制展开）
- 浏览器实测：展开后切换安装模式/角色分配保持展开，手动收起后重渲染保持收起；
  pytest 52 passed 1 skipped

## 2026-10-08（packer 代码模块化拆分）

- **packer.py(4490 行)拆分为 packerlib/ 包(14 个功能模块)**：paths / util / catalog /
  validate / nacos_sql / compose / cluster / manifest / multinode / nginx_conf /
  progress / builder(打包主流程) / web / cli，按原分区注释按 AST 节点切分，跨模块依赖
  显式导入；packer.py 保留为**兼容薄壳**（`python packer.py` 各命令与
  `import packer` 用法不变，98 个顶层符号全量保留，`--dump-catalog` 输出与拆分前
  逐字节一致）
- 镜像 tar/补料脚本辅助函数（missing_materials / gen_pull_script / gen_retag_mirrors_sh
  等）从 web 段并入 builder 模块——本质是打包逻辑，同时消除 pack↔web 循环导入；
  模块改名 builder 避免与导出函数 `pack` 同名遮蔽；测试里 2 处 monkeypatch 相应
  改打实现模块（`packerlib.validate.check_warehouse` / `packerlib.builder.missing_materials`）
- **packer.html(2582 行)拆分为 webui/ 源文件 + build_webui.py 构建脚本**：
  template.html(结构, 231 行) / style.css(361 行) / app.js(1992 行)，构建产物与拆分前
  **逐字节一致**；packer.html 保持单文件交付形态（离线可直接打开），webui/ 是维护形态
  （改样式/脚本不用在 2500 行里翻找）
- **改 UI 流程**：改 `webui/` 源文件 → `python build_webui.py`（自动同步根目录
  packer.html 与 docs/ 副本）；新增防陈旧测试 `test_webui_sources_build_sync`
  （改了源忘构建会被 CI 拦下，已验证污染源文件时测试变红）
- 回归：pytest **52 passed**（新增 1 条）/ 冒烟打包 11 项 / 集群场景 11 项全绿；
  拆分前文件快照备份于 `backups/20261008-pre-split/`（本地留档，不入库）

## 2026-10-08（K8s 集群配置对齐 kk v4 + 多机同端口）

- **逐条对照 KubeKey v4 源码核查打包器生成的 config.yaml，修三处键位差异、补齐缺失能力**：
  - **etcd 数据目录键位修正（重要）**：v4 只读 `etcd.env.data_dir`（kk etcd 模板逐键消费
    `.etcd.env.*`），此前生成的顶层 `etcd.data_dir` 是旧版 kk 的键，v4 静默忽略 → 数据仍落
    `/var/lib/etcd` 而非自定义目录；已移入 `env` 并透出 etcd 调优 9 参数（心跳/选举/压缩保留/
    快照/后端配额/请求上限/max_snapshots/max_wals/log_level，白名单校验）
  - **kubelet 无需改**：`kubelet_args` 列表是 kk v1~v3 旧格式，v4 走 `kubelet.extra_args` map
    （kubeadm v1beta4 经 mapToNamedStringArgs 自动加 `--` 前缀），打包器现有生成即正确
  - **localpv 无需改**：v4 键就是 `storage_class.local.path`（`base_path` 是 kk v3 旧键）
- **控制面 HA 补 VIP 表单**（此前 kube-vip/haproxy 选了也无处填 VIP）：kube-vip 模式除
  `control_plane_endpoint.host` 外同步写入 `kube_vip.address`（空值会让静态 Pod 拿到空
  vip_address；kk 按该地址所在网段自动发现网卡并漂移 VIP）；haproxy 模式提示填域名或 127.0.0.2
- **证书与备份入口**：安装时续期开关（`kubernetes.certs.renew`）+ 续期 crontab（部署后写入
  主部署机 crontab 执行 `kk certs renew`，此链路原已存在仅缺 UI）+ kubeadm 配置带时间戳备份
  目录（`kubernetes.backup.kubeadm_config_dir`，kk post_install 每次部署自动备份，留空禁用）
- **CRI 运行时选择**：`cri.container_manager`（containerd 默认 / docker 仅在线安装——纯离线
  物料与预装流程只含 containerd，K8s ≥1.24 的 docker 由 kk 自动装 cri-dockerd）
- **CNI 扩展**：每节点 Pod 子网掩码 `cni.ipv4_mask_size`、Multi-CNI multus（含镜像 tag，
  离线镜像清单同步收集 `multus-cni`）、**Calico values 原样透传 helm**（`cni.calico.values`，
  v4 无独立 ipipMode/vxlanMode/mtu 键，靠 `-f` 自定义 values；YAML mapping 前置校验，非
  calico 自动忽略并告警）
- **DNS 覆盖**：CoreDNS/NodeLocalDNS 镜像 tag 与启停（`dns.*`；离线镜像清单同步用覆盖后的
  tag，关闭 nodelocaldns 时不再收集对应镜像）
- **多机主从允许主从同端口**：多机形态下从库/哨兵端口只存在于远端节点，放开与主库等端口的
  全局冲突校验（mysql8/mysql57/redis）；单机主从仍同机查重；kafka 多机节点组端口本就每台一致
- **kk-功能对照表重写**：NTP/存储/私有仓库/多CNI/kubelet/etcd 调优等十余项早已落地表单的
  能力从"暂未覆盖"移入"页面已有表单"，遗留项收敛为外部 etcd/双栈/HTTP 代理/BGP 等
- 回归：tests 51 passed 1 skipped（新增 etcd env/HA VIP/CRI+CNI+DNS/校验矩阵/多机同端口
  5 组用例）；docs/packer.html 已同步

## 2026-10-08（静态演示站同步机制 + 部署位置提醒）

- **修复多机部署从库端口输入框显示 undefined**：端口映射卡片追加的从库/哨兵端口定义
  缺 `default` 字段（mysql8_replica / mysql57_replica / redis_replica / redis_sentinel），
  首次渲染把 undefined 写进输入框；现与后端默认值对齐（13308/13309/16380/26379）。
  同时第一个端口标签由「MySQL 8.0 端口 / MySQL 5.7 端口 / Redis 端口」改为「主库端口」
  （中英双语），从库端口标签区分多机（每台从机）与同机语境；
  顺带补齐单机主从双从库的「从库2端口」（13310/13311）与单机哨兵的「从库端口」输入框
  （此前 UI 未渲染、只能用后端静默默认值）

- **修复 Pages demo 只显示最初 7 个应用**：docs/ 静态站此前是手工拷贝的陈旧副本
  （versions.json 只有内置 7 服务、packer.html 落后于纯离线/在线两模式产品化）。
  新增 `python packer.py --dump-catalog docs/versions.json` 一条命令导出合并服务目录
  （内置 + 13 个插件中间件共 20 个），docs/packer.html 直接同步根目录版本，
  静态退化逻辑补透传 cluster 字段（演示页恢复 K8s 集群卡片）；
  新增防陈旧测试 `test_docs_static_site_packer_html_sync` /
  `test_docs_versions_json_has_plugins`（新增插件忘记重新生成会被 CI 拦下）；
  plugins/README 上线步骤补第 4 步
- **部署位置提醒**：打包器界面（部署目录下方 + 部署服务器池）、README 中英版「服务器部署」
  章节、落地页 docs/index.html 均明确提示——**中间件默认部署在交付包所在服务器**
  （运行 deploy.sh 的机器），跨服务器部署需配置多机拓扑
- 清理 test_packer.py 尾部重复定义的 test_deploy_sh_retag_integration（heredoc 编辑遗留）

## 2026-10-01（多机部署真机首验 + 异常总账整合）

- **多机部署真机首验通过**：mysql8 + mysql57 双主从跨机（主部署机就地装双主库 +
  从节点 SSH 分发双从库），deploy.sh → distribute.sh → install-node.sh 全链路真机跑通；
  复制取证 IO/SQL 线程 Yes、延迟 0、主库写入端到端同步、从库 super_read_only 写保护、
  幂等重跑通过；kafka 集群(3/5 节点)与 redis 哨兵(3 节点)需更多物理节点，产物级由单测覆盖
- **多机链路修复 9 个缺陷**（tests/test_packer 30 项回归）：
  节点 MySQL 容器名/服务键按服务名生成（双 MySQL 同节点不再撞名）· 节点数据目录按服务名
  隔离（同节点双实例不再共用 datadir）· distribute.sh 节点包解到 $DEPLOY_DIR/nodes/<名>/
  子目录（主库节点为主部署机自身时不再覆盖主包 compose/.env）· 本机节点 is_local_ip
  就地安装（免 tar 环回传输的 file changed 失败）· deploy.sh 6 处 cp 同文件 -ef 守卫
  （包解进部署目录不再 set -e 中断）· 多机导表客户端镜像检查移入实际导表分支 ·
  自定义拓扑端口(mysql*_replica 等)不再被静默丢弃 · 从库初始化 SQL 幂等化
  （STOP+RESET 前缀，重跑不再 ERROR 3081）· 从库补 super_read_only（与单机主从行为一致）
- **文档整理**：docs/问题修复全记录.md 成为全项目唯一异常总账（68 条，《测试环境问题记录》
  并入为第四部分）；新增 docs/参考文献.md（全部参考过的文献/官方文档/开源社区索引）；
  README 新增「多机部署」章节与「文档索引」

## 2026-09-29

- **备份计划按数据库拆分**：MySQL / PostgreSQL / MongoDB 各自独立的启用开关、备份日、备份时间与保留份数,
  部署时写入三条独立 crontab; 生成预览与《部署报告》分别列出每库的备份计划
- **备份区按所选数据库动态展示**：勾选了哪些库就显示哪些引擎的说明(mysqldump / pg_dump -Fc / mongodump),
  顶部列出"备份对象"清单, 多选时明确提示"N 种数据库将同时纳入备份计划"; 默认备份目录改为 /data/backup/db(每库独立子目录)
- **分区序号动态重排**：隐藏的配置分区不再占号, 消除"账号密码 1 → 数据库备份 3"跳号问题
- **修复**：backup.sh 轮转函数在备份目录为空时因 `set -o pipefail` 误退出(ls 无匹配), 改用 find 实现
- **修复**：打包器所有 HTTP 响应补 `Cache-Control: no-store`, 根治浏览器缓存旧页面导致"新功能看不到"
- README 中英文档全部 7 张 UI 截图更新为当前版本(含 Alertmanager / Kafka 双形态 / 三库独立备份计划)

## 2026-09-28（晚间）

- **备份恢复扩展到 PostgreSQL / MongoDB**：backup.sh / restore.sh 支持三种引擎——
  MySQL(mysqldump --single-transaction)、PostgreSQL(pg_dump -Fc)、MongoDB(mongodump --archive --gzip),
  全部在容器内执行零宿主机依赖, 按库分文件、保留 N 份自动轮转; 恢复前自动生成安全备份(pre_restore_*), 支持 --yes 免交互
- **一键卸载 uninstall.sh**：停容器 → 清理备份 crontab → 默认保留全部数据与物料, `--purge-data` 才删数据目录
  (仅限部署目录内挂载点, 需二次确认输入 DELETE); 删除失败时如实告警不中断
- **Alertmanager 告警链路闭环**：新插件 prom/alertmanager v0.28.1(双架构), 告警 Webhook 地址可空可校验;
  选配后 Prometheus 自动生成抓取配置与告警规则并挂载, "指标监控套件 / 可观测全家桶"同步纳入
- **物料补齐一键化**：物料仓库抽屉新增"补料脚本"按钮——盘点双架构全部缺失物料并生成
  pull_missing_images.sh(docker pull 多镜像源回退 → crane 兜底, tar 自动落位)
- **工程质量**：新增 tests/test_packer.py(18 用例)与 tools/local_e2e_test.py(真实容器端到端:
  起栈 → 三库备份 → 毁数据 → 恢复校验 → 告警注入 → 卸载); GitHub Actions CI(pytest + bash 语法 + shellcheck + 打包冒烟)
- Toast 提示改为平滑消失动画; Kafka 版本号/镜像体积按部署形态动态显示(单节点 4.3.1 / 集群 3.7.0)

## 2026-09-28

- **全项目中英双语**：打包器顶栏新增 中/EN 一键切换(选择记忆在浏览器, 切换即时生效)；
  物料目录(versions.json)与全部 13 个插件的标签/端口/密码文案改为 `中文|English` 双语约定，
  打包校验提示、部署摘要、`.env` 注释按界面语言输出；CLI 新增 `--lang zh|en`；
  服务器端《部署报告》按打包时选择的语言输出中文或英文(manifest.sh 新增 DEPLOY_LANG)
- **Kafka 3 节点集群形态**：勾选 Kafka 后可在"部署形态"中切换单节点 / 3 节点集群——
  KRaft 组合模式(免 ZooKeeper)、SASL_PLAINTEXT 多用户鉴权(参照生产参考环境, bitnami/kafka 3.7.0 双架构)、
  容器网络内免鉴权(kafka-ui 自动连接 kafka1), 宿主机广播地址部署时自动改写为服务器真实 IP;
  物料检查/镜像打包/端口布局/部署摘要/健康实测全部按形态自动切换
- **增量升级**：重跑 deploy.sh 自动对比新旧编排并输出"将重建/新增/移除/保持"清单,
  未变更服务不重建, 移除的服务自动清理(--remove-orphans)
- **Kafka UI 多形态适配**：集群下自动连接 kafka1:9092
- Kafka / Elasticsearch 容器健康检查确认覆盖(此前 README 表述滞后, 实际已在 HEALTH_WAIT 清单中)

## 2026-09-23

- **修复 MySQL 健康检查误报**：探活改为"鉴权探活优先"——老机器首次启动初始化可能超过原 180 秒窗口导致误判不健康；
  compose `start_period` 放宽到 300s
- `my.cnf` 落盘权限强制 644（MySQL 会忽略全局可写的配置文件）

## 2026-09-21

- **MySQL 配置文件挂载**：`conf/<svc>/my.cnf → /etc/mysql/conf.d`，内置 `sql_mode` 严格模式声明（主库/从库各一份），
  修改 MySQL 参数不再需要进容器

## 2026-09-14 ~ 09-20（前端体验第七轮打磨）

- 配色改为蓝青渐变；"物料仓库 / 历史产物"收进顶栏侧滑抽屉，主界面更聚焦
- 步骤条改为胶囊容器 + 滑动指示动画；标签页内编号从 1 开始
- 液态玻璃（liquid glass）视觉重做
- 修复：物料/历史页空白、生成预览按钮消失、"下一步"不能正确跳到预览等问题
- HTTPS 证书上传按钮提高辨识度

## 2026-09-14

- **前端整页改版**：五步向导流程 + 部署形态独立卡片 + 全局紧凑化

## 2026-09-11

- **集群形态**：MySQL 主从复制（8.0 与 5.7 均支持，GTID 自动同步）、Redis 哨兵高可用（1 主 1 从 + 3 哨兵）
- 新增 **Kafka（KRaft 单节点）+ Kafka UI**；Kafka / Elasticsearch / Kibana / Kafka-UI 支持鉴权配置
- **观测三件套闭环**：Node Exporter（主机指标）+ Prometheus + Loki/Promtail（容器日志）+ Grafana 数据源/仪表盘自动预配
- Grafana 与 Elasticsearch 数据源联动；服务列表增加分类筛选
- 集群部署脚本在 WSL2 systemd 环境逐包真机验证

## 2026-09-10

- 新增 6 个中间件插件：**RabbitMQ / MongoDB / Prometheus / Grafana / Elasticsearch / Kibana**（全部双架构）
- GitHub Pages 演示站上线：<https://litianyanaa-pixel.github.io/middleware-offline-deploy/packer.html>

## 2026-09-10（首个版本）

- 本地 Web 打包器（纯 Python 标准库，端口 8765）+ 服务器端零交互幂等部署脚本
- 内置服务：NGINX / MySQL 5.7 / MySQL 8.0 / Redis / Nacos / XXL-Job / MinIO
- 特性：按需打包、镜像 tag 归一化、`/proc/net/tcp` 端口预检、健康实测三级降级、
  Nacos/XXL-Job 自动导库、定时备份 + 一键恢复、反向代理向导（HTTPS 证书随包分发）、部署报告自动生成
