let CATALOG = null;
const selected = new Set();
const state = { ports: {}, secrets: {}, db: {}, extra: {}, backup: null, proxies: [], nginxConfs: [], topology: { mysql8: 'single', mysql57: 'single', redis: 'single', kafka: 'single' }, svcFilter: 'all',
  service_versions: {},
  servers: [],
  java: { enabled: false, versions: ['17'], default: '17', install_dir: '/data/java', targets: ['local'] },
  cluster: { enabled: false, kube_version: '', mode: 'cache', cni_type: 'calico', proxy_mode: 'iptables',
             pod_cidr: '10.233.64.0/18', service_cidr: '10.233.0.0/18', timezone: 'Asia/Shanghai', os_distros: [], roles: {},
             ha_type: 'local', ha_vip: '', upgrade_to: '', k8s_image_registry: '',
             container_manager: 'containerd', ipv4_mask_size: 24, multi_cni: 'none', multi_cni_tag: '',
             calico_values: '', cilium_values: '', flannel_values: '', kubeovn_values: '',
             dns: { coredns_tag: '', nodelocaldns_enabled: true, nodelocaldns_tag: '' },
             certs_renew_cron: '', kubeadm_config_dir: '/etc/kubekey/backup/kubernetes' },
  mh: { kafka: { enabled:false, count:3, brokers:[null,null,null] },
        mysql8: { enabled:false, master:null, replicas:[null] },
        mysql57: { enabled:false, master:null, replicas:[null] },
        redis: { enabled:false, master:null, replicas:[null,null] } },
  replicas: { mysql8: 1, mysql57: 1 },
  features: {} };
const WEEK = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];
let previewData = { compose: "", env: "", manifest: "" };
let curTab = "compose";

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
/* 深拷贝: structuredClone 比 JSON 往返快数倍且支持更多类型, 旧浏览器回落 JSON */
const deepClone = obj => (typeof structuredClone === 'function' ? structuredClone(obj) : JSON.parse(JSON.stringify(obj)));
const FALLBACK_COLORS = { nginx:"#009639", mysql57:"#00758f", mysql8:"#00758f", redis:"#d82c20", nacos:"#1b6dc1", xxljob:"#7c3aed", minio:"#c72e49" };
/* ================= i18n 中英切换 ================= */
const LANG_KEY = 'packer-lang';
let LANG = 'zh';
try { LANG = localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'zh'; } catch(e){}
// 界面英文词典: 键为渲染后的中文文本(按长度降序做整词替换; 未命中回退中文)
const EN_DICT = {
  "中间件离线包打包器": "Offline Delivery Packer", "离线交付打包器": "Offline Delivery Packer",
  "本地选型 → 生成编排 → 按需打包 → 服务器零交互部署": "Select locally → generate compose → pack on demand → zero-touch deploy",
  "保存配置": "Save Config", "导入配置": "Import Config", "物料仓库": "Warehouse", "历史产物": "Artifacts",
  "基础设施": "Infrastructure", "选择中间件": "Select Middleware", "端口与反代": "Ports & Proxy",
  "账号与数据": "Accounts & Data", "预览打包": "Preview & Pack", "关闭 (Esc)": "Close (Esc)",
  "重新检查": "Re-check", "类型": "Type", "架构": "Arch", "全部": "All", "安装包": "Packages", "镜像": "Images",
  "中间件物料": "Middleware materials", "K8s 集群物料": "K8s cluster materials",
  "物料": "Item", "状态": "Status", "体积": "Size", "说明": "Notes", "文件": "File", "大小": "Size", "生成时间": "Generated at",
  "缺失项放入 wares/ 后重新检查": "Put missing items into wares/ then re-check",
  "补料脚本": "Pull script",
  "物料仓库无缺失, 无需补料": "No missing materials, nothing to pull",
  "补料脚本已下载: 放到仓库根目录执行 bash pull_missing_images.sh": "Pull script downloaded: run 'bash pull_missing_images.sh' at the repo root",
  "演示模式: 补料脚本需本地运行 packer.py 生成": "Demo: run packer.py locally to generate the pull script",
  "dist/ 目录 · 传输后可用 .sha256 校验完整性": "dist/ directory · verify with .sha256 after transfer",
  "暂无产物": "No artifacts yet",
  "compose 项目名与包名": "Compose project & bundle name", "项目名": "Project", "目标服务器架构": "Target server arch",
  "部署目录": "Deploy dir", "中间件部署目录": "Middleware deploy dir",
  "docker-compose 应用安装于此: compose / .env / 数据 / 日志 / 配置": "where docker-compose apps live: compose / .env / data / logs / config",
  "Docker 数据目录 data-root": "Docker data-root", "镜像加速器": "Registry mirrors",
  "https://... 每行一个": "https://... one per line", "一键填入实测可用源": "Fill verified mirrors",
  "compose / .env / 数据 / 日志 / 配置都在这里": "compose / .env / data / logs / config all live here",
  "一键勾选一组配套组件, 也可在下方单独增删": "One click for a curated suite; fine-tune below",
  "套件": "Suites", "可多选": "multi-select", "网关入口": "Gateway", "数据库": "Databases", "缓存与消息": "Cache & MQ",
  "微服务支撑": "Microservice", "对象存储": "Object storage", "可观测性": "Observability", "其他": "Other",
  "插件": "Plugins", "只打包勾选项": "Pack only selected",
  "端口映射": "Port Mapping", "外部访问端口(宿主机)": "Host port", "容器端口": "Container port",
  "箭头后为容器内端口; 支持追加自定义映射": "Right side is the container port; custom mappings supported",
  "添加自定义端口": "Add custom port", "自定义映射": "custom mapping", "默认映射": "default mapping", "未映射": "unmapped",
  "反向代理向导": "Reverse Proxy Wizard", "添加站点": "Add site", "删除站点": "Remove site",
  "域名": "Domain", "域名, 多个空格分隔; _ 为默认站点": "domains, space-separated; _ is the default site",
  "监听(容器端口)": "Listen (container port)", "静态": "Static", "整站反代": "Full proxy",
  "静态+接口": "Static+API", "上传限制": "Upload limit", "启用": "Enable",
  /* -- 集群高级配置折叠区与 OS 依赖提示 -- */
  "移除": "Remove",
  "节点直接联网下载; 国区自动 zone=cn 走国内源": "nodes download directly over the internet; in the China region zone=cn auto-uses domestic mirrors",
  "闭源/无公开容器镜像: 需自行在对应系统上提取依赖包并放入 ": "closed-source / no public image: extract the dependency packages on the matching OS yourself and place them under ",
  "kubelet 扩展参数": "kubelet extra args", "kubelet 扩展配置": "kubelet extra config",
  "每节点 Pod 子网掩码, 默认 24": "per-node Pod subnet mask, default 24",
  "每行一个: key=value (如 system-reserved=memory=300Mi)": "one per line: key=value (e.g. system-reserved=memory=300Mi)",
  "每行 key=value, 可选: heartbeat_interval / election_timeout / compaction_retention / snapshot_count / quota_backend_bytes / max_request_bytes / max_snapshots / max_wals / log_level": "one key=value per line, optional: heartbeat_interval / election_timeout / compaction_retention / snapshot_count / quota_backend_bytes / max_request_bytes / max_snapshots / max_wals / log_level",
  "KubeletConfiguration 追加字段 (YAML 缩进), 如 maxOpenFiles: 1000000": "KubeletConfiguration extra fields (YAML indent), e.g. maxOpenFiles: 1000000",
  "留空=禁用": "empty = disabled",
  "仅 CNI=calico 生效; 原样透传 helm -f, 可配置 ipipMode / vxlanMode / mtu 等, 如:\ninstallation:\n  calicoNetwork:\n    ipipMode: Always\n    vxlanMode: Never\n    mtu: 1440": "only for CNI=calico; passed through to helm -f as-is (ipipMode / vxlanMode / mtu etc.), e.g.:\ninstallation:\n  calicoNetwork:\n    ipipMode: Always\n    vxlanMode: Never\n    mtu: 1440",
  "运行时 / 数据目录 / kubeadm 备份 / etcd / kubelet / CNI 覆盖 / DNS / 证书 / 镜像 / NTP / 存储 / 私有仓库": "runtime / data dirs / kubeadm backup / etcd / kubelet / CNI override / DNS / certs / images / NTP / storage / private registry",
  /* -- 后端生成的编排文件注释/缺失提示(预览面板经 observer 翻译) -- */
  "# 由 packer.py 自动生成, 项目: ": "# auto-generated by packer.py, project: ",
  "# 手工修改后请自行承担与 .env/manifest.sh 不一致的风险": "# manual edits are at your own risk of diverging from .env/manifest.sh",
  "# 由 packer.py 自动生成 — deploy.sh 的全部决策来源, 服务器上请勿手改": "# auto-generated by packer.py — the single source of truth for deploy.sh; do not edit on the server",
  "# 由 packer.py 自动生成 (节点备份配置)": "# auto-generated by packer.py (node backup config)",
  "# 由 packer.py 自动生成 (多机节点: ": "# auto-generated by packer.py (multi-host node: ",
  "# 由 packer.py 自动生成 (权限600, 节点 ": "# auto-generated by packer.py (mode 600, node ",
  "# 由 packer.py 自动生成 — 节点 ": "# auto-generated by packer.py — node ",
  "集群物料缺失: ": "Cluster materials missing: ",
  "k8s 离线镜像包: ": "k8s offline image bundle: ",
  "(需 Docker Desktop 自动收集)": "(collected automatically by Docker Desktop)",
  "# 由 packer.py 生成, 勿手改; 变更请在打包页面修改后重新打包": "# generated by packer.py, do not edit; change settings in the packer UI and re-pack",
  "local (仅单控制面可用)": "local (single control plane only)",
  "local (单控制面)": "local (single control plane)",
  "前端目录": "Web root", "容器内绝对路径": "absolute path in container",
  "容器内绝对路径, html 挂载于 /usr/share/nginx/html": "absolute path in container; html mounted at /usr/share/nginx/html",
  "留空则不托管静态页": "empty = no static hosting", "单页应用(SPA)": "SPA",
  "刷新子路径时回退 index.html": "fallback to index.html on subpath refresh",
  "接口前缀": "API prefix", "后端地址": "Backend", "http://服务名:容器端口": "http://service:container-port",
  "留空不代理": "empty = no proxy", "整站所有路径转发到该服务": "forward all paths to this service",
  "转发时去掉前缀": "Strip prefix", "后端收到的路径不含前缀": "backend receives paths without the prefix",
  "真实IP还原": "Real IP", "前面有 CDN/负载均衡时勾选": "enable when behind CDN/LB", "可信代理网段": "Trusted proxies",
  "逗号或换行分隔; 只有这些来源的 XFF 头会被采信": "comma/newline separated; only these sources' XFF headers are trusted",
  "HTTP 跳转": "HTTP redirect", "80 端口 301 到 https": "301 port 80 to https",
  "HTTPS 证书": "HTTPS cert", "上传证书": "Upload cert", "证书文件": "Certificate", "证书": "Certificate",
  "fullchain.pem / .crt(含中间证书)": "fullchain.pem / .crt (with intermediate)",
  "私钥文件": "Private key", "私钥": "Private key", ".key(暂不支持加密私钥)": ".key (encrypted keys unsupported)",
  "挂载于容器 /etc/nginx/ssl。": "mounted at /etc/nginx/ssl in the container",
  "部署即配好 SSL": "SSL configured on deploy", "证书随包分发到 nginx/ssl/": "certs ship to nginx/ssl/",
  "生成的配置自动包含代理优化: upstream 长连接复用(keepalive) · 连接/读写超时 · 响应缓冲 · X-Real-IP / X-Forwarded-* 透传 · WebSocket 升级; gzip 与安全响应头已在 nginx.conf 全局开启。证书随包分发到 nginx/ssl/, 挂载于容器 /etc/nginx/ssl。": "generated config includes proxy tuning: upstream keepalive · connect/read/write timeouts · response buffering · X-Real-IP / X-Forwarded-* passthrough · WebSocket upgrade; gzip and security headers are on globally in nginx.conf. certs ship to nginx/ssl/, mounted at /etc/nginx/ssl in the container",
  "前缀改写示例: 随 输入实时更新": "prefix rewrite preview updates live", "示例: 浏览器请求": "Example: browser requests",
  "后端实际收到": "backend receives", "还原出的 IP 写入": "restored IP written to",
  "账号密码": "Accounts", "账号": "Username", "密码": "Password", "显示": "Show", "隐藏": "Hide", "随机": "Random",
  "弱": "Weak", "一般": "Fair", "良好": "Good", "强": "Strong",
  "数据库来源": "Database Source", "使用本次部署的 MySQL": "Use bundled MySQL", "使用外部数据库": "Use external database",
  "数据库地址": "DB host", "库名": "Database", "连接账号": "DB user",
  "建库建表 SQL 会在首次启动时自动导入": "schema SQL auto-imported on first start",
  "部署时先测连再建库建表(已存在则跳过)": "connectivity tested before import; existing schemas skipped",
  "Nacos / XXL-Job 的建库连库方式": "how Nacos / XXL-Job connect to their database",
  "MySQL 服务": "MySQL service", "使用哪个 MySQL": "Which MySQL", "root (自动使用 root 密码)": "root (uses root password)",
  "数据库备份": "Database Backup", "启用备份": "Enable backup", "部署时自动写入 crontab": "crontab written on deploy",
  "crontab + 容器内原生工具导出, 按库分文件压缩": "crontab + in-container native dump, per-DB compressed",
  "备份日": "Days", "工作日": "Weekdays", "每天": "Every day",
  "周一": "Mon", "周二": "Tue", "周三": "Wed", "周四": "Thu", "周五": "Fri", "周六": "Sat", "周日": "Sun",
  "备份时间": "Time", "每库保留份数": "Copies kept per DB", "备份目录(服务器)": "Backup dir (server)",
  "按库分文件 gzip": "one gzip per database",
  "每库一个 .sql.gz; 超出保留份数自动轮转删除": "one .sql.gz per DB; oldest rotated out beyond retention",
  "当前选择不需要账号密码 / 数据库配置。": "Current selection needs no accounts / database config.",
  "项待配置": " to configure", "已配置": "Configured",
  "Nacos 控制台密码为初始登记值": "Nacos console password is the initial value",
  "部署后请登录控制台改为自己要用的密码; .env 中该值仅作登记": "change it in the console after deploy; the .env value is for registration",
  "XXL-Job 控制台初始账号 admin": "XXL-Job console initial user admin",
  "初始密码即上面登记的 XXL-Job admin 密码(打包时按该值初始化 SQL)": "initial password is the XXL-Job admin password above (SQL initialized with it)",
  "预览 / 打包": "Preview / Pack", "生成预览": "Generate Preview", "开始打包": "Start Packing", "取消打包": "Cancel",
  "正在打包": "Packing", "复制当前内容": "Copy contents",
  "查看 docker-compose / .env / manifest 最终内容; 确认无误后": "inspect final docker-compose / .env / manifest; when confirmed",
  "服务器部署: 解压后进入目录执行  ./deploy.sh  (root; 多机节点自动分发, 未免密会提示输一次密码)": "Server deploy: extract, enter the dir and run  ./deploy.sh  (root; multi-host nodes auto-distributed, one-time password prompt if no SSH keys)",
  "服务器零手工配置": "zero manual config on the server", "幂等可重跑": "idempotent, safe to re-run",
  "产物大小": "Artifact size", "原始物料": "raw materials",
  "备份计划(crontab):": "backup plan (crontab):", "提示:": "Notes:", "将打包镜像:": "images to pack:",
  "预览已生成": "Preview ready", "打包完成": "Pack finished", "打包失败": "Pack failed",
  "打包已取消": "Pack cancelled", "已请求取消": "Cancellation requested",
  "已生成同名 .sha256 校验文件": "matching .sha256 generated",
  "与压缩包一起拷贝到服务器可在部署时自动校验完整性": "copy alongside the bundle; integrity auto-verified on deploy",
  "个镜像包": " image archive(s)",
  "Docker 静态二进制": "Docker static binary", "docker 安装包": "docker package",
  "docker-compose 插件": "docker-compose plugin", "compose v2 二进制": "compose v2 binary",
  "双架构": "dual-arch", "仅 x86": "x86 only", "缺": "missing", "缺失": "Missing", "就绪": "Ready",
  "物料状态已刷新": "Warehouse refreshed",
  "演示模式: 物料检查需本地运行 packer.py": "Demo: run packer.py locally for warehouse check",
  "静态演示版不支持该操作": "Not available in static demo — run python packer.py locally",
  "请在本地运行 python packer.py 体验完整功能": "run python packer.py locally for the full experience",
  "完整使用请克隆本仓库后本地运行": "clone this repo and run locally for full features",
  "静态演示模式: 物料状态需在本地运行 python packer.py 后查看": "Static demo: run python packer.py locally to see warehouse status",
  "静态演示模式: 打包功能需本地运行 packer.py": "Static demo: run packer.py locally to pack",
  "静态演示版": "Static demo",
  "已清空全部选择": "Selection cleared", "已移除 MySQL 5.7 (arm64 不支持)": "MySQL 5.7 removed (no arm64)",
  "基础平台": "Platform", "Kubernetes 集群": "Kubernetes cluster", "Kubernetes 集群参数": "Kubernetes cluster settings",
  "集群角色分配": "Cluster role assignment", "不参与": "Not used", "控制面": "Control plane",
  "集群基础配置": "Cluster basic settings", "集群高级配置": "Cluster advanced settings",
  "使用开源应用 kubekey 部署, 支持信创环境, 独立于中间件以外": "Deployed with open-source KubeKey; Xinchuang (domestic stack) ready; independent from the middleware",
  "⚠ 闭源/无公开镜像(麒麟/统信/阿里云)需自行提取放置, 详见 docs/k8s-信创离线部署.md": "⚠ closed-source (Kylin/UOS/Alibaba Cloud) packages must be extracted yourself, see docs/k8s-信创离线部署.md",
  "至少 1 台控制面; 主部署机必须是集群节点之一": "at least 1 control plane; the primary deploy machine must join the cluster",
  "附带目标版本 kube 三件套与 upgrade-cluster.sh, 打包时自动下载目标版本二进制": "bundles target-version kube binaries and upgrade-cluster.sh, auto-downloaded at pack time",
  "与 Docker 加速器同一批实测源; K8s 组件镜像在离线/zone=cn 模式下自动走集群内仓库或国内源": "same verified mirrors as Docker; K8s images go through the in-cluster registry or CN mirrors in offline/zone=cn mode",
  "镜像源前缀用于在线/镜像下载的仓库地址; 节点 containerd 侧的加速器即「镜像加速」一栏": "prefix for online/image download repos; node-side containerd mirrors are the 'Registry mirrors' row",
  "部署在分配了「镜像仓库」角色的节点; 多仓库节点自动 keepalived HA": "deployed on nodes with the 'registry' role; keepalived HA automatically with multiple registry nodes",
  "CRI 运行时": "Container runtime", "Pod 子网掩码": "Pod subnet mask",
  "docker 运行时仅支持在线安装(K8s ≥1.24 由 kk 自动装 cri-dockerd); 纯离线包只预装 containerd": "docker runtime is online-install only (kk auto-installs cri-dockerd for K8s ≥1.24); offline bundles preinstall containerd",
  "Multi-CNI": "Multi-CNI", "Multus 镜像 tag": "Multus image tag",
  "CNI values 覆盖 (calico)": "CNI values override (calico)",
  "CNI values 覆盖 (cilium)": "CNI values override (cilium)",
  "CNI values 覆盖 (flannel)": "CNI values override (flannel)",
  "CNI values 覆盖 (kubeovn)": "CNI values override (kubeovn)",
  "仅 CNI=calico 生效: kk 以 cni.calico.values 透传 helm -f; 全部注释=用默认 values; 切换 CNI 后各插件的覆盖内容各自保留": "only for CNI=calico: passed to helm -f via cni.calico.values; all commented = default values; each CNI keeps its own override when switching",
  "仅 CNI=cilium 生效: kk 以 cni.cilium.values 透传 helm -f; 全部注释=用默认 values; 切换 CNI 后各插件的覆盖内容各自保留": "only for CNI=cilium: passed to helm -f via cni.cilium.values; all commented = default values; each CNI keeps its own override when switching",
  "仅 CNI=flannel 生效: kk 以 cni.flannel.values 透传 helm -f; 全部注释=用默认 values; 切换 CNI 后各插件的覆盖内容各自保留": "only for CNI=flannel: passed to helm -f via cni.flannel.values; all commented = default values; each CNI keeps its own override when switching",
  "仅 CNI=kubeovn 生效: kk 以 cni.kubeovn.values 透传 helm -f; 全部注释=用默认 values; 切换 CNI 后各插件的覆盖内容各自保留": "only for CNI=kubeovn: passed to helm -f via cni.kubeovn.values; all commented = default values; each CNI keeps its own override when switching",
  "etcd 高级参数": "etcd advanced params", "kubeadm 备份目录": "kubeadm backup dir",
  "kubeadm-config 每次部署自动带时间戳备份到该目录(配置生成先于 etcd/kubelet 安装, 故按部署顺序置顶)": "kubeadm-config is timestamp-backed-up to this dir on every deploy (config is generated before etcd/kubelet install, hence placed first by deploy order)",
  "写入 config 的 etcd.env(data_dir 同); 取消一行注释即生效, 全部注释=用 kk 默认值": "written to etcd.env in the config (data_dir included); uncomment a line to apply, all commented = kk defaults",
  "扩展参数写入 kubeletArgs; 扩展配置追加至 KubeletConfiguration; 取消一行注释即生效": "extra args go to kubeletArgs; extra config appends to KubeletConfiguration; uncomment a line to apply",
  "containerd 静态构建": "containerd static build", "glibc < 2.35 老系统必选": "required on old distros (glibc < 2.35)",
  "CoreDNS 镜像 tag": "CoreDNS image tag",
  "NodeLocalDNS 镜像 tag, 可选": "NodeLocalDNS image tag (optional)",
  "证书续期 crontab": "Cert renewal crontab", "安装时证书续期": "Renew certs at install",
  "如 0 0 1 * * (每月 1 号零点续期); 留空=不启用": "e.g. 0 0 1 * * (renew at midnight on day 1 monthly); empty = disabled",
  "部署时执行一轮 kubeadm certs renew (默认开)": "run one round of kubeadm certs renew during deploy (on by default)",
  "crontab 在主部署机执行 kk certs renew 并自动重启控制面静态 Pod(日志 /var/log/kk-certs-renew.log); kk 侧安装续期由 kubernetes.certs.renew 控制": "the crontab runs kk certs renew on the primary deploy machine and restarts control-plane static pods (log: /var/log/kk-certs-renew.log); install-time renewal is controlled by kubernetes.certs.renew",
  "kube-vip VIP / 端点地址": "kube-vip VIP / endpoint address",
  "必填: 控制面同网段空闲 IP, 如 10.0.0.100": "required: a free IP in the control-plane subnet, e.g. 10.0.0.100",
  "必填: 如 lb.example.com 或 127.0.0.2": "required: e.g. lb.example.com or 127.0.0.2",
  "kube-vip 以静态 Pod 跑在控制面节点: VIP 须与节点同网段且未被占用, kk 自动选择网卡并漂移 VIP": "kube-vip runs as a static pod on control-plane nodes: the VIP must be free and in the same subnet; kk auto-picks the NIC and floats the VIP",
  "haproxy 静态 Pod 在每个节点本机转发 API(后端自动指向控制面节点); 端点地址写域名或 127.0.0.2 即可": "a haproxy static pod forwards the API on every node (backends auto-point to control planes); use a DNS name or 127.0.0.2 as the endpoint",
  "数据目录 / 运行时参数 / 镜像加速 / NTP / 存储 / 私有镜像仓库": "data dirs / runtime args / mirrors / NTP / storage / private registry",
  "containerd 2.x 依赖 glibc ≥ 2.35, 老系统请勾选静态构建或降级 1.7.x": "containerd 2.x needs glibc >= 2.35; use static build or 1.7.x on older distros",
  "开源发行版依赖包已内置": "packages for open-source distros are bundled",
  "静态构建 (glibc < 2.35 老系统必选)": "static build (required on glibc < 2.35)",
  "由 kk 设置节点 hostname (容器验证等特殊场景可关)": "let kk set node hostnames (disable for container-based validation)",
  "自定义时间同步 (默认关闭, 部署脚本只设时区)": "custom time sync (off by default; deploy script sets timezone only)",
  "安装方式": "Install mode", "控制面 HA": "Control-plane HA", "kube-proxy 模式": "kube-proxy mode",
  "CNI 插件": "CNI plugin", "升级包": "Upgrade bundle", "containerd 版本覆盖": "containerd version override",
  "containerd 运行时": "containerd runtime", "节点 hostname": "Node hostname", "K8s 镜像源前缀": "K8s image registry prefix",
  "镜像加速 (docker.io)": "Registry mirrors (docker.io)", "一键填入实测可用源": "Fill verified mirrors",
  "NTP 服务器": "NTP servers", "localpv 存储类": "localpv storage class", "NFS 存储类": "NFS storage class",
  "私有镜像仓库": "Private image registry", "不部署 (默认)": "None (default)", "启用 localpv 存储类": "Enable localpv storage class",
  "启用 NFS 存储类": "Enable NFS storage class", "设为默认": "Set as default",
  "containerd 数据目录": "containerd data dir", "docker 数据目录": "docker data dir",
  "etcd 数据目录": "etcd data dir", "kubelet 数据目录": "kubelet data dir", "kubelet max-pods": "kubelet max-pods",
  "每行一个: key=value (如 system-reserved=memory=300Mi)": "one per line: key=value (e.g. system-reserved=memory=300Mi)",
  "KubeletConfiguration 追加字段 (YAML 缩进), 如 maxOpenFiles: 1000000": "extra KubeletConfiguration fields (YAML indent), e.g. maxOpenFiles: 1000000",
  "每行一个 https://... , 写入节点 containerd": "one https://... per line, written to node containerd",
  "每行一台 NTP 服务器, 如 ntp.internal.corp": "one NTP server per line, e.g. ntp.internal.corp",
  "可选, 如 v1.7.27": "optional, e.g. v1.7.27", "如 hub.kubesphere.com.cn": "e.g. hub.kubesphere.com.cn",
  "NFS 服务器地址(必填)": "NFS server (required)", "导出路径": "export path", "HA VIP(可选)": "HA VIP (optional)",
  "artifact 产物 (离线含镜像, 推荐)": "artifact bundle (offline with images, recommended)",
  "二进制缓存 (离线)": "binary cache (offline)", "在线安装 (联网)": "online install (needs internet)",
  "纯离线 (二进制+镜像全本地)": "Fully offline (binaries + images local)",
  "镜像打包时按原生 tag 收集, 部署前导入节点本地 containerd, 全程不访问外网": "Images are collected with native tags at pack time and imported into node containerd before deploy; no internet access at all",
  "不生成 (默认)": "none (default)", "(推荐)": "(recommended)",
  "银河麒麟 V10": "Kylin V10", "统信 UOS 服务器版": "UOS Server", "Anolis OS (龙蜥)": "Anolis OS",
  "Alibaba Cloud Linux": "Alibaba Cloud Linux",
  "上一步": "Prev", "下一步": "Next",
  "基础设施与中间件 → 生成编排 → 按需打包 → 服务器零交互部署": "Infrastructure & middleware → orchestration → pack on demand → zero-touch server deploy",
  "中间件底座": "Middleware base", "Docker/Compose 离线安装, 为 Kubernetes 与中间件提供运行底座": "Docker/Compose & Java runtime offline install; the runtime base for Kubernetes and middleware",
  "Docker/Compose 与 Java 运行时离线安装, 为 Kubernetes 与中间件提供运行底座": "Docker/Compose & Java runtime offline install; the runtime base for Kubernetes and middleware",
  "K8s 集群与中间件多机部署的节点均从本池选择; SSH 密码仅保存在本打包器(不写入离线包), 服务器部署时未配免密会提示输入一次密码并自动转免密": "Both K8s and multi-host middleware nodes come from this pool; SSH passwords stay in this packer only (never bundled), and deploy.sh asks for the password once to set up passwordless SSH",
  "中间件默认部署在交付包所在服务器(运行 deploy.sh 的机器); 跨服务器部署请在中间件卡片配置多机拓扑": "Middleware deploys on the server hosting the bundle (the one running deploy.sh) by default; configure multi-host topology on the middleware cards to spread across servers",
  "已选 ": "Selected: ", "目标 ": "target ", "原始物料 ": "raw materials ", "打包后约为其": "packed ≈", "K8s 集群": "K8s cluster",
  "节点分发预览": "Node distribution", "集群 inventory": "Cluster inventory", "集群 config": "Cluster config",
  "待下载物料": "Materials to download", "集群控制端": "Cluster control", "集群二进制": "Cluster binaries",
  "K8s 离线镜像包": "K8s offline image bundle", "私有仓库镜像 tar": "Private registry image tar",
  "CNI/存储 chart": "CNI/storage charts", "Java 运行时": "Java runtime", "中间件镜像": "Middleware images",
  "工作节点": "Worker", "镜像仓库": "Image registry", "未分配": "Unassigned", "K8s 版本": "K8s version", "时区": "Timezone",
  "离线物料": "Offline materials", "OS 依赖包": "OS packages", "部署服务器池": "Server pool",
  "artifact 产物 (含镜像, 推荐)": "artifact bundle (with images, recommended)",
  "二进制缓存 (镜像走内网仓库)": "binary cache (images via intranet registry)",
  "iptables (旧内核安全)": "iptables (safe on old kernels)", "nftables (需内核≥5.13)": "nftables (kernel >= 5.13)",
  "ipvs (大集群推荐, 需内核 IPVS 模块)": "ipvs (large clusters; needs kernel IPVS modules)",
  "docker 运行时离线可用: 打包随 kk 缓存携带 docker 静态二进制与 cri-dockerd, 部署脚本在无 docker 节点预装并导入镜像(K8s ≥1.24 由 kk 自动装 cri-dockerd)": "docker runtime works offline: the bundle carries docker static binaries and cri-dockerd in the kk cache; the deploy script preinstalls them and imports images (kk installs cri-dockerd automatically for K8s >= 1.24)",
  "账号密码写入 kk 仓库部署配置并下发到各节点 CRI 配置(containerd hosts.toml / docker certs.d); 数据目录以 bind 挂载持久化到仓库节点主机": "Credentials go into the kk registry deployment and every node's CRI config (containerd hosts.toml / docker certs.d); the data dir is bind-mounted on the registry node for persistence",
  "角色可多选: 同一台机器可勾选控制面+工作节点; 镜像仓库角色: 部署私有镜像仓库时必需; etcd 默认堆叠在控制面": "Multiple roles allowed: a machine can be both control plane and worker; Registry role: required for a private registry; etcd is stacked on control planes by default",
  "containerd (默认)": "containerd (default)", "docker (离线包内置)": "docker (bundled for offline)",
  "none (默认)": "none (default)", "multus (Pod 多网卡)": "multus (multi-NIC pods)",
  "启用 NodeLocalDNS (默认开)": "Enable NodeLocalDNS (on by default)",
  "MySQL 5.7 不支持 arm64": "MySQL 5.7 has no arm64 image",
  "不支持 arm64, 已移除": "removed (no arm64 image)",
  "不支持 arm64": "has no arm64 image",
  "已恢复上次填写的配置": "Restored your last configuration",
  "配置已导出, 可用 python packer.py --config 直接打包": "Config exported; pack with python packer.py --config",
  "配置已导入": "Config imported", "导入失败:": "Import failed:",
  "已复制到剪贴板": "Copied to clipboard", "复制失败, 请手动选择复制": "Copy failed; select & copy manually",
  "已填入实测可用的镜像加速器": "Verified mirrors filled in", "已读取": "Loaded",
  "证书文件过大(>200KB), 请确认选对了文件": "cert/key over 200KB; check the file",
  "已改为使用外部数据库": "switched to external database",
  "单机模式": "standalone", "主从模式 (一主一从)": "master-replica (1+1)", "哨兵高可用": "Sentinel HA",
  "Kafka 单节点模式": "Kafka single-node mode", "Redis 单机模式": "Redis standalone mode",
  "Kafka 3 节点集群模式 (KRaft": "Kafka 3-node cluster mode (KRaft",
  "SASL_PLAINTEXT 多用户鉴权": "SASL_PLAINTEXT multi-user auth",
  "体积约为单节点的 3 倍)": "about 3x the single-node size)",
  "无 ZooKeeper)": "no ZooKeeper)", "3 哨兵)": "3 sentinels)",
  "单机": "Standalone", "主从复制 (一主一从 · GTID)": "Master-replica (1+1 · GTID)",
  "单节点 (KRaft)": "Single node (KRaft)", "3 节点集群 (KRaft": "3-node cluster (KRaft",
  "哨兵高可用 (主": "Sentinel HA (master",
  "集群: 3 broker 互为副本与仲裁 (KRaft 组合模式": "cluster: 3 brokers with replication & quorum (KRaft combined mode",
  "主库服务名仍为 mysql8 (Nacos/XXL-Job 照常连它)": "master service stays mysql8 (Nacos/XXL-Job still connect to it)",
  "主库服务名仍为 mysql57": "master service stays mysql57",
  "从库只读端口 13308 自动同步; 部署脚本自动配置复制关系": "replica read-only port 13308 auto-syncs; deploy script configures replication",
  "从库只读端口 13309 自动同步; 部署脚本按 5.7 语法 (CHANGE MASTER) 自动配置复制关系": "replica read-only port 13309 auto-syncs; deploy script configures replication using 5.7 syntax (CHANGE MASTER)",
  "哨兵: 从库端口 16380 只读; 应用侧使用 sentinel 协议 (redis-sentinel:26379, master 名称 mymaster) 实现故障自动切换":
    "Sentinel: replica port 16380 read-only; clients use sentinel protocol (redis-sentinel:26379, master name mymaster) for failover",
  "表名大小写不敏感 (lower_case_table_names=1)": "Case-insensitive table names (lower_case_table_names=1)",
  "库名/表名/列名比较不区分大小写; MySQL 8.0 该参数仅在首次初始化数据目录时生效, 已有数据的实例改此项会拒绝启动 (需清空数据目录重新部署), 请在首次部署前确定; 主从/多机节点自动统一生效":
    "Database/table/column names are compared case-insensitively; on MySQL 8.0 this only takes effect when the data directory is first initialized — an instance with existing data will refuse to start after changing it (requires wiping the data directory and redeploying); decide before the first deployment; master-replica/multi-host nodes apply it uniformly",
  "已开启表名大小写不敏感 (lower_case_table_names=1)": "Case-insensitive table names enabled (lower_case_table_names=1)",
  "已恢复表名大小写敏感 (lower_case_table_names=0)": "Case-sensitive table names restored (lower_case_table_names=0)",
  "Kafka 部署形态": "Kafka Topology", "MySQL 8.0 部署形态": "MySQL 8.0 Topology",
  "MySQL 5.7 部署形态": "MySQL 5.7 Topology", "Redis 部署形态": "Redis Topology",
  "3 节点集群 · SASL 端口": "3-node cluster · SASL port",
  "未选择组件": "No components selected", "端口不合法或冲突": "invalid or conflicting port",
  "也可接入 plugins/ 插件扩展": "extensible via plugins/",
  "部署时自动把广播地址改写为服务器 IP; 镜像改用 bitnami/kafka 3.7.0 (双架构": "advertised host rewritten to the server IP on deploy; image switched to bitnami/kafka 3.7.0 (dual-arch",
  "点击下方": "Click ", "步骤勾选组件": " to select components in the steps",
  /* -- 动态拼接提示的子串片段(整词替换按最长优先) -- */
  "当前是 ": "This is the ",
  "(GitHub Pages / 本地双击)": "(GitHub Pages / local double-click)",
  ": 界面与配置流程可完整体验; 打包/预览/物料检查需要后端, 完整使用请克隆本仓库后本地运行 ": ": the UI and config flow are fully usable; packing/preview/warehouse checks need the backend — clone this repo and run ",
  "。": ".",
  "K8s 物料: ": "K8s materials: ",
  "K8s 物料(": "K8s materials (", "): 所选版本物料已就绪": "): selected version ready", " — 打包时自动补齐": " — auto-prepared at pack time",
  "清空选择": "Clear selection",
  "完成": "Done",
  "只打包勾选项, 也可接入 plugins/ 插件扩展": "Pack only selected, extensible via plugins/",
  "禁止空格与 $ ` \" ' \\ ; | ; 部署后存于 .env (600)": "no spaces or $ ` \" ' \\ ; | ; stored in .env (600) after deploy",
  "crontab + 容器内原生工具导出, 按库分文件压缩|crontab + in-container native dump, per-DB compressed": "crontab + in-container native dump, per-DB compressed",
  " 二进制缓存: 点「开始打包」时自动下载, 或执行 ": " binary cache: auto-downloaded on \"Start Packing\", or run ",
  "kk 二进制 (信创补丁构建)": "kk binary (Xinchuang-patched build)", "kk 二进制": "kk binary",
  "artifact 产物": "artifact bundle",
  "部分二进制缓存": "some binary caches missing",
  "中间件物料: 无缺失, 无需补料脚本": "middleware materials: nothing missing, no top-up script needed",
  "中间件物料": "middleware materials",
  "中间件补料脚本已下载: 放到仓库根目录执行 ": "middleware top-up script downloaded: run ",
  "离线镜像包(k8s-": "offline image bundle (k8s-", ", 打包时自动收集)": ", collected at pack time)",
  "正在打包: ": "Packing: ", "已取消打包": "Packing cancelled", "响应解析失败": "Failed to parse response",
  "速度 ": "Speed ", " · 已用 ": " · elapsed ", " · 预计剩余 ": " · ETA ",
  " · 含 ": " · contains ", " 个镜像包": " image archive(s)", " · 插件": " · plugins",
  "演示": "Demo", "待配置": "pending", " 项": " item(s)",
  "已加载: ": "Loaded: ", "已加载": "Loaded",
  "已启用 ": "Enabled ", "已关闭 ": "Disabled ",
  " 主从的读写分离 (独立 ProxySQL 实例, 镜像需补料: proxysql/proxysql 2.6.6)": " master-replica read/write splitting (separate ProxySQL instance, extra image needed: proxysql/proxysql 2.6.6)",
  " 主从的读写分离": " master-replica read/write splitting",
  " 从库数量: ": " replica count: ", "Kafka 多机节点数: ": "Kafka multi-host broker count: ",
  "Kafka 控制器 (KRaft)": "Kafka controller (KRaft)", "Kafka SASL 对外": "Kafka SASL external",
  "读写分离 ProxySQL (": "read/write splitting ProxySQL (", "读写分离入口 (": "read/write splitting entry (",
  "角色分配": "role assignment", "中间件": "middleware",
  "同机部署: 所有容器运行在同一台服务器": "Same-host deploy: all containers run on one server",
  "多机部署: 请在服务器池中完成角色分配": "Multi-host deploy: assign node roles in the server pool first",
  "私钥未选择": "No private key selected", "证书未选择": "No certificate selected",
  "留空则用免密登录": "leave empty for passwordless SSH", "已勾选 + 主从形态": "selected + master-replica",
  "可选, 默认 v4.3.0": "optional, default v4.3.0",
  "可选, 默认跟随 kk 版本矩阵": "optional, defaults follow the kk version matrix",
  "如 ": "e.g. ",
  "服务器池为空, 请先在上方「部署服务器池」添加节点": "Server pool is empty; add nodes under \"Server pool\" above first",
  "从库只读 (GTID 自动同步), 复制关系由节点安装脚本自动建立; 主库 IP 自动写入 Nacos/XXL-Job 配置": "Replica read-only (GTID auto-sync); replication is set up by the node install script; master IP is auto-written into Nacos/XXL-Job config",
  ", 幂等可重跑": ", idempotent, safe to re-run",
  ", 从库只读端口 ": ", replica read-only port ",
  " 自动同步; 部署脚本自动配置复制关系": " auto-syncs; deploy script configures replication",
  "2026-09 实测可用; 腾讯云源仅内网, 阿里云个人源已被官方限制, 中科大/163/百度/docker-cn/chenby/hpcloud/dockerhub.icu/ckyl/dockerproxy 已停服或不可达": "verified 2026-09; Tencent Cloud mirror is intranet-only, Aliyun personal mirrors are officially restricted; USTC/163/Baidu/docker-cn/chenby/hpcloud/dockerhub.icu/ckyl/dockerproxy are down or unreachable",
  /* -- 物料仓库 K8s 行与缺料提示 -- */
  "缺料": "missing items", "缺失物料: ": "missing items: ",
  "二进制缓存": "binary cache", "离线镜像包": "offline image bundle",
  "可选": "optional", "打包时下载": "downloaded at pack time", "、": ", ",
  "打包可选; 构建: python prepare_cluster.py --artifact-export 后执行生成的 .bat": "optional to pack; build with python prepare_cluster.py --artifact-export, then run the generated .bat",
  "缺失不影响打包: 点「开始打包」时自动从国内源下载 (": "doesn't block packing: auto-downloaded from CN mirrors on \"Start Packing\" (",
  "纯离线模式必需: 打包时按原生 tag 自动收集 (docker pull+save), 或 ": "required for fully-offline mode: collected with native tags at pack time (docker pull+save), or ",
  "闭源/无公开镜像: 需自行提取放置 (可选, 不影响其他发行版)": "closed-source / no public image: extract and place it yourself (optional, other distros unaffected)",
  "缺失时「开始打包」自动下载或自备 (可选)": "auto-downloaded on \"Start Packing\" when missing, or bring your own (optional)",
  "物料缺失时打包自动补齐: 二进制走国内源下载, 离线镜像包用 Docker Desktop 收集(或 python prepare_cluster.py --images flannel), chart 走 GitHub 镜像源": "missing items are auto-fetched at pack time: binaries from CN mirrors, offline image bundles collected with Docker Desktop (or python prepare_cluster.py --images flannel), charts via a GitHub mirror",
  "运行 python prepare_cluster.py --download 补齐": "run python prepare_cluster.py --download to fetch",
  /* -- 服务器池 -- */
  "所有部署的节点清单 — K8s 集群与中间件多机部署从这里选择": "inventory of every node — both the K8s cluster and multi-host middleware pick their nodes here",
  "Java 运行时": "Java runtime",
  "启用": "Enable",
  "已启用: Java ": "enabled: Java ",
  "未启用": "off",
  "启用 Java 运行时 (随包离线分发)": "enable Java runtime (bundled offline)",
  "版本": "versions", "默认版本": "default", "部署目标": "deploy targets", "安装目录": "install dir", "Java 安装目录": "Java install dir",
  "本机 (运行 deploy.sh)": "this host (runs deploy.sh)", "IP未填": "IP empty",
  "各版本解压至 安装目录/jdk8、/jdk17…(多版本共存), 所选默认版本写入 JAVA_HOME(/etc/profile.d/java.sh, 登录时 /etc/profile 自动加载)": "each version extracts to <dir>/jdk8, /jdk17…(coexisting); the default one goes into JAVA_HOME (/etc/profile.d/java.sh, auto-loaded by /etc/profile at login)",
  "JDK 以 tar.gz 随包内置(Eclipse Temurin, Adoptium 发行版); 部署时先 sha256 校验再解压; 部署目标从上方「部署服务器池」选择, 多机按勾选分发(纯 Java 节点无需 Docker)": "JDK tar.gz bundled (Eclipse Temurin, the Adoptium distribution); sha256 verified before extraction; deploy targets pick from the server pool above, distributed per selection (Java-only nodes need no Docker)",
  "别名": "Alias", "SSH 用户": "SSH user", "SSH 密码": "SSH password",
  "(留空=免密)": "(empty = passwordless)", "服务器 IP (IPv4)": "Server IP (IPv4)",
  "端口": "Port", "+ 添加服务器": "+ Add server", "写入 daemon.json;": "written to daemon.json;",
  /* -- 集群卡片 / 拓扑 -- */
  "勾选上方 Kubernetes 集群卡片后, 这里会出现集群参数与角色分配(节点从上方「部署服务器池」选择)": "after enabling the Kubernetes cluster card above, cluster settings and role assignment appear here (nodes picked from the Server pool above)",
  "多机部署的节点在「基础平台」的部署服务器池中选择": "multi-host nodes are chosen from the Server pool under Platform",
  "主从复制 (GTID)": "master-replica (GTID)", "1 从库": "1 replica", "2 从库": "2 replicas",
  "同机部署": "same-host", "多机部署 (跨服务器)": "multi-host (across servers)",
  "哨兵高可用 (主 + 从 + 3 哨兵)": "Sentinel HA (master + replica + 3 sentinels)",
  "集群 (KRaft + SASL)": "cluster (KRaft + SASL)",
  "单节点 KRaft (无 ZooKeeper), SASL/SCRAM 鉴权, 密码在「账号与数据」中设置": "single-node KRaft (no ZooKeeper), SASL/SCRAM auth; password set under Accounts & Data",
  "(从服务器池中选择, 每台一角色)": "(pick from the server pool, one role per node)",
  "主库": "master",
  /* -- 步骤空态提示 -- */
  "请先在「选择中间件」步骤勾选组件, 这里会出现端口与反代配置。": "select components in the Select Middleware step first; port & proxy config appears here.",
  "勾选组件后, 点击下方「生成预览」查看 docker-compose / .env / manifest 最终内容; 确认无误后「开始打包」。": "select components first, then \"Generate Preview\" below inspects the final docker-compose / .env / manifest; \"Start Packing\" when confirmed.",
  "左侧宿主机端口, 箭头后为容器内端口; 支持追加自定义映射": "left side is the host port, right side the container port; custom mappings supported",
  "域名 / 前后端转发 / 真实IP / WebSocket, 自动生成 nginx 站点配置": "domains / proxying / real IP / WebSocket; nginx site configs generated automatically",
  "禁止空格与 $ ` \" ' \\ ; | ; 部署后存于 .env (600)": "no spaces or $ ` \" ' \\ ; | ; stored in .env (600) after deploy",
  "切换语言 / Switch language": "Switch language",
  "包含: ": "includes: ",
  "kube 三件套": "kube triad (kubeadm/kubelet/kubectl)",
  "容器内端口": "container port",
  "* XXL-Job 控制台初始账号 admin, 初始密码即上面登记的 XXL-Job admin 密码(打包时按该值初始化 SQL), 登录后请修改": "* XXL-Job console initial user admin; initial password is the XXL-Job admin password above (SQL initialized with it); change it after first login",
};
/* ================= 增量 UI 文案 (data-i18n / t()) =================
   值一律写成 "中文|English" 整行(两半各自完整, 半边内不出现竖线), 由 t(key) 取半边。
   同步并入 EN_DICT 作为 TreeWalker / MutationObserver 的兜底: 只并入 >=4 字的整词,
   避免 "无/行/组" 这类单字被当子串替换而破坏既有长词(如 "无缺失")。 */
const I18N = {
  stepReady:'就绪|Ready', stepConfigured:'已配置|Configured',
  stepProblems:'{n} 处问题|{n} issues', stepWarnings:'{n} 处提醒|{n} notices',
  rdPanelTitle:'本次检查明细 · 点击条目可定位|Readiness details · click an item to locate',
  rdPanelClose:'关闭|Close', rdBlocking:'阻断|Blocking', rdNotice:'提醒|Notice', rdAuto:'自动补齐|Auto',
  rdLocate:'定位|Locate', rdPanelEmpty:'这一步没有待处理项|Nothing to fix on this step',
  rd_info:'打包时自动补齐|Auto-collected on pack',
  k8sMatAuto:'K8s 物料将在打包时自动补齐: {a}|K8s materials auto-collected during packing: {a}',
  k8sMatReady:'✓ 物料就绪|✓ Materials ready',
  k8sMatMissing:'⟳ 打包时自动补齐: {a}|⟳ Auto-collected on pack: {a}',
  k8sMatTip:'打包时会自动下载这些物料, 不用管|Downloaded automatically when packing; nothing to do here',
  k8sArmBlock:'ARM64 暂未开放, 请切回 x86_64 打集群包|ARM64 not available yet; switch back to x86_64 for cluster bundles',
  statReady:'可以打包|Ready to pack', statBlocked:'打包受阻 · {n} 处|Blocked · {n} issues',
  statEmpty:'未选择组件|No components selected',
  rd_materials:'物料缺失|Materials missing', rd_ports:'端口冲突/非法|Port conflicts / invalid',
  rd_passwords:'弱密码/必填未填|Weak or empty passwords', rd_k8s:'K8s/多机告警|K8s / multi-host warnings',
  mtlDocker:'Docker 安装包 ({a})|Docker package ({a})',
  mtlCompose:'docker-compose 插件 ({a})|docker-compose plugin ({a})',
  mtlImage:'{a} 镜像|{a} image',
  k8sMatNotReady:'K8s 物料未就绪: {a}|K8s materials not ready: {a}',
  k8sNoCp:'K8s 未分配控制面节点|K8s: no control-plane node assigned',
  k8sNoNodes:'集群/多机部署缺少服务器池节点|Cluster/multi-host deploy needs server-pool nodes',
  dbNacos:'Nacos 数据库来源|Nacos database source',
  dbXxljob:'XXL-Job 数据库来源|XXL-Job database source',
  pwdHide:'隐藏|Hide',
  lfSearch:'搜索服务…|Search services…', lfExpand:'展开全部|Expand all',
  lfCollapse:'折叠全部|Collapse all', lfNoMatch:'无匹配服务|No matching service',
  lfNavLabel:'服务导航|Services',
  btnGenAll:'全部随机生成|Generate all', btnExportCreds:'导出凭据|Export credentials',
  pwdRules:'密码规则: 长度至少 6 位(建议 12 位以上并混合大小写/数字/符号); 允许字母、数字及 @ # % * + = _ . : / ~ -; 禁止空格、$、反引号、单双引号、反斜杠、分号、竖线等字符; 部署后以 600 权限存于 .env。|Password rules: at least 6 chars (12+ recommended, mixing upper/lowercase, digits and symbols); allowed: letters, digits and @ # % * + = _ . : / ~ -; forbidden: spaces, $, backticks, quotes, backslash, semicolon, pipe; stored in .env (mode 600) after deploy.',
  genAllDone:'已为全部账号生成随机密码/令牌|Random secrets generated for all accounts',
  exportCredsDone:'凭据已导出为 JSON 文件(未回显到页面)|Credentials exported to a JSON file (not shown on page)',
  strRule1:'≥8 位, 建议 12 位以上并混合大小写/数字/符号|8+ chars; 12+ with mixed case, digits and symbols recommended',
  strRule2:'再加长度或字符类别即可更强|add length or more character classes to strengthen',
  strRule3:'接近推荐强度|close to recommended strength',
  strRule4:'符合推荐强度|meets recommended strength',
  suiteTitle:'套件|Suites', suiteHint:'按场景挑好的一组, 下面的服务卡片可以随时加减|Common combos; add or remove individual services with the cards below',
  suiteSelectAll:'全选|Select all', suiteDeselect:'取消全选|Clear',
  btnDiff:'与上次预览 diff|Diff with last preview', diffBack:'返回预览|Back to preview',
  diffFirst:'首次预览, 暂无上次内容可对比|First preview; nothing to compare yet',
  diffNoMaterials:'物料清单不支持文本 diff|Materials list has no text diff',
  diffTitle:'与上次预览的行级差异 (当前 vs 上次)|Line diff vs last preview (current vs previous)',
  diffAdd:'新增|added', diffDel:'删除|removed',
  codeExpandAll:'展开全部服务|Expand all services', codeCollapseAll:'折叠全部服务|Collapse all services',
  codeLines:'行|lines', codeGroups:'组|groups', codeHeader:'文件头|Preamble',
  sumErrTitle:'错误 · 阻断|Errors · Blocking', sumWarnTitle:'警告 · 可继续|Warnings · Can continue',
  sumInfoTitle:'信息|Info', sumImages:'将打包镜像:|Images to pack:',
  sumBackup:'备份计划 (crontab):|Backup plan (crontab):',
  sumDeploy:'服务器部署: 解压后进入目录执行 ./deploy.sh (root; 多机包自动分发安装各节点, 未免密节点提示输一次密码)|Server deploy: extract, enter the dir and run ./deploy.sh (root; multi-host nodes are distributed automatically, one-time password prompt if no SSH keys)',
  sumNone:'无|None',
  sumPwdWeak:'弱密码|weak', sumPwdEmpty:'必填未填|empty', sumPwdIllegal:'含非法字符|illegal chars',
  jumpMaterials:'到「基础设施」查看物料仓库|Go to Infrastructure / Warehouse',
  step5NoSel:'请先到「选择中间件」步骤勾选组件, 再回来生成预览。|Select components in step 2 first, then come back to generate a preview.',
  step5Ready:'已选 {n} 项; 点击下方「生成预览」核对 docker-compose / .env / manifest, 确认无误后再「开始打包」。|{n} components selected. Click "Generate Preview" below to inspect the final docker-compose / .env / manifest, then "Start Packing" once confirmed.',
  step5Fail:'上次预览未通过: 请按上方红色提示修正配置, 再点「生成预览」重试。|Last preview failed. Fix the issue shown in the red notice above, then click "Generate Preview" again.',
  step5FixBtn:'去修正配置 ›|Go fix it ›',
  previewFailedPrefix:'预览未通过|Preview failed',
  dhTitle:'本机 Docker 未就绪|Docker is not ready on this machine',
  dhWhy:'本次打包有缺失镜像需要自动拉取并保存为离线 tar, 这一步要用到打包机上的 Docker。目标服务器的 Docker 已由离线包自动安装, 与本机无关。|This pack must pull missing images and save them as offline tars, which needs Docker on this machine. Docker on the target server is installed automatically from the bundle and is unrelated.',
  dhWhyShort:'本次打包会用到本机 Docker 补齐缺失镜像。|This pack needs local Docker to top up missing images.',
  dhHint:'查看安装指引|View setup guide',
  dhDetectLabel:'检测结果|Detection',
  dhNotFound:'未找到 docker 命令|docker command not found',
  dhNoDaemon:'已找到 Docker 命令, 但守护进程未运行|Docker CLI found, but the daemon is not reachable',
  dhDaemonOk:'守护进程已就绪|Daemon is reachable',
  dhNoCompose:'未检测到 compose 插件(仅影响可选校验)|compose plugin not detected (optional validation only)',
  dhVersion:'版本: {a}|Version: {a}', dhPath:'路径: {a}|Path: {a}',
  dhCurrent:'当前系统|This machine',
  dhPlatformTitle:'按你的系统选择安装方式|Install for your platform',
  dhCopy:'复制命令|Copy command', dhCopied:'已复制到剪贴板|Copied to clipboard',
  dhCopyFail:'复制失败, 请手动选择|Copy failed, select manually',
  dhDocs:'官方文档|Official docs',
  dhNote:'这里只给命令, 工具不会替你安装 Docker, 也不改系统设置。装完点「重新检测」; 跳过也能继续打包, 只是缺镜像自动补齐可能失败, 可以改用预置物料或补料脚本(crane 兜底, 不用 Docker)。|Commands only: this tool never installs Docker and does not change system settings. Click Recheck once installed. Skipping still packs, but missing images may not be fetched automatically; use pre-staged materials or the pull script (crane fallback) instead.',
  dhMute:'本次不再提示|Do not show again this session',
  dhRecheck:'重新检测|Recheck', dhCancel:'取消|Cancel',
  dhSkip:'跳过并继续|Skip and continue', dhClose:'关闭|Close',
  dhReady:'Docker 已就绪, 继续打包|Docker is ready, continuing',
  dhStillMissing:'Docker 仍未就绪|Docker is still not ready',
  btnOpenDist:'打开本地目录|Open folder',
  openDistDone:'已在文件管理器中打开 dist 目录|dist/ opened in your file manager',
  openDistFail:'打开目录失败|Failed to open folder',
  nginxConfHint:'新增子配置文件并粘贴 nginx 配置片段, 打包时写入 nginx/conf/<名称>.conf, 容器内挂载为 /etc/nginx/conf.d/<名称>.conf, 由主配置 include 后立即生效; 片段处于 http 上下文(server / upstream / location 等), stream/mail 块不适用; 服务器上手工改过的文件重新部署时不会被覆盖。|Add config files and paste nginx snippets; each lands in nginx/conf/<name>.conf (mounted as /etc/nginx/conf.d/<name>.conf) and is included at startup. Snippets live in the http context (server / upstream / location etc.); stream/mail blocks are not applicable. Hand-edited files on the server are preserved on redeploy.',
  nginxConfAdd:'新增子配置|Add sub-config',
  nginxConfNamePh:'名称(英文/数字/._-), 如 myapp|name (letters/digits/._-), e.g. myapp',
  nginxConfContentPh:'直接粘贴 nginx 配置片段, 如:\nserver {\n    listen 9000;\n    location /api/ {\n        proxy_pass http://nacos:8848;\n    }\n}\n|Paste an nginx snippet, e.g.:\nserver {\n    listen 9000;\n    location /api/ {\n        proxy_pass http://nacos:8848;\n    }\n}',
  nginxConfDel:'删除子配置|Delete config',
  btnTpl:'配置模板|Templates',
  tplTitle:'配置模板|Config templates',
  tplHint:'整套配置入库保存, 换机或复用交付方案时一键载入(含服务密码, 与导出配置同口径)|Saved configs live in the local database; load them on this or another machine (passwords included, same as config export)',
  tplNamePh:'模板名称, 如: 门户生产环境|template name, e.g. portal-prod',
  tplRemarkPh:'备注(可选)|remark (optional)',
  tplSave:'保存当前配置|Save current config',
  tplColName:'名称|Name', tplColRemark:'备注|Remark',
  tplColTime:'更新时间|Updated', tplColOps:'操作|Actions',
  tplEmpty:'暂无模板|No templates yet',
  tplNeedName:'请填写模板名称|Template name is required',
  tplSaved:'模板已保存|Template saved',
  tplLoad:'载入|Load', tplDelete:'删除|Delete',
  tplLoaded:'已载入模板, 配置已回填|Template applied',
  tplLoadFail:'模板载入失败|Failed to load template',
  tplDeleted:'模板已删除|Template deleted',
  tplDeleteArm:'确认删除?|Confirm delete?',
  histHint:'打包记录入库保存 · 传输后可用 .sha256 校验完整性|Pack history is stored in the local database · verify with .sha256 after transfer',
  histAll:'全部|All', histOk:'成功|OK', histFail:'失败|Failed', histRun:'进行中|Running',
  histQPh:'按产物名/项目名搜索|search by name/project',
  histRefresh:'刷新|Refresh',
  histColBundle:'产物|Bundle', histColArch:'架构|Arch', histColStatus:'状态|Status',
  histColSize:'体积|Size', histColDur:'耗时|Duration', histColTime:'生成时间|Created',
  histEmpty:'暂无产物|No bundles yet',
  histDel:'删除|Delete', histDelArm:'确认删除?|Confirm delete?',
  histDeleted:'记录已删除|Record deleted',
  histStOk:'打包成功|success', histStFail:'打包失败|failed', histStRun:'正在打包|running',
  histDetail:'详情|Detail',
  detTitle:'打包详情|Pack details',
  detCfgTitle:'配置快照(密码已脱敏)|Config snapshot (secrets masked)',
  detCfgEmpty:'此记录未存配置快照(旧版本记录或快照超限)|No config snapshot for this record',
  detMatTitle:'物料清单|Materials',
  detColSvc:'归属|Owner', detColRef:'版本/镜像|Version/Image',
  detColFile:'物料文件|File', detColSize:'体积|Size',
  detMatEmpty:'无物料快照(历史文件或快照写入失败)|No material snapshot',
  detFail:'详情读取失败|Failed to load details',
  detBack:'返回列表|Back to list',
};
function t(key, vars){
  let v = I18N[key];
  if (v == null) return key;
  v = trLabel(v);
  if (vars) for (const k in vars) v = v.split('{' + k + '}').join(vars[k]);
  return v;
}
for (const k in I18N){
  const i = I18N[k].indexOf('|');
  if (i < 0) continue;
  const zh = I18N[k].slice(0, i).trim(), en = I18N[k].slice(i + 1).trim();
  if (zh.length >= 4 && !(zh in EN_DICT)) EN_DICT[zh] = en;
}
function applyStaticI18n(root){
  const scope = root || document;
  if (!scope.querySelectorAll) return;
  scope.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.getAttribute('data-i18n');
    if (key) el.textContent = t(key);
  });
  // 输入框占位符(历史/模板抽屉): data-i18n-ph 与 data-i18n 同源词条
  scope.querySelectorAll('[data-i18n-ph]').forEach(el => {
    const key = el.getAttribute('data-i18n-ph');
    if (key) el.setAttribute('placeholder', t(key));
  });
}
const EN_KEYS = Object.keys(EN_DICT).sort((a, b) => b.length - a.length);
const EN_RE = new RegExp(EN_KEYS.map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
// 目录数据(zh|en)取半边; 后端消息(带|)取半边
function trLabel(s){
  s = String(s == null ? '' : s);
  if (!s.includes('|')) return s;
  const i = s.indexOf('|');
  return (LANG === 'en' ? s.slice(i + 1) : s.slice(0, i)).trim();
}
function trMsg(s){
  s = String(s == null ? '' : s);
  if (!s.includes('|')) return s;
  const i = s.indexOf('|');
  return (LANG === 'en' ? s.slice(i + 1) : s.slice(0, i)).trim();
}
function trText(s){ return LANG === 'en' ? String(s).replace(EN_RE, m => EN_DICT[m] || m) : String(s); }
function applyI18n(root){
  if (LANG !== 'en') return;
  const scope = root || document;
  // 文本节点
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const n of nodes){
    if (!/[\u4e00-\u9fff]/.test(n.nodeValue)) continue;
    const v = trText(n.nodeValue);
    if (v !== n.nodeValue) n.nodeValue = v;
  }
  // 常用属性(带 | 的先切语言半边, 再清残留中文)
  scope.querySelectorAll && scope.querySelectorAll('[title],[placeholder]').forEach(el => {
    for (const a of ['title', 'placeholder']){
      const v = el.getAttribute && el.getAttribute(a);
      if (v && /[\u4e00-\u9fff]/.test(v)){
        const t = trText(trLabel(v));
        if (t !== v) el.setAttribute(a, t);
      }
    }
  });
}
// 动态渲染的内容自动翻译(仅在英文模式)
let pillTimer = 0;   // 词条替换会改变页签宽度, 翻译落定后重算胶囊位置
new MutationObserver(muts => {
  if (LANG !== 'en') return;
  for (const m of muts){
    m.addedNodes && m.addedNodes.forEach(n => {
      if (n.nodeType === 1) applyI18n(n);
      else if (n.nodeType === 3 && /[\u4e00-\u9fff]/.test(n.nodeValue)){
        const v = trText(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v;
      }
    });
    if (m.type === 'characterData' && /[\u4e00-\u9fff]/.test(m.target.nodeValue)){
      const v = trText(m.target.nodeValue); if (v !== m.target.nodeValue) m.target.nodeValue = v;
    }
  }
  clearTimeout(pillTimer);
  pillTimer = setTimeout(() => { if (typeof movePill === 'function') movePill(curStep); }, 80);
}).observe(document.documentElement, { childList: true, subtree: true, characterData: true });

function toast(text){
  const d = document.createElement('div');
  d.className = 'toast'; d.textContent = trText(trMsg(text));
  $('#toast').appendChild(d);
  setTimeout(() => {
    d.style.height = d.offsetHeight + 'px';   // 固定当前高度再收缩, 下方提示跟随平滑上移
    void d.offsetHeight;
    d.classList.add('out');
    d.style.height = '0px';
    d.style.paddingTop = d.style.paddingBottom = '0px';
    d.style.marginBottom = '-8px';            // 抵消 flex gap 残留的空隙
    setTimeout(() => d.remove(), 320);       // .out 过渡 320ms 落定后再 remove
  }, 2600);
}
function fmtGB(mb){ return mb >= 1024 ? (mb/1024).toFixed(2) + ' GB' : mb + ' MB'; }
function fmtTime(sec){ sec = Math.max(0, Math.round(sec)); return String(Math.floor(sec/60)).padStart(2,'0') + ':' + String(sec%60).padStart(2,'0'); }
function msg(text, cls){ $('#msg').innerHTML = text ? '<div class="msg '+cls+'">'+esc(trText(trMsg(text)))+'</div>' : ''; }
function svcColor(key){ const m = CATALOG.services[key]; return (m && m.color) || FALLBACK_COLORS[key] || '#6e6e73'; }
function avatarHtml(key, cls){
  const m = CATALOG.services[key];
  if (typeof LOGOS !== 'undefined' && LOGOS[key]){
    return '<div class="avatar '+(cls||'')+'"><img src="'+LOGOS[key]+'" alt=""></div>';
  }
  const ab = (m.label||key).slice(0,2).toUpperCase();
  return '<div class="avatar '+(cls||'')+'"><span class="letter" style="background:'+svcColor(key)+'">'+esc(ab)+'</span></div>';
}
function logoSm(key){
  if (typeof LOGOS !== 'undefined' && LOGOS[key]) return '<span class="logo-sm"><img src="'+LOGOS[key]+'" alt=""></span> ';
  return '';
}
function randPwd(len){
  const cs = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789@#%*+=_.';
  const a = new Uint32Array(len); crypto.getRandomValues(a);
  return Array.from(a, n => cs[n % cs.length]).join('');
}
function randToken(){
  const a = new Uint8Array(48); crypto.getRandomValues(a);
  let bin=''; a.forEach(b=>bin+=String.fromCharCode(b));
  return 'SecretKey' + btoa(bin);
}
function pwStrength(v){
  let s = 0;
  if (v.length >= 8) s++;
  if (v.length >= 12) s++;
  if (/[a-z]/.test(v) && /[A-Z]/.test(v)) s++;
  if (/\d/.test(v) && /[^A-Za-z0-9]/.test(v)) s++;
  return Math.max(1, s);
}
function saveLocal(){
  clearTimeout(saveLocal._t);
  saveLocal._t = setTimeout(() => {
    try { localStorage.setItem('packer-cfg-v1', JSON.stringify(buildConfig())); } catch(e){}
  }, 400);
}
async function api(path, body){
  if (typeof STATIC_MODE !== 'undefined' && STATIC_MODE && path !== '/api/catalog')
    throw new Error('静态演示版不支持该操作 — 请在本地运行 python packer.py 体验完整功能');
  const headers = body !== undefined ? {'Content-Type':'application/json'} : {};
  // 服务端启动时注入的一次性 token(见 web.py): 跨站页面带不了该自定义头(CORS 预检必败),
  // 挡住恶意网页 drive-by 调本地打包 API
  if (typeof window !== 'undefined' && window.PACKER_TOKEN && body !== undefined)
    headers['X-Packer-Token'] = window.PACKER_TOKEN;
  const opt = body !== undefined
    ? {method:'POST', headers, body: JSON.stringify(body)}
    : {};
  const r = await fetch(path, opt);
  const data = await r.json().catch(() => ({error:'响应解析失败'}));
  if (!r.ok) throw new Error(data.error || ('HTTP ' + r.status));
  return data;
}

/* ================= 初始化 ================= */
let STATIC_MODE = false;   // 静态托管(GitHub Pages / 本地双击)演示模式: 无本地打包器后端
function applyStaticCatalog(v){
  CATALOG = { services: (v && v.services) || {}, secrets: (v && v.secrets) || [],
              defaults: (v && v.defaults) || {}, cluster: (v && v.cluster) || {},
              suites: (v && v.suites) || [], java: (v && v.java) || {},
              files_present: {}, sizes: {docker:{},compose:{},images:{}} };
  STATIC_MODE = true;
}
async function loadCatalog(){
  try {
    CATALOG = await api('/api/catalog');
    return;
  } catch(e) { /* 无后端: 退化为静态目录 */ }
  try {
    // 静态 HTTP 托管(Pages / 本地 server): 同目录 versions.json 可 fetch
    applyStaticCatalog(await (await fetch('versions.json')).json());
    return;
  } catch(e) { /* file:// 双击直开: fetch 同目录文件被浏览器拦截 */ }
  if (window.PACKER_VERSIONS){
    // file:// 兜底: build 随包生成的 versions.js 经 <script> 加载(经典 script 不受 fetch CORS 限制)
    applyStaticCatalog(window.PACKER_VERSIONS);
    return;
  }
  applyStaticCatalog(null);   // 孤立拷贝(连 versions.js 都不在): 空目录兜底, 页面/胶囊/事件照常初始化
}
async function init(){
  applyStaticI18n(document);   // 新增: data-i18n 静态文案用 t(key) 显式渲染
  await loadCatalog();
  renderSvcGrid(); renderClusterCard(); renderWarehouse(); setupWhFilter(); loadBundles(); restoreLocal();
  if (STATIC_MODE){
    document.querySelector('.content').insertAdjacentHTML('afterbegin',
      '<div class="msg warn" style="margin:0 0 18px">当前是 <b>静态演示版</b>(GitHub Pages / 本地双击): 界面与配置流程可完整体验; 打包/预览/物料检查需要后端, 完整使用请克隆本仓库后本地运行 <b>python packer.py</b>。</div>');
    toast('静态演示模式: 打包功能需本地运行 packer.py');
  }
  $('#mirrorNote').textContent = CATALOG.defaults.registry_mirrors_note || '';
  $('#arch').onchange = onArchChange;
  $('#btnPreview').onclick = doPreview;
  $('#btnPack').onclick = doPack;
  // 方案 A: Docker 引导弹窗(只给命令/链接, 不安装不配置)
  $('#dhSkip').onclick = () => closeDockerHelp(true);
  $('#dhCancel').onclick = () => closeDockerHelp(false);
  $('#dhClose').onclick = () => closeDockerHelp(false);
  $('#dhMute').onchange = e => {
    try {
      if (e.target.checked) sessionStorage.setItem('packer-docker-help-muted', '1');
      else sessionStorage.removeItem('packer-docker-help-muted');
    } catch(err){}
  };
  $('#dhRecheck').onclick = async () => {
    const env = await fetchDockerEnv();
    if (env && env.docker && env.docker.daemon){ toast(t('dhReady')); closeDockerHelp(true); return; }
    renderDockerDialog(env); toast(t('dhStillMissing'));
  };
  $('#dockerHelp').addEventListener('cancel', e => { e.preventDefault(); closeDockerHelp(false); });
  $('#step5Fix').onclick = () => {
    const r = collectReadiness();
    const kinds = ['ports','passwords','materials','k8s','info'].filter(k => (r[k]||[]).length);
    if (kinds.length) jumpToReadiness(kinds[0]);   // 明细常驻 + 直接定位到阻塞字段
    else gotoView('3');                            // 后端其它校验错误: 回到最常见的端口页
  };
  $('#btnRecheck').onclick = async () => { if (STATIC_MODE){ toast('演示模式: 物料检查需本地运行 packer.py'); return; } CATALOG = await api('/api/catalog'); renderSvcGridSync(); renderWarehouse(); toast('物料状态已刷新'); };
  $('#btnPullScript').onclick = async () => {
    if (STATIC_MODE){ toast('演示模式: 补料脚本需本地运行 packer.py 生成'); return; }
    // 两类物料分开提示: K8s 集群物料只看所选版本(与卡片徽章同源) / 中间件物料走补料脚本
    const fp0 = (CATALOG.files_present || {});
    const kv = state.cluster.kube_version || '';
    if (state.cluster.enabled && kv){
      const mat = clusterMaterialStatus();
      toast(mat.ok ? 'K8s 物料('+kv+'): 所选版本物料已就绪'
                   : 'K8s 物料('+kv+'): ' + mat.missing + ' — 打包时自动补齐');
    }
    const miss = Object.entries(CATALOG.files_present || {}).filter(function(e){
      return !e[1] && e[0].indexOf('cluster_') !== 0;   // K8s 物料已在上面单独提示
    }).length;
    if (!miss){ toast('中间件物料: 无缺失, 无需补料脚本'); return; }
    // 后端盘点缺失物料并返回补齐脚本(覆盖双架构), 保存到仓库根目录执行即可
    const resp = await fetch('/api/pull_script');
    const ct = resp.headers.get('Content-Type') || '';
    if (ct.includes('application/json')){
      const d = await resp.json();
      toast(d.message || '物料仓库无缺失, 无需补料');
      return;
    }
    const blob = await resp.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'pull_missing_images.sh';
    a.click();
    URL.revokeObjectURL(a.href);
    toast('中间件补料脚本已下载: 放到仓库根目录执行 bash pull_missing_images.sh');
  };
  $('#btnFillMirrors').onclick = () => {
    $('#mirrors').value = (CATALOG.defaults.registry_mirrors || []).join('\n');
    toast('已填入实测可用的镜像加速器'); saveLocal();
  };
  $('#btnExport').onclick = doExport;
  $('#btnImport').onclick = () => $('#importFile').click();
  $('#importFile').onchange = doImport;
  $('#btnCopy').onclick = doCopy;
  $('#btnPrev').onclick = () => gotoStep(Math.max(1, +curStep - 1));
  $('#btnNext').onclick = () => gotoStep(Math.min(5, +curStep + 1));
  $('#btnPreview').onclick = () => { gotoStep(5); doPreview(); };
  $('#btnWh').onclick = () => openDrawer('wh');
  $('#btnOut').onclick = () => { openDrawer('out'); loadBundles(); };
  // 配置模板抽屉: 列表/保存/状态筛选/搜索(防抖)
  $('#btnTpl').onclick = () => { openDrawer('tpl'); loadTemplates(); };
  $('#btnTplSave').onclick = saveTemplate;
  $$('#histStatus button').forEach(b => b.onclick = () => {
    histFilter.status = b.dataset.s;
    $$('#histStatus button').forEach(x => x.classList.toggle('on', x === b));
    loadBundles();
  });
  $('#btnHistRefresh').onclick = loadBundles;
  $('#histQ').addEventListener('input', () => {
    clearTimeout(histQTimer);
    histQTimer = setTimeout(loadBundles, 300);
  });
  $$('[data-dwclose]').forEach(el => el.onclick = () => {
    // 下钻抽屉(详情压在历史之上): 点详情内的关闭/遮罩/「返回列表」只关详情层;
    // 其余抽屉的关闭与遮罩仍是全关
    const wrap = el.closest('.dw-wrap');
    const open = $$('.dw-wrap').filter(w => !w.classList.contains('hidden'));
    if (wrap && open.length > 1 && open[open.length - 1] === wrap) closeDrawerEl(wrap);
    else closeDrawers();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeTopDrawer(); });
  $$('#wizSteps .wtab').forEach(b => b.onclick = () => gotoView(b.dataset.v));
  window.addEventListener('resize', () => movePill(curStep));
  window.addEventListener('load', () => movePill(curStep));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => movePill(curStep));
  $$('#previewCard .tabs button[data-t]').forEach(b => b.onclick = () => switchTab(b.dataset.t));
  $('#btnDiff').onclick = toggleDiff;
  $('#btnGenAll').onclick = genAllSecrets;
  $('#btnExportCreds').onclick = exportCredentials;
  // 打包就绪度状态条: 点击阻塞项跳到对应步骤并高亮字段(事件委托, 状态条会重建)
  $('#statLine').addEventListener('click', e => {
    const b = e.target.closest('[data-rd]');
    if (b) jumpToReadiness(b.dataset.rd);
  });
  // 步骤条上的「N 处问题/提醒」也可点开明细; hover 的 title 已列出具体条目
  $('#wizSteps').addEventListener('click', e => {
    const badge = e.target.closest('.wbadge.stepstat[data-rd-step]');
    if (!badge) return;
    const kinds = readinessKindsOfStep(badge.dataset.rdStep);
    if (kinds.length) showReadinessPanel(kinds, collectReadiness(), badge.dataset.rdStep);
  });
  // 输入后节流刷新就绪度(端口/密码/数据库等直接改 input 时不触发 renderDynamic)
  let rdTimer = 0;
  document.addEventListener('input', () => {
    clearTimeout(rdTimer);
    rdTimer = setTimeout(() => refreshReadiness(), 200);
  });
  // 预览代码块: 服务分组折叠 / 展开 + 键盘可达
  const preEl = $('#previewPre');
  preEl.addEventListener('click', e => {
    const h = e.target.closest('.code-grp-h');
    if (h){ toggleCodeGroup(h.closest('.code-grp')); return; }
    const f = e.target.closest('[data-code-fold]');
    if (f) setAllCodeGroups(f.dataset.codeFold === 'open');
  });
  preEl.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('code-grp-h')){
      e.preventDefault(); toggleCodeGroup(e.target.closest('.code-grp'));
    }
  });
  // 长表单: 滚动时联动当前锚点 aria-current
  window.addEventListener('scroll', () => {
    if (!anchorTick) anchorTick = requestAnimationFrame(() => { anchorTick = 0; refreshAnchors(); });
  }, { passive: true });
  // resize 后页签绝对位置变化, 失效 movePill 的签名缓存
  window.addEventListener('resize', () => { _pillSig = ''; movePill(curStep); }, { passive: true });
  $('#mCancel').onclick = async () => { try{ await api('/api/cancel', {}); }catch(e){} toast('已请求取消'); };
  $('#mClose').onclick = () => { $('#modal').classList.add('hidden'); loadBundles(); };
  // 打开本地目录: 打包完成后 / 历史产物抽屉里唤起系统文件管理器直达 dist/(后端只允许打开 dist 内路径)
  const openDist = async () => {
    try { await api('/api/open_folder', {}); toast(t('openDistDone')); }
    catch(e){ toast(t('openDistFail') + ': ' + trMsg(e.message)); }
  };
  $('#mOpen').onclick = openDist;
  $('#btnOpenDist').onclick = openDist;
  // 中英切换: 记忆选择后整页重载(状态已在 localStorage 持久化)
  const bl = $('#btnLang');
  if (LANG === 'en'){ bl.textContent = '中文'; document.documentElement.lang = 'en'; }
  else { bl.textContent = 'EN'; }
  bl.onclick = () => {
    try { localStorage.setItem(LANG_KEY, LANG === 'en' ? 'zh' : 'en'); } catch(e){}
    location.reload();
  };
  document.addEventListener('input', saveLocal);
  gotoView('1');
  requestAnimationFrame(() => movePill('1'));
  checkRunning();
}

const CAT_ORDER = [['web','网关入口'],['db','数据库'],['cache','缓存与消息'],['svc','微服务支撑'],['storage','对象存储'],['obs','可观测性'],['other','其他']];

// 按部署形态取版本号/镜像体积 (kafka: 单节点 apache/kafka 4.3.1 / 集群 bitnami 3.7.0)
function isClusterForm(k){ return k === 'kafka' && (state.topology.kafka || 'single') === 'cluster'; }
function svcTag(k){
  const m = CATALOG.services[k]; if (!m) return '';
  if (isClusterForm(k) && m.cluster) return m.cluster.tag;
  return state.service_versions[k] || m.tag;
}
function svcSize(k){
  const arch = $('#arch').value;
  if (isClusterForm(k) && CATALOG.sizes.cluster && CATALOG.sizes.cluster[k])
    return CATALOG.sizes.cluster[k][arch] || 0;
  // 多版本服务: 按所选版本取体积, 缺回落默认版本
  const chosen = state.service_versions[k];
  const m = CATALOG.services[k] || {};
  if (chosen && m.versions && m.versions[chosen] && CATALOG.sizes.images_ver &&
      CATALOG.sizes.images_ver[k] && CATALOG.sizes.images_ver[k][chosen])
    return CATALOG.sizes.images_ver[k][chosen][arch] || 0;
  return (CATALOG.sizes.images[k] || {})[arch] || 0;
}

function svcCardHtml(key, meta){
  const size = svcSize(key);
  // 多版本服务: 版本号直接做成下拉(切换即改打包镜像); 单版本仍是纯文本。
  // 下拉放 foot 行而不是 label 下方: 放头部会把"卡片正中"盖住(select 需 stopPropagation
  // 防误触勾选), 用户点卡片中部会点进下拉而不是勾选; 底部与体积/架构徽章同行不挡主点击区
  const versions = Object.keys(meta.versions || {});
  const isMulti = versions.length > 1;
  const verHtml = isMulti
    ? '<select class="ver sver" data-sver="'+key+'" aria-label="版本选择">'+
      versions.map(v => '<option value="'+esc(v)+'"'+(v===svcTag(key)?' selected':'')+'>'+esc(v)+'</option>').join('')+
      '</select>'
    : '<span class="ver">'+esc(svcTag(key))+'</span>';
  return '<span class="tick"></span>'+
    '<div class="head">'+avatarHtml(key)+
    '<div><b>'+esc(trLabel(meta.label))+'</b>'+(isMulti ? '' : verHtml)+'</div></div>'+
    '<div class="foot">'+(isMulti ? verHtml : '')+'<span class="size">'+($('#arch').value==='amd64'?'x86':'ARM')+' '+fmtGB(size)+'</span>'+
    '<span>'+((meta.supported_arch||[]).length>1?'双架构':'仅 x86')+(meta.is_plugin?' · 插件':'')+'</span></div>'+
    '<div class="warnline">'+esc(meta.warn || '')+'</div>';
}

function renderSvcChips(){
  const bar = $('#catChips'); if (!bar) return;
  const counts = {};
  for (const [, m] of Object.entries(CATALOG.services)){ const c = (m.cat || 'other'); counts[c] = (counts[c] || 0) + 1; }
  let html = '<button class="chip-f'+(state.svcFilter==='all'?' on':'')+'" data-cat="all">全部 <i>'+Object.keys(CATALOG.services).length+'</i></button>';
  for (const [cat, label] of CAT_ORDER){
    if (!counts[cat]) continue;
    html += '<button class="chip-f'+(state.svcFilter===cat?' on':'')+'" data-cat="'+cat+'">'+label+' <i>'+counts[cat]+'</i></button>';
  }
  // 始终占据一个位置: 未选中时禁用而非隐藏, 避免工具栏随选择状态跳变
  html += '<button class="chip-f clear'+(selected.size?'':' is-empty')+'" data-clear="1"'+
          (selected.size?'':' disabled aria-disabled="true"')+
          '>✕ 清空选择 <i>'+selected.size+'</i></button>';
  bar.innerHTML = html;
  bar.querySelectorAll('.chip-f[data-cat]').forEach(b => b.onclick = () => { state.svcFilter = b.dataset.cat; renderSvcGrid(); });
  bar.querySelectorAll('.chip-f[data-clear]').forEach(b => b.onclick = () => {
    if (!selected.size) return;
    selected.clear(); renderSvcGridSync(); toast('已清空全部选择');
  });
}

function renderSvcGrid(){
  renderSvcChips();
  const wrap = $('#svcCats'); wrap.innerHTML = '';
  for (const [cat, label] of CAT_ORDER){
    if (state.svcFilter !== 'all' && cat !== state.svcFilter) continue;
    const entries = Object.entries(CATALOG.services).filter(([k, m]) => (m.cat || 'other') === cat);
    if (!entries.length) continue;
    const sec = document.createElement('div');
    sec.className = 'cat';
    sec.innerHTML = '<h3 class="cat-h">'+label+' <i>'+entries.length+'</i></h3>'+
      '<div class="svc-grid">'+entries.map(([k, m]) =>
        '<div class="svc'+(k==='mysql57' && $('#arch').value==='arm64' ? ' dis' : '')+(selected.has(k) ? ' on' : '')+'" data-key="'+k+'">'+
        svcCardHtml(k, m)+'</div>').join('')+'</div>';
    wrap.appendChild(sec);
  }
  wrap.querySelectorAll('.svc').forEach(d => d.onclick = e => {
    if (e.target.closest('select, input, button')) return;   // 交互控件自身处理, 不算卡片勾选
    toggleSvc(d.dataset.key);
  });
  // 版本下拉: 阻断冒泡避免误触卡片勾选; 切换记住选择(config.service_versions)
  wrap.querySelectorAll('select[data-sver]').forEach(sel => {
    sel.onclick = e => e.stopPropagation();
    sel.onchange = e => {
      e.stopPropagation();
      state.service_versions[sel.dataset.sver] = sel.value;
      saveLocal();
      renderSvcGridSync();   // 卡片体积徽章按所选版本刷新
    };
    sel.oninput = e => e.stopPropagation();
  });
  renderSuites();
  renderTopology();
  renderPool();
  renderInfraTopology();
}

function suiteAllOn(s){ return (s.members || []).every(m => selected.has(m)); }

function renderSuites(){
  const box = $('#suiteBox'); if (!box) return;
  const suites = CATALOG.suites || [];
  if (!suites.length){ box.innerHTML = ''; return; }
  // 套件是「轻量分组」而非可勾选卡片: 分组标题 + 成员 chips; 服务卡(#svcCats)仍是主选择单元。
  let html = '<h3 class="cat-h">' + esc(t('suiteTitle')) +
    ' <span class="hint" style="font-weight:400">' + esc(t('suiteHint')) + '</span></h3>' +
    '<div class="suite-groups">';
  for (const s of suites){
    const on = suiteAllOn(s);
    html += '<div class="suite-group">' +
      '<div class="suite-h"><span class="suite-name">' + esc(trLabel(s.label)) + '</span>' +
      (s.desc ? '<span class="suite-desc">' + esc(trLabel(s.desc)) + '</span>' : '') +
      '<button type="button" class="suite-toggle' + (on ? ' on' : '') + '" data-suite-toggle="' + esc(s.key) + '">' +
        esc(on ? t('suiteDeselect') : t('suiteSelectAll')) + '</button></div>' +
      '<div class="suite-members">' + (s.members || []).map(m => {
        const mm = CATALOG.services[m] || {};
        return '<button type="button" class="suite-chip' + (selected.has(m) ? ' on' : '') +
          '" data-suite-chip="' + esc(m) + '">' +
          (typeof LOGOS !== 'undefined' && LOGOS[m] ? '<img src="' + LOGOS[m] + '" alt="">' : '') +
          esc(trLabel(mm.label) || m) + '</button>';
      }).join('') + '</div></div>';
  }
  html += '</div>';
  box.innerHTML = html;
  box.querySelectorAll('[data-suite-toggle]').forEach(b => b.onclick = () => {
    const s = suites.find(x => x.key === b.dataset.suiteToggle); if (!s) return;
    if (suiteAllOn(s)) (s.members || []).forEach(m => selected.delete(m));
    else (s.members || []).forEach(m => selected.add(m));
    renderSvcGridSync();
  });
  box.querySelectorAll('[data-suite-chip]').forEach(b => b.onclick = () => toggleSvc(b.dataset.suiteChip));
}

function renderSvcGridSync(){
  $$('#svcCats .svc').forEach(d => {
    const k = d.dataset.key;
    d.classList.toggle('on', selected.has(k));
    d.classList.toggle('dis', k==='mysql57' && $('#arch').value==='arm64');
    const size = svcSize(k);
    d.querySelector('.size').textContent = ($('#arch').value==='amd64'?'x86':'ARM') + ' ' + fmtGB(size);
    const verEl = d.querySelector('span.ver');
    if (verEl) verEl.textContent = svcTag(k);
    // 多版本卡片: 把下拉选中值同步回 state(svcTag)。select 的 option "自持"只在用户经下拉
    // 切换时成立; applyConfig(导入配置/启动时恢复本地配置)只走 sync 不重画卡片, 不同步的话
    // 下拉显示旧版本、state 已是新版本, 就绪度按 state 报缺料 -> 显示与报错对不上
    const sel = d.querySelector('select[data-sver]');
    const want = svcTag(k);
    if (sel && want && sel.value !== want && sel.querySelector('option[value="' + want + '"]'))
      sel.value = want;
  });
  renderSvcChips();
  renderSuites();
  renderDynamic();
}

/* Kubernetes 官方舵轮(简化矢量), 避免 emoji 字形在各平台被挤压变形 */
/* Kubernetes 官方 logo (github.com/kubernetes/kubernetes logo.svg, 矢量原样内联) */
const K8S_LOGO = "data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%2221.4%20178.5%20736%20714.2%22%3E%3Cpath%20fill%3D%22%23326CE5%22%20d%3D%22m%20386.93188%2C178.59794%20a%2048.929668%2C48.529248%200%200%200%20-18.75129%2C4.74509%20L%20112.30567%2C305.60274%20A%2048.929668%2C48.529248%200%200%200%2085.831333%2C338.52385%20L%2022.705266%2C613.15006%20a%2048.929668%2C48.529248%200%200%200%206.643127%2C37.20805%2048.929668%2C48.529248%200%200%200%202.781605%2C3.86153%20L%20209.23642%2C874.42456%20a%2048.929668%2C48.529248%200%200%200%2038.25525%2C18.26042%20l%20284.01821%2C-0.0654%20a%2048.929668%2C48.529248%200%200%200%2038.25525%2C-18.22769%20L%20746.8061%2C654.15419%20a%2048.929668%2C48.529248%200%200%200%209.45745%2C-41.06958%20L%20693.03931%2C338.4584%20A%2048.929668%2C48.529248%200%200%200%20666.56498%2C305.53729%20L%20410.65734%2C183.34303%20a%2048.929668%2C48.529248%200%200%200%20-23.72546%2C-4.74509%20z%22%2F%3E%3Cpath%20fill%3D%22%23fff%22%20d%3D%22m%20389.46729%2C272.05685%20c%20-8.45813%2C8.6e-4%20-15.31619%2C7.61928%20-15.31519%2C17.01687%2010e-6%2C0.14423%200.0295%2C0.28205%200.0327%2C0.42542%20-0.0125%2C1.27691%20-0.0741%2C2.81523%20-0.0327%2C3.92697%200.20171%2C5.42027%201.38324%2C9.56871%202.09439%2C14.56252%201.28834%2C10.68834%202.36788%2C19.54832%201.70169%2C27.78333%20-0.64789%2C3.10534%20-2.93516%2C5.94534%20-4.97417%2C7.91939%20l%20-0.35997%2C6.4795%20c%20-9.19102%2C0.76149%20-18.44352%2C2.1559%20-27.68515%2C4.25422%20-39.76672%2C9.02908%20-74.00517%2C29.5131%20-100.07232%2C57.17016%20-1.69145%2C-1.15393%20-4.65062%2C-3.27681%20-5.53054%2C-3.92697%20-2.7344%2C0.36926%20-5.49798%2C1.21295%20-9.09748%2C-0.88357%20-6.85378%2C-4.61354%20-13.09606%2C-10.98183%20-20.64933%2C-18.65311%20-3.46095%2C-3.66956%20-5.96724%2C-7.16386%20-10.07923%2C-10.701%20-0.9338%2C-0.80327%20-2.35888%2C-1.88971%20-3.40337%2C-2.71616%20-3.21476%2C-2.56307%20-7.00645%2C-3.89976%20-10.66827%2C-4.02514%20-4.70807%2C-0.16121%20-9.24037%2C1.67954%20-12.20634%2C5.39958%20-5.27283%2C6.61342%20-3.58466%2C16.72163%203.76335%2C22.58009%200.0746%2C0.0594%200.15396%2C0.10554%200.22907%2C0.16362%201.00973%2C0.81851%202.24619%2C1.86728%203.1743%2C2.55254%204.36352%2C3.22174%208.34948%2C4.87096%2012.69721%2C7.42852%209.15979%2C5.65673%2016.75337%2C10.34716%2022.77644%2C16.00241%202.35201%2C2.50715%202.7631%2C6.925%203.07612%2C8.83568%20l%204.90872%2C4.38512%20c%20-26.27764%2C39.54584%20-38.43915%2C88.39294%20-31.2521%2C138.16395%20l%20-6.41405%2C1.86531%20c%20-1.69048%2C2.18299%20-4.07925%2C5.61791%20-6.57773%2C6.64313%20-7.88026%2C2.48206%20-16.74905%2C3.39352%20-27.45608%2C4.51601%20-5.02684%2C0.41799%20-9.36418%2C0.16855%20-14.69342%2C1.17809%20-1.17293%2C0.2222%20-2.80722%2C0.64798%20-4.09059%2C0.94902%20-0.0446%2C0.009%20-0.0863%2C0.0226%20-0.1309%2C0.0327%20-0.07%2C0.0162%20-0.16185%2C0.0502%20-0.22907%2C0.0654%20-9.02695%2C2.18109%20-14.82588%2C10.47821%20-12.95901%2C18.65312%201.86731%2C8.17682%2010.68465%2C13.14935%2019.76576%2C11.19187%200.0656%2C-0.015%200.16074%2C-0.0175%200.22907%2C-0.0327%200.10252%2C-0.0235%200.19278%2C-0.0732%200.29452%2C-0.0981%201.2659%2C-0.27788%202.85232%2C-0.58705%203.9597%2C-0.88357%205.23946%2C-1.40285%209.03407%2C-3.46407%2013.7444%2C-5.26868%2010.13362%2C-3.63457%2018.52665%2C-6.67085%2026.70341%2C-7.85395%203.41508%2C-0.26747%207.01316%2C2.10712%208.80296%2C3.10886%20l%206.67585%2C-1.14537%20c%2015.3625%2C47.62926%2047.55736%2C86.12636%2088.32413%2C110.28245%20l%20-2.7816%2C6.67585%20c%201.0026%2C2.59224%202.10843%2C6.09958%201.36158%2C8.65957%20-2.97265%2C7.70859%20-8.0644%2C15.84504%20-13.86244%2C24.91604%20-2.80737%2C4.19078%20-5.68053%2C7.44303%20-8.21392%2C12.23906%20-0.60622%2C1.14761%20-1.37829%2C2.91048%20-1.96348%2C4.12332%20-3.93623%2C8.4219%20-1.04891%2C18.12187%206.51223%2C21.76197%207.60863%2C3.66295%2017.05297%2C-0.20037%2021.14019%2C-8.63934%200.006%2C-0.0119%200.0269%2C-0.0207%200.0327%2C-0.0327%200.004%2C-0.009%20-0.004%2C-0.0236%200%2C-0.0327%200.58217%2C-1.19647%201.40694%2C-2.76916%201.89804%2C-3.89424%202.16992%2C-4.97105%202.89194%2C-9.23107%204.41784%2C-14.03893%204.05224%2C-10.17885%206.27862%2C-20.85905%2011.85692%2C-27.51404%201.52752%2C-1.82236%204.01788%2C-2.52321%206.59985%2C-3.21451%20l%203.46882%2C-6.28315%20c%2035.53987%2C13.64156%2075.32106%2C17.30219%20115.06027%2C8.27936%209.06551%2C-2.05833%2017.81739%2C-4.72226%2026.27798%2C-7.91939%200.97492%2C1.72926%202.78672%2C5.05344%203.27248%2C5.89046%202.62384%2C0.85365%205.48775%2C1.29447%207.82122%2C4.74509%204.17347%2C7.13031%207.0276%2C15.56563%2010.50465%2C25.75439%201.52615%2C4.80777%202.28038%2C9.06798%204.45057%2C14.03892%200.49463%2C1.13301%201.31527%2C2.72779%201.89803%2C3.92697%204.07863%2C8.46638%2013.55289%2C12.34291%2021.17292%2C8.67206%207.56021%2C-3.64203%2010.45071%2C-13.34112%206.51223%2C-21.76196%20-0.58526%2C-1.2128%20-1.38994%2C-2.97575%20-1.99621%2C-4.12332%20-2.53364%2C-4.79589%20-5.40634%2C-8.01572%20-8.21392%2C-12.20634%20-5.79852%2C-9.0707%20-10.60772%2C-16.60606%20-13.58077%2C-24.3145%20-1.24313%2C-3.97574%200.20973%2C-6.44834%201.17809%2C-9.03203%20-0.57991%2C-0.66473%20-1.82087%2C-4.41925%20-2.55253%2C-6.18498%2042.36668%2C-25.0155%2073.61612%2C-64.94823%2088.29141%2C-111.06785%201.9817%2C0.31146%205.42607%2C0.92086%206.54495%2C1.14537%202.30334%2C-1.51916%204.42118%2C-3.50131%208.57389%2C-3.1743%208.17681%2C1.18266%2016.5696%2C4.2199%2026.7034%2C7.85394%204.71043%2C1.80438%208.50488%2C3.89883%2013.7444%2C5.30141%201.1074%2C0.29645%202.69378%2C0.57303%203.9597%2C0.85085%200.10179%2C0.0249%200.19195%2C0.0748%200.29452%2C0.0981%200.0684%2C0.0153%200.16352%2C0.0177%200.22908%2C0.0327%209.08163%2C1.95506%2017.90054%2C-3.01456%2019.76575%2C-11.19187%201.86478%2C-8.17539%20-3.93147%2C-16.47444%20-12.959%2C-18.65311%20-1.31311%2C-0.29859%20-3.17535%2C-0.80569%20-4.45057%2C-1.0472%20-5.32929%2C-1.00926%20-9.66655%2C-0.76036%20-14.69342%2C-1.17809%20-10.70708%2C-1.12194%20-19.57569%2C-2.03437%20-27.45607%2C-4.51601%20-3.21306%2C-1.24646%20-5.49884%2C-5.06971%20-6.61046%2C-6.64313%20l%20-6.18498%2C-1.79986%20c%203.20678%2C-23.19994%202.3421%2C-47.34497%20-3.20703%2C-71.50361%20-5.60079%2C-24.38357%20-15.49883%2C-46.68472%20-28.69961%2C-66.33309%201.58655%2C-1.44229%204.58271%2C-4.09548%205.43231%2C-4.87599%200.24835%2C-2.74801%200.035%2C-5.62922%202.87978%2C-8.67206%206.02276%2C-5.65557%2013.61694%2C-10.3452%2022.77643%2C-16.00241%204.3476%2C-2.55779%208.36659%2C-4.20655%2012.72993%2C-7.42852%200.98672%2C-0.7286%202.33409%2C-1.88243%203.37065%2C-2.71616%207.34646%2C-5.86043%209.03788%2C-15.96803%203.76335%2C-22.58009%20-5.27453%2C-6.61205%20-15.49543%2C-7.23487%20-22.84188%2C-1.37444%20-1.04569%2C0.82818%20-2.4646%2C1.90853%20-3.40338%2C2.71616%20-4.1118%2C3.53737%20-6.65119%2C7.03126%20-10.11195%2C10.701%20-7.55286%2C7.67168%20-13.79578%2C14.07193%20-20.64932%2C18.68584%20-2.96985%2C1.72897%20-7.31984%2C1.13073%20-9.29389%2C1.01446%20l%20-5.82501%2C4.15605%20C%20500.27311%2C376.86318%20455.0492%2C354.59475%20406.3533%2C350.26897%20c%20-0.1362%2C-2.04069%20-0.31463%2C-5.72937%20-0.35997%2C-6.83948%20-1.99355%2C-1.90762%20-4.40179%2C-3.53622%20-5.00689%2C-7.65759%20-0.66619%2C-8.23501%200.44607%2C-17.09499%201.73441%2C-27.78333%200.71115%2C-4.99381%201.89268%2C-9.14225%202.09439%2C-14.56252%200.0459%2C-1.23215%20-0.0277%2C-3.02011%20-0.0327%2C-4.35239%20-10e-4%2C-9.39759%20-6.85705%2C-17.01772%20-15.31518%2C-17.01687%20z%20m%20-19.17671%2C118.79088%20-4.54874%2C80.33929%20-0.32725%2C0.16363%20c%20-0.30509%2C7.18725%20-6.22028%2C12.92628%20-13.4826%2C12.92628%20-2.97487%2C0%20-5.72075%2C-0.95534%20-7.95212%2C-2.58526%20l%20-0.1309%2C0.0654%20-65.87494%2C-46.69823%20c%2020.24605%2C-19.90834%2046.14234%2C-34.62059%2075.9869%2C-41.39683%205.45167%2C-1.23781%2010.90091%2C-2.15627%2016.32965%2C-2.81433%20z%20m%2038.38615%2C0%20c%2034.84372%2C4.28545%2067.06745%2C20.06297%2091.76023%2C44.24388%20l%20-65.44952%2C46.40371%20-0.22908%2C-0.0981%20c%20-5.80924%2C4.2429%20-13.99408%2C3.19016%20-18.52221%2C-2.48708%20-1.85491%2C-2.32577%20-2.82817%2C-5.06044%20-2.94523%2C-7.82122%20l%20-0.0655%2C-0.0327%20z%20m%20-154.59178%2C74.21976%2060.14811%2C53.79951%20-0.0654%2C0.32725%20c%205.42904%2C4.71967%206.22963%2C12.90973%201.70169%2C18.58767%20-1.85478%2C2.32586%20-4.33755%2C3.88585%20-7.0031%2C4.61419%20l%20-0.0654%2C0.2618%20-77.09954%2C22.25283%20c%20-3.92412%2C-35.88222%204.53283%2C-70.7626%2022.38374%2C-99.84325%20z%20m%20270.33926%2C0.0327%20c%208.93685%2C14.48535%2015.70428%2C30.66403%2019.73304%2C48.20357%203.98044%2C17.32923%204.97939%2C34.62748%203.33792%2C51.34515%20l%20-77.49224%2C-22.31828%20-0.0654%2C-0.32725%20c%20-6.93922%2C-1.89651%20-11.20383%2C-8.95519%20-9.58835%2C-16.03514%200.66186%2C-2.90032%202.20143%2C-5.35391%204.28694%2C-7.16672%20l%20-0.0327%2C-0.16362%2059.82087%2C-53.53771%20z%20M%20377.13006%2C523.023%20h%2024.64174%20l%2015.31519%2C19.14398%20-5.49776%2C23.88908%20-22.12194%2C10.63555%20-22.18739%2C-10.66828%20-5.49776%2C-23.88907%20z%20m%2078.99757%2C65.51497%20c%201.04717%2C-0.0529%202.08976%2C0.0415%203.10886%2C0.22907%20l%200.1309%2C-0.16362%2079.75024%2C13.4826%20c%20-11.67148%2C32.79084%20-34.00528%2C61.19811%20-63.84601%2C80.20839%20l%20-30.95762%2C-74.77608%200.0981%2C-0.1309%20c%20-2.84377%2C-6.60777%200.002%2C-14.35654%206.54495%2C-17.50774%201.67514%2C-0.80677%203.42525%2C-1.2535%205.17051%2C-1.34172%20z%20m%20-133.94245%2C0.32725%20c%206.08601%2C0.0853%2011.5449%2C4.30946%2012.95901%2C10.50465%200.66202%2C2.90028%200.33981%2C5.77395%20-0.75267%2C8.31209%20l%200.22907%2C0.29452%20-30.63038%2C74.02341%20C%20275.35248%2C663.62313%20252.54242%2C636.1077%20240.34055%2C602.34787%20l%2079.06303%2C-13.41715%200.1309%2C0.16362%20c%200.88436%2C-0.16274%201.78127%2C-0.24127%202.6507%2C-0.22907%20z%20m%2066.79124%2C32.43029%20c%202.11999%2C-0.0779%204.27113%2C0.35707%206.31588%2C1.34172%202.6803%2C1.29069%204.75083%2C3.32294%206.05408%2C5.75955%20h%200.29452%20l%2038.9752%2C70.42369%20c%20-5.05825%2C1.69565%20-10.25839%2C3.1448%20-15.57699%2C4.3524%20-29.80784%2C6.7679%20-59.52097%2C4.71725%20-86.4261%2C-4.45057%20l%2038.87702%2C-70.29279%20h%200.0654%20c%202.3328%2C-4.36094%206.75698%2C-6.96265%2011.42094%2C-7.134%20z%22%2F%3E%3C%2Fsvg%3E";

/* ---- K8s 集群卡片(基础平台, 非中间件) ---- */
function clusterMaterialStatus(){
  const cc = CATALOG.cluster || {}; const arch = $('#arch').value;
  const fp = CATALOG.files_present || {};
  if (!fp['cluster_kk_' + arch]) return { ok: false, missing: 'kk 二进制' };
  const kv = state.cluster.kube_version;
  if (state.cluster.mode === 'artifact'){
    if (!fp['cluster_artifact_' + kv + '_' + arch]) return { ok: false, missing: 'artifact 产物(' + kv + ')' };
  } else if (fp['cluster_cache_ready_' + kv] === false){
    return { ok: false, missing: '部分二进制缓存' };
  } else if (state.cluster.mode !== 'online'){
    const imgs = fp['cluster_images_' + kv + '_' + arch] || [];
    if (!imgs.includes(state.cluster.cni_type))
      return { ok: false, missing: '离线镜像包(k8s-'+kv.replace(/^v/,'')+'-'+(state.cluster.cni_type||'')+', 打包时自动收集)' };
  }
  return { ok: true, missing: '' };
}
function renderClusterCard(){
  const box = $('#clusterBox'); if (!box || !CATALOG) return;
  const cc = CATALOG.cluster; if (!cc){ box.innerHTML = ''; return; }
  if (!state.cluster.kube_version){
    const rec = Object.keys(cc.versions || {}).find(v => cc.versions[v].recommended) || Object.keys(cc.versions || {})[0];
    state.cluster.kube_version = state.cluster.kube_version || rec || '';
  }
  const arch = $('#arch').value;
  const armBlock = arch === 'arm64';   // 集群暂仅 amd64, arm64 后续开放
  if (armBlock) state.cluster.enabled = false;
  const size = ((CATALOG.sizes.cluster_k8s || {})[arch]) || 0;
  const on = state.cluster.enabled && !armBlock;
  const mat = clusterMaterialStatus();
  const matBadge = armBlock ? '' :
    (mat.ok ? '<span class="mat-badge ready">'+esc(t('k8sMatReady'))+'</span>'
            : '<span id="k8sMatBadge" class="mat-badge info" title="'+esc(t('k8sMatTip'))+'">'+
              esc(t('k8sMatMissing', {a:mat.missing}))+'</span>');
  // 缺料说明只出现一次: 版本行徽章写「缺什么」+ 下方 hint 写「怎么补」+ 明细面板给细节。
  // warnline 仅保留 ARM64 这类需要人改配置的阻断, 不再与徽章重复刷同一句话。
  const warnText = armBlock ? t('k8sArmBlock') : '';
  box.innerHTML = '<h3 class="cat-h">基础平台 <i>1</i></h3><div class="svc-grid">'+
    '<div class="svc'+(on?' on':'')+(armBlock?' dis':'')+(warnText?' showwarn':'')+'" id="k8sSvcCard" style="min-height:96px">'+
    '<span class="tick"></span>'+
    '<div class="head"><div class="avatar" style="background:#326CE5;overflow:hidden">'+
    '<img src="'+K8S_LOGO+'" alt="" style="width:82%;height:82%;object-fit:contain"></div>'+
    '<div><b>Kubernetes 集群</b><span class="ver">'+esc(state.cluster.kube_version)+matBadge+'</span></div></div>'+
    '<div class="foot"><span class="size" style="white-space:nowrap;text-align:center;line-height:1.5">'+(arch==='amd64'?'x86':'ARM')+'<br>'+fmtGB(size)+'</span>'+
    '<span>使用开源应用 kubekey 部署, 支持信创环境, 独立于中间件以外</span></div>'+
    '<div class="warnline">'+esc(warnText)+'</div></div></div>'+
    '<div class="hint" style="margin-top:6px">物料缺失时打包自动补齐: 二进制走国内源下载, 离线镜像包用 Docker Desktop 收集(或 python prepare_cluster.py --images flannel), chart 走 GitHub 镜像源</div>';
  $('#k8sSvcCard').onclick = () => {
    if (armBlock){ toast('K8s 集群暂仅支持 x86_64, ARM64 后续开放|K8s cluster is x86_64-only for now'); return; }
    state.cluster.enabled = !state.cluster.enabled;
    saveLocal(); renderClusterCard(); renderPool(); renderInfraTopology(); updateStat(); updateStepBadges && updateStepBadges();
  };
}

/* ---- 基础设施拓扑(第 1 步: 部署服务器池独立成块 + 集群参数/角色) ---- */
function renderPool(){
  const box = $('#poolBox'); if (!box) return;
  let html = '<div class="map">'+
    '<div class="map-cols svcols"><span>别名</span><span>SSH 用户</span><span>SSH 密码 <em style="font-style:normal;opacity:.75">(留空=免密)</em></span><span>服务器 IP (IPv4)</span><span style="text-align:center">端口</span><span></span></div>';
  state.servers.forEach((sv, i) => {
    html += '<div class="map-row svrow">'+
      '<input type="text" data-sv="'+i+':name" value="'+esc(sv.name)+'" placeholder="node'+(i+1)+'">'+
      '<input type="text" data-sv="'+i+':user" value="'+esc(sv.user)+'" placeholder="root">'+
      '<input type="password" data-sv="'+i+':pass" value="'+esc(sv.pass||'')+'" placeholder="留空则用免密登录" autocomplete="new-password">'+
      '<input type="text" data-sv="'+i+':ip" value="'+esc(sv.ip)+'" placeholder="如 10.0.0.1'+i+'">'+
      '<input type="text" data-sv="'+i+':ssh" value="'+esc(sv.ssh)+'" placeholder="22" style="text-align:center">'+
      '<button type="button" class="delrow" data-svdel="'+i+'" title="移除">×</button></div>';
  });
  html += '</div><button type="button" class="addport wide" data-svadd="1">+ 添加服务器</button>'+
    '<div class="hint" style="margin-top:7px">K8s 集群与中间件多机部署的节点均从本池选择; SSH 密码仅保存在本打包器(不写入离线包), 服务器部署时未配免密会提示输入一次密码并自动转免密</div>'+
    '<div class="hint" style="margin-top:4px">中间件默认部署在交付包所在服务器(运行 deploy.sh 的机器); 跨服务器部署请在中间件卡片配置多机拓扑</div>';
  box.innerHTML = html;
  bindPoolEvents(box);
  renderJavaCard();   // Java 运行时在「中间件底座」卡片(架构选择之下), 随服务器池联动刷新
}

/* ---- Java 运行时(「中间件底座」卡片内, 紧跟架构选择之下; 可折叠, 样式仿集群高级配置) ---- */
function renderJavaCard(){
  const box = $('#javaBox'); if (!box) return;
  const ja = state.java;
  const jmajors = jmajorsOrder();
  const jnodeLabel = i => { const sv = state.servers[i] || {}; return (sv.name || ('node'+(i+1))) + ' · ' + (sv.ip || trLabel('IP未填|IP not set')); };
  const jadvOpen = !!(box.querySelector('.jdetails') || {}).open;
  let jhtml = '<details class="jdetails"'+(jadvOpen?' open':'')+'><summary><h3 class="cat-h" style="margin:0">'+esc(trLabel('Java 运行时|Java runtime'))+' '+
    '<span class="hint">'+esc(trLabel('(Eclipse Temurin JDK 8 / 17 / 21 · amd64+aarch64 · 按台分发)|(Eclipse Temurin JDK 8 / 17 / 21 · amd64+aarch64 · distributed per host)'))+'</span> '+
    '<span class="jbadge'+(ja.enabled?' on':'')+'">'+esc(trText(ja.enabled ? ('已启用: Java '+ja.versions.join(', ')) : '未启用'))+'</span></h3></summary>'+
    '<div class="kform" style="margin-top:10px">';
  if (ja.enabled){
    jhtml +=
      // 启用 + 版本 合并一行; 默认版本 + 安装目录 合并一行(标签 140px 对齐规范不变)
      '<div class="krow"><label>'+esc(trText('启用'))+'</label><div class="kfield">'+
        '<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-size:13px;height:32px">'+
        '<input type="checkbox" data-jen="1"'+(ja.enabled?' checked':'')+'> '+esc(trText('启用 Java 运行时 (随包离线分发)'))+'</label>'+
      '</div><label>'+esc(trText('版本'))+'</label><div class="kfield kchips" style="grid-template-columns:repeat(3,max-content)">'+
        jmajors.map(v => '<label><input type="checkbox" data-jv="'+v+'"'+(ja.versions.includes(v)?' checked':'')+'> Java '+v+'</label>').join('')+
      '</div></div>'+
      '<div class="krow"><label>'+esc(trText('Java 安装目录'))+'</label><div class="kfield"><input type="text" data-jdir value="'+esc(ja.install_dir||'/data/java')+'" style="width:100%;max-width:320px">'+
      '</div><label>'+esc(trText('默认版本'))+'</label><div class="kfield"><select data-jd style="width:220px">'+
        ja.versions.map(v => '<option value="'+v+'"'+(ja.default===v?' selected':'')+'>'+esc(trText('默认版本'))+': Java '+v+'</option>').join('')+
      '</select></div></div>'+
      '<div class="krow"><label></label><div class="kfield"><div class="khint">'+esc(trText('各版本解压至 安装目录/jdk8、/jdk17…(多版本共存), 所选默认版本写入 JAVA_HOME(/etc/profile.d/java.sh, 登录时 /etc/profile 自动加载)'))+'</div></div></div>'+
      '<div class="krow"><label>'+esc(trText('部署目标'))+'</label><div class="kfield kchips" style="grid-template-columns:repeat(4,max-content)">'+
        '<label><input type="checkbox" data-jt="local"'+(ja.targets.includes('local')?' checked':'')+'> '+esc(trText('本机 (运行 deploy.sh)'))+'</label>'+
        state.servers.map((sv,i) => '<label><input type="checkbox" data-jt="'+i+'"'+(ja.targets.includes(i)?' checked':'')+'>'+
          '<span data-jlabel="'+i+'">'+esc(jnodeLabel(i))+'</span></label>').join('')+
      '</div></div>'+
      '<div class="krow"><label></label><div class="kfield"><div class="khint">'+esc(trText('JDK 以 tar.gz 随包内置(Eclipse Temurin, Adoptium 发行版); 部署时先 sha256 校验再解压; 部署目标从上方「部署服务器池」选择, 多机按勾选分发(纯 Java 节点无需 Docker)'))+'</div></div></div>';
  } else {
    jhtml +=
      '<div class="krow"><label>'+esc(trText('启用'))+'</label><div class="kfield">'+
        '<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-size:13px;height:32px">'+
        '<input type="checkbox" data-jen="1"> '+esc(trText('启用 Java 运行时 (随包离线分发)'))+'</label>'+
      '</div></div>';
  }
  jhtml += '</div></details>';
  box.innerHTML = jhtml;
  bindJavaEvents(box);
}

function bindJavaEvents(box){
  // ---- 事件: Java 运行时(区块在 sec-basic 卡片, 但依赖服务器池状态, 随 renderPool 联动重渲染) ----
  box.querySelectorAll('[data-jen]').forEach(c => c.onchange = () => {
    state.java.enabled = c.checked; saveLocal(); withFocus(renderPool);
  });
  box.querySelectorAll('[data-jv]').forEach(c => c.onchange = () => {
    const v = String(c.dataset.jv);
    if (c.checked){ if (!state.java.versions.includes(v)) state.java.versions.push(v); }
    else state.java.versions = state.java.versions.filter(x => x !== v);
    if (!state.java.versions.length){ state.java.versions = ['17']; }   // 至少保留一个版本
    state.java.versions.sort((a,b) => jmajorsOrder().indexOf(a) - jmajorsOrder().indexOf(b));
    if (!state.java.versions.includes(state.java.default))
      state.java.default = state.java.versions[state.java.versions.length - 1];
    saveLocal(); withFocus(renderPool);
  });
  box.querySelectorAll('[data-jd]').forEach(s => s.onchange = () => { state.java.default = s.value; saveLocal(); });
  box.querySelectorAll('[data-jdir]').forEach(i => i.oninput = () => { state.java.install_dir = i.value.trim(); saveLocal(); });
  box.querySelectorAll('[data-jt]').forEach(c => c.onchange = () => {
    const t = c.dataset.jt === 'local' ? 'local' : +c.dataset.jt;
    if (c.checked){ if (!state.java.targets.includes(t)) state.java.targets.push(t); }
    else state.java.targets = state.java.targets.filter(x => x !== t);
    saveLocal();
  });
}

function renderInfraTopology(){
  const box = $('#topoInfraBox'); if (!box) return;
  if (!state.cluster.enabled){
    box.innerHTML = '<div class="hint">勾选上方 Kubernetes 集群卡片后, 这里会出现集群参数与角色分配(节点从上方「部署服务器池」选择)</div>';
    return;
  }
  const cc = CATALOG.cluster || {};
  const cl = state.cluster;

  // ---- 角色分配(前置定义, 区块渲染在最前); 每节点可多选(如既是控制面又是工作节点) ----
  const roleList = function(v) {
    if (Array.isArray(v)) return v.filter(Boolean);
    return String(v||'').split(',').map(s=>s.trim()).filter(Boolean).filter(s=>s!=='none');
  };
  const roleSel = function(i, pick) {
    const sv = state.servers[i] || {};
    const lab = (sv.name || ('node'+(i+1))) + ' · ' + (sv.ip || 'IP未填');
    const cur = roleList(pick);
    const rs = [['control-plane','控制面'],['worker','工作节点'],['registry','镜像仓库']];
    return '<div class="krow"><label>'+esc(lab)+'</label><div class="kfield krolechks">'+
      rs.map(function(t) { return '<label class="kchk"><input type="checkbox" data-crole-chk="'+i+'" data-rv="'+t[0]+'" '+(cur.includes(t[0])?'checked':'')+'>'+trText(t[1])+'</label>'; }).join('')+
      '</div></div>';
  };

  let html = '';

  // ---- 1. 集群角色分配(可折叠, 仿集群高级配置; 重渲染保持展开状态) ----
  const hasRole = function(i, r) { return roleList((cl.roles||{})[i]).includes(r); };
  const cpN = state.servers.filter(function(sv, i) { return hasRole(i, 'control-plane'); }).length;
  const wkN = state.servers.filter(function(sv, i) { return hasRole(i, 'worker'); }).length;
  const rgN = state.servers.filter(function(sv, i) { return hasRole(i, 'registry'); }).length;
  const rolesBadge = (cpN+wkN+rgN)
    ? [cpN+' '+trText('控制面'), wkN+' '+trText('工作节点')].concat(rgN ? [rgN+' '+trText('镜像仓库')] : []).join(' · ')
    : trText('未分配');
  const rolesOpen = !!(box.querySelector('details[data-dtl="roles"]') || {}).open;
  html += '<details data-dtl="roles"'+(rolesOpen?' open':'')+'><summary style="cursor:pointer"><h3 class="cat-h" style="margin:0">集群角色分配 '+
    '<span class="hint">(至少 1 台控制面; 主部署机必须是集群节点之一)</span> '+
    '<span class="jbadge'+(cpN+wkN+rgN?' on':'')+'">'+esc(rolesBadge)+'</span></h3></summary>'+
    '<div class="kform" style="max-width:780px;margin-top:10px">'+
    '<div class="kroles2">'+
    (state.servers.length ? state.servers.map(function(sv, i) { return roleSel(i, (cl.roles||{})[i]); }).join('') :
      '<div class="khint" style="grid-column:1/-1">服务器池为空, 请先在上方「部署服务器池」添加节点</div>')+
    '</div>'+
    '<div class="khint" style="margin-top:10px">角色可多选: 同一台机器可勾选控制面+工作节点; 镜像仓库角色: 部署私有镜像仓库时必需; etcd 默认堆叠在控制面</div></div></details>';

  // ---- 2. 基础参数 ----
  const verOpts = Object.keys(cc.versions || {}).map(function(v) {
    return '<option value="'+v+'" '+(cl.kube_version===v?'selected':'')+'>'+v+((cc.versions[v].recommended)?' (推荐)':'')+'</option>';
  }).join('');
  const cniOpts = ['calico','cilium','flannel','kubeovn'].map(function(c) {
    return '<option value="'+c+'" '+(cl.cni_type===c?'selected':'')+'>'+c+'</option>';
  }).join('');
  const haType = cl.ha_type || 'local';
  const cpCount = cpN;
  const haField = cpCount > 1
    ? '<select data-cf="ha_type">'+
      '<option value="local" '+(haType==='local'?'selected':'')+'>local (仅单控制面可用)</option>'+
      '<option value="kube-vip" '+(haType==='kube-vip'?'selected':'')+'>kube-vip (推荐)</option>'+
      '<option value="haproxy" '+(haType==='haproxy'?'selected':'')+'>haproxy</option></select>'
    : '<input type="text" value="'+esc(trText('local (单控制面)'))+'" disabled>';
  // kube-vip/haproxy 必须提供端点地址(字段在下方 html 拼接区渲染, 依赖 kfTxt/kHint)
  const showVip = haType !== 'local';
  const modeShown = cl.mode === 'artifact' ? 'cache' : cl.mode;   // 旧配置的 artifact 模式并入纯离线展示
  const modeOpts = [
    ['cache', '纯离线 (二进制+镜像全本地)', '镜像打包时按原生 tag 收集, 部署前导入节点本地 containerd, 全程不访问外网'],
    ['online', '在线安装 (联网)', '节点直接联网下载; 国区自动 zone=cn 走国内源'],
  ].map(function(t) {
    return '<label class="kcheck" title="'+esc(t[2])+'"><input type="radio" name="cmode" value="'+t[0]+'" '+(modeShown===t[0]?'checked':'')+'><span>'+esc(t[1])+'</span></label>';
  }).join('');
  const distroChips = Object.entries(cc.distros || {}).map(function(e) {
    const d = e[0], m = e[1];
    const closed = m.open === false;
    return '<label '+(closed ? 'title="闭源/无公开容器镜像: 需自行在对应系统上提取依赖包并放入 warehouse/cluster/os/'+d+'/"' : '')+'>'+
      '<input type="checkbox" data-cos="'+d+'" '+((cl.os_distros||[]).includes(d)?'checked':'')+'><span>'+esc(m.label)+(closed?' ⚠':'')+'</span></label>';
  }).join('');
  const upOpts = '<option value="">不生成 (默认)</option>'+
    Object.keys(cc.versions||{}).filter(function(v){return v!==cl.kube_version;}).map(function(v) {
      return '<option value="'+v+'" '+(cl.upgrade_to===v?'selected':'')+'>'+v+'</option>';
    }).join('');

  const kfRow = function(l1, f1, l2, f2) {
    // 四参: 一行左右两组字段; 三参: 单字段行 + 缩进提示; 两参: 单字段行
    if (l2 && f2) return '<div class="krow"><label>'+l1+'</label><div class="kfield">'+f1+'</div><label>'+l2+'</label><div class="kfield">'+f2+'</div></div>';
    let h = '<div class="krow"><label>'+l1+'</label><div class="kfield">'+f1+'</div></div>';
    if (l2) h += kHint(l2);
    return h;
  };
  const kHint = function(text) {
    return '<div class="krow"><label></label><div class="kfield"><div class="khint">'+text+'</div></div></div>';
  };
  const kfTxt = function(cf, val, ph) {
    return '<input type="text" data-cf="'+cf+'" value="'+esc(val||'')+'" placeholder="'+esc(ph||'')+'">';
  };
  const kfPwd = function(cf, val, ph) {
    return '<input type="password" data-cf="'+cf+'" value="'+esc(val||'')+'" placeholder="'+esc(ph||'')+'" autocomplete="new-password">';
  };
  const kfChk = function(cf, val, label) {
    return '<label class="kcheck"><input type="checkbox" data-cfb="'+cf+'" '+(val?'checked':'')+'><span>'+esc(label)+'</span></label>';
  };
  const kfLines = function(cf, val, rows, ph) {
    return '<textarea data-cfl="'+cf+'" rows="'+rows+'" placeholder="'+esc(ph||'')+'">'+esc((val||[]).join('\n'))+'</textarea>';
  };

  const basicOpen = !!(box.querySelector('details[data-dtl="basic"]') || {}).open;
  html += '<details data-dtl="basic"'+(basicOpen?' open':'')+' style="margin-top:12px"><summary style="cursor:pointer"><h3 class="cat-h" style="margin:0">集群基础配置 '+
    '<span class="hint">(版本 / CNI / 网段 / HA / 时区 / 安装方式 / OS 依赖包)</span> '+
    '<span class="jbadge on">'+esc((cl.kube_version||'')+' · '+(cl.cni_type||''))+'</span></h3></summary>'+
    '<div style="margin-top:10px"><div class="kform">'+
    kfRow('K8s 版本', '<select data-cf="kube_version">'+verOpts+'</select>',
        'CNI 插件', '<select data-cf="cni_type">'+cniOpts+'</select>')+
    kfRow('Pod CIDR', kfTxt('pod_cidr', cl.pod_cidr), 'Service CIDR', kfTxt('service_cidr', cl.service_cidr))+
    kfRow('控制面 HA', haField, 'kube-proxy 模式', '<select data-cf="proxy_mode">'+
      '<option value="iptables" '+(cl.proxy_mode==='iptables'?'selected':'')+'>iptables (旧内核安全)</option>'+
      '<option value="ipvs" '+(cl.proxy_mode==='ipvs'?'selected':'')+'>ipvs (大集群推荐, 需内核 IPVS 模块)</option>'+
      '<option value="nftables" '+(cl.proxy_mode==='nftables'?'selected':'')+'>nftables (需内核≥5.13)</option></select>')+
    (showVip ? kfRow('kube-vip VIP / 端点地址', kfTxt('ha_vip', cl.ha_vip,
        haType==='kube-vip' ? '必填: 控制面同网段空闲 IP, 如 10.0.0.100' : '必填: 如 lb.example.com 或 127.0.0.2')) : '')+
    (showVip ? (haType==='kube-vip'
        ? kHint('kube-vip 以静态 Pod 跑在控制面节点: VIP 须与节点同网段且未被占用, kk 自动选择网卡并漂移 VIP')
        : kHint('haproxy 静态 Pod 在每个节点本机转发 API(后端自动指向控制面节点); 端点地址写域名或 127.0.0.2 即可')) : '')+
    kfRow('时区', kfTxt('timezone', cl.timezone), '升级包', '<select data-cf="upgrade_to">'+upOpts+'</select>')+
    kHint('附带目标版本 kube 三件套与 upgrade-cluster.sh, 打包时自动下载目标版本二进制')+
    kfRow('安装方式', '<div class="kinline">'+modeOpts+'</div>')+
    kfRow('OS 依赖包', '<div class="kchips">'+distroChips+'</div>')+
    kHint('开源发行版依赖包已内置')+
    kHint('⚠ 闭源/无公开镜像(麒麟/统信/阿里云)需自行提取放置, 详见 docs/k8s-信创离线部署.md')+
    '</div></div></details>';

  // ---- 3. 集群高级配置(折叠; 字段顺序 = kk 部署顺序: 运行时/数据目录 → kubeadm 备份 → etcd → kubelet → CNI → DNS → 证书 → 镜像 → NTP → 存储 → 私有仓库) ----
  const comp = cl.components || {};
  const kl = cl.kubelet || {};
  const st = cl.storage || {};
  const ir = cl.image_registry || {};
  const ntp = cl.ntp || {};
  // 默认值模板: 预填进输入框, 行首 # 均为注释(不生效)=用 kk/chart 默认值, 取消注释即生效
  const ETCD_ENV_DFL = [
    '# 每行 key=value; 行首 # 为注释(不生效), 下方为可选参数与 kk 默认值',
    '# heartbeat_interval=100            # 心跳间隔 ms (默认 100)',
    '# election_timeout=1000             # 选举超时 ms (默认 1000)',
    '# compaction_retention=0            # 历史压缩保留小时 (默认 0=立即)',
    '# snapshot_count=100000             # 快照触发事务数 (默认 100000)',
    '# quota_backend_bytes=8589934592    # 后端存储配额 bytes (默认 2G)',
    '# max_request_bytes=1572864         # 单请求上限 bytes (默认 1.5M)',
    '# max_snapshots=5                   # 保留快照数 (默认 5)',
    '# max_wals=5                        # 保留预写日志数 (默认 5)',
    '# log_level=info                    # 日志级别 (默认 info)',
  ];
  const KUBELET_ARGS_DFL = [
    '# 每行一个 key=value; 行首 # 为注释(不生效), 下方为常用项与 kk 默认值',
    '# system-reserved=memory=300Mi              # 系统预留资源',
    '# kube-reserved=cpu=200m,memory=300Mi       # K8s 组件预留资源',
    '# eviction-hard=nodefs.available<10%,imagefs.available<15%   # 磁盘驱逐阈值',
    '# node-status-update-frequency=10s          # 节点状态上报间隔 (默认 10s)',
    '# max-pods=110                              # 与 max-pods 输入框二选一',
  ];
  const KUBELET_CFG_DFL = [
    '# KubeletConfiguration 追加字段 (YAML 缩进); 行首 # 为注释(不生效), 下方为常用项',
    '# maxOpenFiles: 1000000                     # 每节点最大打开文件数',
    '# podPidsLimit: 10000                       # 每 Pod 最大进程数',
    '# featureGates:',
    '#   RotateKubeletServerCertificate: true    # kubelet 服务端证书轮换',
  ];
  const CNI_VALUES_DFL = {
    calico: [
      '# 原样透传 helm -f (kk 写入 cni.calico.values); 行首 # 为注释(不生效)',
      '# 全部注释 = 使用 chart 默认 values; 常用项:',
      '# installation:',
      '#   calicoNetwork:',
      '#     ipipMode: Always          # Always / Never / CrossSubnet (默认 Always)',
      '#     vxlanMode: Never          # Never / Always / CrossSubnet (默认 Never)',
      '#     mtu: 1440                 # 默认 1440',
    ],
    cilium: [
      '# 原样透传 helm -f (kk 写入 cni.cilium.values); 行首 # 为注释(不生效)',
      '# 全部注释 = 使用 kk 默认 values; 常用项:',
      '# kubeProxyReplacement: true     # eBPF 替代 kube-proxy (默认 true)',
      '# hubble:',
      '#   enabled: false               # Hubble 可观测面板 (默认关)',
      '# bandwidthManager:',
      '#   enabled: true                # eBPF 带宽管理 (默认开)',
    ],
    flannel: [
      '# 原样透传 helm -f (kk 写入 cni.flannel.values); 行首 # 为注释(不生效)',
      '# 全部注释 = 使用 kk 默认 values; 常用项:',
      '# flannel:',
      '#   backend: vxlan               # vxlan / host-gw (同二层 host-gw 更快)',
      '#   iface: eth0                  # 多网卡环境指定业务网卡',
    ],
    kubeovn: [
      '# 原样透传 helm -f (kk 写入 cni.kubeovn.values); 行首 # 为注释(不生效)',
      '# 全部注释 = 使用 kk 默认 values; 常用项:',
      '# networking:',
      '#   ENABLE_VLAN: false           # VLAN underlay 模式 (默认关)',
      '#   IFACE: eth0                  # 承载流量网卡',
    ],
  };
  const cni = cl.cni_type || 'calico';
  // etcd_env 经 validate 后是 dict, 归一成 k=v 数组再预填
  const etcdEnvArr = (comp.etcd_env && typeof comp.etcd_env === 'object' && !Array.isArray(comp.etcd_env))
    ? Object.entries(comp.etcd_env).map(function(kv){ return kv[0]+'='+kv[1]; })
    : (comp.etcd_env || []);
  const etcdEnvShow = (etcdEnvArr && etcdEnvArr.length) ? etcdEnvArr : ETCD_ENV_DFL;
  const klArgsShow = (kl.extra_args && kl.extra_args.length) ? kl.extra_args : KUBELET_ARGS_DFL;
  const klCfgShow = String(kl.extra_config || '').trim() || KUBELET_CFG_DFL.join('\n');
  const cniVKey = cni + '_values';
  const cniVShow = String(cl[cniVKey] || '').trim() || CNI_VALUES_DFL[cni].join('\n');

  const adv =
    kfRow('CRI 运行时', '<select data-cf="container_manager">'+
      '<option value="containerd" '+(cl.container_manager!=='docker'?'selected':'')+'>containerd (默认)</option>'+
      '<option value="docker" '+(cl.container_manager==='docker'?'selected':'')+'>docker (离线包内置)</option></select>',
      'Pod 子网掩码', kfTxt('ipv4_mask_size', cl.ipv4_mask_size, '每节点 Pod 子网掩码, 默认 24'))+
    kHint('docker 运行时离线可用: 打包随 kk 缓存携带 docker 静态二进制与 cri-dockerd, 部署脚本在无 docker 节点预装并导入镜像(K8s ≥1.24 由 kk 自动装 cri-dockerd)')+
    kfRow('containerd 数据目录', kfTxt('components.containerd_root', comp.containerd_root, '/var/lib/containerd'),
        'docker 数据目录', kfTxt('components.docker_root', comp.docker_root, '/var/lib/docker'))+
    kfRow('containerd 版本覆盖', kfTxt('components.containerd_version_override', comp.containerd_version_override, '可选, 如 v1.7.27'),
        'containerd 静态构建', kfChk('components.static_binary', comp.static_binary, 'glibc < 2.35 老系统必选'))+
    kfRow('镜像加速 (docker.io)', kfLines('registry_mirrors', cl.registry_mirrors, 3, '每行一个 https://... , 写入节点 containerd')+
      '<button type="button" class="mini" data-cfill="1" style="margin-top:6px">一键填入实测可用源</button>',
      '与 Docker 加速器同一批实测源; K8s 组件镜像在离线/zone=cn 模式下自动走集群内仓库或国内源')+
    kHint('containerd 2.x 依赖 glibc ≥ 2.35, 老系统请勾选静态构建或降级 1.7.x')+
    kfRow('kubeadm 备份目录', kfTxt('kubeadm_config_dir', cl.kubeadm_config_dir, '/etc/kubekey/backup/kubernetes, 留空=禁用'))+
    kHint('kubeadm-config 每次部署自动带时间戳备份到该目录(配置生成先于 etcd/kubelet 安装, 故按部署顺序置顶)')+
    kfRow('etcd 数据目录', kfTxt('components.etcd_dir', comp.etcd_dir, '/var/lib/etcd'))+
    kfRow('etcd 高级参数', kfLines('components.etcd_env', etcdEnvShow, 10, ''))+
    kHint('写入 config 的 etcd.env(data_dir 同); 取消一行注释即生效, 全部注释=用 kk 默认值')+
    kfRow('kubelet 数据目录', kfTxt('kubelet.root_dir', kl.root_dir, '/var/lib/kubelet'),
        'kubelet max-pods', kfTxt('kubelet.max_pods', kl.max_pods, '110'))+
    kfRow('kubelet 扩展参数', kfLines('kubelet.extra_args', klArgsShow, 6, ''))+
    kfRow('kubelet 扩展配置', '<textarea data-cft="kubelet.extra_config" rows="6">'+esc(klCfgShow)+'</textarea>')+
    kHint('扩展参数写入 kubeletArgs; 扩展配置追加至 KubeletConfiguration; 取消一行注释即生效')+
    kfRow('CNI values 覆盖 ('+cni+')', '<textarea data-cft="'+cniVKey+'" rows="7">'+esc(cniVShow)+'</textarea>')+
    kHint('仅 CNI='+cni+' 生效: kk 以 cni.'+cni+'.values 透传 helm -f; 全部注释=用默认 values; 切换 CNI 后各插件的覆盖内容各自保留')+
    kfRow('Multi-CNI', '<select data-cf="multi_cni">'+
      '<option value="none" '+(cl.multi_cni!=='multus'?'selected':'')+'>none (默认)</option>'+
      '<option value="multus" '+(cl.multi_cni==='multus'?'selected':'')+'>multus (Pod 多网卡)</option></select>',
      'Multus 镜像 tag', kfTxt('multi_cni_tag', cl.multi_cni_tag, '可选, 默认 v4.3.0'))+
    kfRow('CoreDNS 镜像 tag', kfTxt('dns.coredns_tag', (cl.dns||{}).coredns_tag, '可选, 默认跟随 kk 版本矩阵'),
        'NodeLocalDNS', kfChk('dns.nodelocaldns_enabled', (cl.dns||{}).nodelocaldns_enabled !== false, '启用 NodeLocalDNS (默认开)')+
      '<div style="margin-top:6px">'+kfTxt('dns.nodelocaldns_tag', (cl.dns||{}).nodelocaldns_tag, 'NodeLocalDNS 镜像 tag, 可选')+'</div>')+
    kfRow('证书续期 crontab', kfTxt('certs_renew_cron', cl.certs_renew_cron, '如 0 0 1 * * (每月 1 号零点续期); 留空=不启用'),
        '安装时证书续期', kfChk('certs_renew', cl.certs_renew !== false, '部署时执行一轮 kubeadm certs renew (默认开)'))+
    kHint('crontab 在主部署机执行 kk certs renew 并自动重启控制面静态 Pod(日志 /var/log/kk-certs-renew.log); kk 侧安装续期由 kubernetes.certs.renew 控制')+
    kfRow('节点 hostname', kfChk('set_hostname', cl.set_hostname !== false, '由 kk 设置节点 hostname (容器验证等特殊场景可关)'),
        'K8s 镜像源前缀', kfTxt('k8s_image_registry', cl.k8s_image_registry, '如 hub.kubesphere.com.cn'))+
    kHint('镜像源前缀用于在线/镜像下载的仓库地址; 节点 containerd 侧的加速器即「镜像加速」一栏')+
    kfRow('NTP 服务器', kfChk('ntp.enabled', ntp.enabled, '自定义时间同步 (默认关闭, 部署脚本只设时区)')+
      '<div style="margin-top:6px">'+kfLines('ntp.servers', ntp.servers, 2, '每行一台 NTP 服务器, 如 ntp.internal.corp')+'</div>')+
    kfRow('localpv 存储类', kfChk('storage.localpv_enabled', st.localpv_enabled, '启用 localpv 存储类')+
      '<div style="margin-top:6px">'+kfTxt('storage.localpv_path', st.localpv_path, '/var/openebs/local')+'</div>')+
    kfRow('NFS 存储类', kfChk('storage.nfs_enabled', st.nfs_enabled, '启用 NFS 存储类')+
      '<div style="display:flex;gap:8px;margin-top:6px;flex-wrap:wrap">'+
      kfTxt('storage.nfs_server', st.nfs_server, 'NFS 服务器地址(必填)')+
      kfTxt('storage.nfs_path', st.nfs_path, '导出路径')+
      kfChk('storage.nfs_default', st.nfs_default, '设为默认')+'</div>')+
    kfRow('私有镜像仓库', '<select data-cf="image_registry.type">'+
      '<option value="" '+(!ir.type?'selected':'')+'>不部署 (默认)</option>'+
      '<option value="harbor" '+(ir.type==='harbor'?'selected':'')+'>Harbor</option>'+
      '<option value="docker-registry" '+(ir.type==='docker-registry'?'selected':'')+'>Docker Registry</option></select>'+
      (ir.type ? '<div style="margin-top:6px">'+kfTxt('image_registry.vip', ir.vip, 'HA VIP(可选)')+'</div>' : ''))+
    (ir.type ?
      '<div class="krow"><label>账号 / 密码</label><div class="kfield"><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">'+
      kfTxt('image_registry.username', ir.username, '账号 (默认 admin)')+
      kfPwd('image_registry.password', ir.password, '密码 (默认 Harbor12345)')+
      (ir.type==='docker-registry' ? '<div style="grid-column:1/-1">'+kfTxt('image_registry.data_dir', ir.data_dir, '数据目录 (默认 /var/lib/docker-registry/data)')+'</div>' : '')+
      '</div></div></div>'+
      kHint('账号密码写入 kk 仓库部署配置并下发到各节点 CRI 配置(containerd hosts.toml / docker certs.d); 数据目录以 bind 挂载持久化到仓库节点主机')
      : kHint('部署在分配了「镜像仓库」角色的节点; 多仓库节点自动 keepalived HA'));

  // 联动重渲染频繁重建本区块, 折叠展开状态由用户控制, 不随重建被重置
  const advOpen = !!(box.querySelector('details[data-dtl="adv"]') || {}).open;
  html += '<details data-dtl="adv"'+(advOpen?' open':'')+' style="margin-top:14px"><summary style="cursor:pointer"><h3 class="cat-h" style="margin:0">集群高级配置 <span class="hint">(运行时 / 数据目录 / kubeadm 备份 / etcd / kubelet / CNI 覆盖 / DNS / 证书 / 镜像 / NTP / 存储 / 私有仓库)</span></h3></summary>'+
    '<div style="margin-top:10px"><div class="kform">'+adv+'</div></div></details>';

  box.innerHTML = html;
  bindInfraEvents(box);
}

function setPath(obj, path, val){
  const parts = path.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++){
    if (typeof cur[parts[i]] !== 'object' || cur[parts[i]] === null) cur[parts[i]] = {};
    cur = cur[parts[i]];
  }
  cur[parts[parts.length-1]] = val;
}

function bindPoolEvents(box){
  box.querySelectorAll('input[data-sv]').forEach(i => i.oninput = () => {
    const [idx, field] = i.dataset.sv.split(':');
    state.servers[+idx][field] = i.value;
    saveLocal();
    if (field === 'name' || field === 'ip'){
      const sv = state.servers[+idx] || {};
      const lab = (sv.name || ('node'+(+idx+1))) + ' · ' + (sv.ip || 'IP未填');
      // 同步下方 K8s 角色分配的节点标签(只改文字, 不重渲染, 避免丢失输入焦点)
      const sel = document.querySelector('#topoInfraBox input[data-crole-chk="'+idx+'"]');
      if (sel){
        sel.closest('.krow').querySelector('label').textContent = lab;
      }
      // 同步 Java 运行时「部署目标」的节点标签(区块在底座卡片的 javaBox 内)
      const jb = document.getElementById('javaBox');
      const jt = jb && jb.querySelector('[data-jlabel="'+idx+'"]');
      if (jt) jt.textContent = lab;
    }
  });
  box.querySelectorAll('[data-svdel]').forEach(b => b.onclick = () => {
    state.servers.splice(+b.dataset.svdel, 1);
    for (const k of Object.keys(state.mh)){
      const m = state.mh[k];
      const fix = x => (typeof x === 'number' && x >= state.servers.length ? null : x);
      if (k === 'kafka'){ m.brokers = (m.brokers||[]).map(fix); }
      else { m.master = fix(m.master); m.replicas = (m.replicas||[]).map(fix); }
    }
    saveLocal(); renderTopology(); renderPool(); renderInfraTopology(); renderSvcGridSync();
  });
  box.querySelectorAll('[data-svadd]').forEach(b => b.onclick = () => {
    state.servers.push({ name: 'node'+(state.servers.length+1), user: 'root', ip: '', ssh: 22, pass: '' });
    saveLocal(); renderPool(); renderInfraTopology();
  });
}
function jmajorsOrder(){
  return (((CATALOG.java || {}).majors) || ['8','17','21']).map(String);
}

function bindInfraEvents(box){
  // ---- 事件: K8s 集群参数 / 角色分配(服务器池事件在 bindPoolEvents) ----
  box.querySelectorAll('select[data-cf],input[data-cf]').forEach(i => i.oninput = () => {
    setPath(state.cluster, i.dataset.cf, i.value);
    if (i.dataset.cf === 'kube_version'){ renderClusterCard(); updateStat(); }
    if (i.dataset.cf === 'cni_type'){ renderClusterCard(); renderInfraTopology(); updateStat(); saveLocal(); return; }   // CNI 切换联动高级配置的 values 覆盖块(表单整体重渲染)
    if (i.dataset.cf === 'ha_type'){ saveLocal(); renderInfraTopology(); return; }   // 重渲染以显示/隐藏 VIP 行
    if (i.dataset.cf === 'image_registry.type'){ saveLocal(); renderInfraTopology(); return; }   // 重渲染以显示/隐藏 账号/密码/数据目录
    saveLocal();
  });
  box.querySelectorAll('input[data-cfb]').forEach(c => c.onchange = () => {
    setPath(state.cluster, c.dataset.cfb, c.checked);
    saveLocal();
  });
  box.querySelectorAll('textarea[data-cfl]').forEach(t => t.oninput = () => {
    setPath(state.cluster, t.dataset.cfl, t.value.split('\n').map(s => s.trim()).filter(Boolean));
    saveLocal();
  });
  box.querySelectorAll('textarea[data-cft]').forEach(t => t.oninput = () => {
    setPath(state.cluster, t.dataset.cft, t.value);
    saveLocal();
  });
  box.querySelectorAll('input[name="cmode"]').forEach(r => r.onchange = () => {
    state.cluster.mode = r.value;
    if (r.value === 'online' && !state.cluster.zone) state.cluster.zone = 'cn';
    saveLocal(); renderInfraTopology();
  });
  box.querySelectorAll('[data-cfill]').forEach(b => b.onclick = () => {
    state.cluster.registry_mirrors = [...(CATALOG.defaults.registry_mirrors || [])];
    saveLocal(); renderInfraTopology();
    toast('已填入实测可用的镜像加速源|Verified mirrors filled in');
  });
  box.querySelectorAll('input[data-cos]').forEach(c => c.onchange = () => {
    const d = c.dataset.cos;
    state.cluster.os_distros = c.checked
      ? [...new Set([...(state.cluster.os_distros||[]), d])]
      : (state.cluster.os_distros||[]).filter(x => x !== d);
    saveLocal();
  });
  box.querySelectorAll('input[data-crole-chk]').forEach(c => c.onchange = () => {
    const i = c.dataset.croleChk;
    const picked = [...box.querySelectorAll('input[data-crole-chk="'+i+'"]:checked')].map(x => x.dataset.rv);
    if (picked.length) state.cluster.roles[i] = picked.join(',');
    else delete state.cluster.roles[i];
    saveLocal(); withFocus(renderInfraTopology);   // 控制面数量变化联动 HA 行显隐
  });
}

function renderTopology(){
  const box = $('#topoBox'); if (!box) return;
  const poolOpts = (pick) => {
    let o = '<option value="">选择服务器…</option>';
    state.servers.forEach((sv, i) => {
      const lab = (sv.name || ('node'+(i+1))) + ' · ' + (sv.ip || 'IP未填');
      o += '<option value="'+i+'" '+(pick===i?'selected':'')+'>'+esc(lab)+'</option>';
    });
    return o;
  };
  const selMh = (svc, field, idx, pick) =>
    '<select data-mh="'+svc+':'+field+':'+idx+'">'+poolOpts(pick)+'</select>';
  let html = '';

  // 部署服务器池与 K8s 集群参数已迁移至第 1 步「基础平台」; 此处仅中间件部署形态
  if (['mysql8','mysql57','redis','kafka'].some(s => selected.has(s))){
    html += '<div class="hint" style="margin-bottom:10px">多机部署的节点在「基础平台」的部署服务器池中选择</div>';
  }

  // ---- MySQL 8.0 / 5.7 ----
  for (const s of ['mysql8', 'mysql57']){
    if (!selected.has(s)) continue;
    const m = state.topology[s] || 'single';
    const nm = s === 'mysql8' ? 'MySQL 8.0' : 'MySQL 5.7';
    const defPort = s === 'mysql8' ? '13308' : '13309';
    const mh = state.mh[s] || { enabled:false, master:null, replicas:[null] };
    html += '<div class="grp"><h3>'+nm+' 部署形态</h3><div class="segs">'+
      '<label><input type="radio" name="topo_'+s+'" value="single" '+(m==='single'?'checked':'')+'><span>单机</span></label>'+
      '<label><input type="radio" name="topo_'+s+'" value="master-slave" '+(m==='master-slave'?'checked':'')+'><span>主从复制 (GTID)</span></label>'+
      '</div>';
    html += '<div style="margin-top:10px"><label style="display:inline-flex;align-items:center;gap:7px;cursor:pointer">'+
      '<input type="checkbox" data-lc="'+s+'" '+(state.features['lower_case_'+s]?'checked':'')+'>'+
      '<span>表名大小写不敏感 (lower_case_table_names=1)</span></label>'+
      '<div class="hint" style="margin-top:6px">库名/表名/列名比较不区分大小写; MySQL 8.0 该参数仅在首次初始化数据目录时生效, 已有数据的实例改此项会拒绝启动 (需清空数据目录重新部署), 请在首次部署前确定; 主从/多机节点自动统一生效</div></div>';
    if (m === 'master-slave'){
      html += '<div class="segs" style="margin-top:10px">'+
        '<label><input type="radio" name="reps_'+s+'" value="1" '+((state.replicas[s]||1)===1?'checked':'')+'><span>1 从库</span></label>'+
        '<label><input type="radio" name="reps_'+s+'" value="2" '+((state.replicas[s]||1)===2?'checked':'')+'><span>2 从库</span></label>'+
        '<label><input type="radio" name="mhmode_'+s+'" value="single" '+(mh.enabled?'':'checked')+'><span>同机部署</span></label>'+
        '<label><input type="radio" name="mhmode_'+s+'" value="multi" '+(mh.enabled?'checked':'')+'><span>多机部署 (跨服务器)</span></label></div>';
      if (mh.enabled){
        const nrep = state.replicas[s] || 1;
        html += '<div class="pxsub" style="margin-top:12px"><div style="font-weight:600;font-size:12.5px;margin-bottom:9px">角色分配 <span class="hint">(从服务器池中选择, 每台一角色)</span></div>'+
          '<div class="map-row" style="grid-template-columns:80px 1fr;gap:10px;margin-bottom:8px"><span class="ctn">主库</span>'+selMh(s,'master',0,mh.master)+'</div>';
        for (let r = 0; r < nrep; r++){
          html += '<div class="map-row" style="grid-template-columns:80px 1fr;gap:10px;margin-bottom:8px"><span class="ctn">从库'+(r+1)+'</span>'+
            selMh(s,'replicas',r,(mh.replicas||[])[r])+'</div>';
        }
        html += '<div class="hint">从库只读 (GTID 自动同步), 复制关系由节点安装脚本自动建立; 主库 IP 自动写入 Nacos/XXL-Job 配置</div></div>';
      } else {
        html += '<div class="hint" style="margin-top:7px">主库服务名仍为 '+s+' (Nacos/XXL-Job 照常连它), 从库只读端口 '+defPort+' 自动同步; 部署脚本自动配置复制关系</div>';
      }
      html += '<div style="margin-top:10px"><label style="display:inline-flex;align-items:center;gap:7px;cursor:pointer">'+
        '<input type="checkbox" data-feat="proxysql_'+s+'" '+(state.features['proxysql_'+s]?'checked':'')+'>'+
        '<span>读写分离 (ProxySQL, 只针对 '+nm+' 这一套主从: 写走主库, SELECT 自动分流到从库, 应用只连该实例入口端口)</span></label></div>';
    }
    html += '</div>';
  }

  // ---- Redis ----
  if (selected.has('redis')){
    const r = state.topology.redis || 'single';
    const mh = state.mh.redis || { enabled:false, master:null, replicas:[null,null] };
    html += '<div class="grp"><h3>Redis 部署形态</h3><div class="segs">'+
      '<label><input type="radio" name="topo_redis" value="single" '+(r==='single'?'checked':'')+'><span>单机</span></label>'+
      '<label><input type="radio" name="topo_redis" value="sentinel" '+(r==='sentinel'?'checked':'')+'><span>哨兵高可用 (主 + 从 + 3 哨兵)</span></label>'+
      '</div>';
    if (r === 'sentinel'){
      html += '<div class="segs" style="margin-top:10px">'+
        '<label><input type="radio" name="mhmode_redis" value="single" '+(mh.enabled?'':'checked')+'><span>同机部署 (1 台服务器)</span></label>'+
        '<label><input type="radio" name="mhmode_redis" value="multi" '+(mh.enabled?'checked':'')+'><span>多机部署 (3 台服务器)</span></label></div>';
      if (mh.enabled){
        html += '<div class="pxsub" style="margin-top:12px"><div style="font-weight:600;font-size:12.5px;margin-bottom:9px">角色分配</div>'+
          '<div class="map-row" style="grid-template-columns:80px 1fr;gap:10px;margin-bottom:8px"><span class="ctn">主库</span>'+selMh('redis','master',0,mh.master)+'</div>';
        for (let i = 0; i < 2; i++){
          html += '<div class="map-row" style="grid-template-columns:80px 1fr;gap:10px;margin-bottom:8px"><span class="ctn">从库'+(i+1)+'</span>'+
            selMh('redis','replicas',i,(mh.replicas||[])[i])+'</div>';
        }
        html += '<div class="hint">每台节点运行 redis + sentinel, 哨兵监控指向主库节点 IP, 应用走 sentinel 协议</div></div>';
      } else {
        html += '<div class="hint" style="margin-top:7px">哨兵: 从库端口 16380 只读; 应用侧使用 sentinel 协议 (redis-sentinel:26379, master 名称 mymaster) 实现故障自动切换</div>';
      }
    }
    html += '</div>';
  }

  // ---- Kafka ----
  if (selected.has('kafka')){
    const k = state.topology.kafka || 'single';
    const mh = state.mh.kafka || { enabled:false, count:3, brokers:[null,null,null] };
    html += '<div class="grp"><h3>Kafka 部署形态</h3><div class="segs">'+
      '<label><input type="radio" name="topo_kafka" value="single" '+(k==='single'?'checked':'')+'><span>单节点 (KRaft)</span></label>'+
      '<label><input type="radio" name="topo_kafka" value="cluster" '+(k==='cluster'?'checked':'')+'><span>集群 (KRaft + SASL)</span></label>'+
      '</div>';
    if (k === 'cluster'){
      html += '<div class="segs" style="margin-top:10px">'+
        '<label><input type="radio" name="mhmode_kafka" value="single" '+(mh.enabled?'':'checked')+'><span>单机部署 (1 台服务器 · 3 容器)</span></label>'+
        '<label><input type="radio" name="mhmode_kafka" value="multi" '+(mh.enabled?'checked':'')+'><span>多机部署 (每台 1 broker)</span></label></div>';
      if (mh.enabled){
        const cnt = mh.count || 3;
        html += '<div class="segs" style="margin-top:10px">'+
          '<label><input type="radio" name="kafkacnt" value="3" '+(cnt===3?'checked':'')+'><span>3 节点</span></label>'+
          '<label><input type="radio" name="kafkacnt" value="5" '+(cnt===5?'checked':'')+'><span>5 节点</span></label></div>'+
          '<div class="pxsub" style="margin-top:12px"><div style="font-weight:600;font-size:12.5px;margin-bottom:9px">Broker 分配 <span class="hint">(broker 1..'+cnt+' 与节点一一对应)</span></div>';
        for (let i = 0; i < cnt; i++){
          html += '<div class="map-row" style="grid-template-columns:80px 1fr;gap:10px;margin-bottom:8px"><span class="ctn">broker'+(i+1)+'</span>'+
            selMh('kafka','brokers',i,(mh.brokers||[])[i])+'</div>';
        }
        html += '<div class="hint">KRaft 组合模式 (无 ZooKeeper), SASL_PLAINTEXT 鉴权; 镜像改用 bitnami/kafka 3.7.0 (双架构); 节点端口组在「端口与反代」中配置</div></div>';
      } else {
        html += '<div class="hint" style="margin-top:7px">单机集群: 3 broker 互为副本与仲裁 (KRaft 组合模式, 无 ZooKeeper), SASL 多用户鉴权; 镜像改用 bitnami/kafka 3.7.0 (双架构, 体积约为单节点的 3 倍)</div>';
      }
    } else {
      html += '<div class="hint" style="margin-top:7px">单节点 KRaft (无 ZooKeeper), SASL/SCRAM 鉴权, 密码在「账号与数据」中设置</div>';
    }
    html += '</div>';
  }
  box.innerHTML = html;

  // ---- 事件: 服务器池与集群参数已迁移至 bindInfraEvents(第 1 步基础设施区) ----

  // ---- 事件: 部署形态单选 ----
  box.querySelectorAll('input[name^="topo_"]').forEach(r => r.onchange = () => {
    const k = r.name.replace('topo_', '');
    state.topology[k] = r.value;
    if (r.value !== 'cluster' && r.value !== 'master-slave' && r.value !== 'sentinel'){
      state.mh[k] = { enabled:false, count:3, master:null, replicas:[null,null], brokers:[null,null,null] };
      if (k === 'kafka') state.mh[k] = { enabled:false, count:3, brokers:[null,null,null] };
      else if (k === 'redis') state.mh[k] = { enabled:false, master:null, replicas:[null,null] };
      else state.mh[k] = { enabled:false, master:null, replicas:[null] };
    }
    prunePx();
    saveLocal();
    const names = { mysql8: 'MySQL 8.0', mysql57: 'MySQL 5.7', redis: 'Redis', kafka: 'Kafka' };
    const modes = {
      mysql8: r.value === 'single' ? 'MySQL 8.0 单机模式' : 'MySQL 8.0 主从模式 (GTID)',
      mysql57: r.value === 'single' ? 'MySQL 5.7 单机模式' : 'MySQL 5.7 主从模式 (GTID)',
      redis: r.value === 'single' ? 'Redis 单机模式' : 'Redis 哨兵高可用',
      kafka: r.value === 'single' ? 'Kafka 单节点模式' : 'Kafka 集群模式 (KRaft + SASL)'
    };
    toast(modes[k] || (names[k] + ' ' + r.value));
    renderSvcGridSync();
  });

  // ---- 事件: 同机/多机切换 ----
  box.querySelectorAll('input[name^="mhmode_"]').forEach(r => r.onchange = () => {
    const k = r.name.replace('mhmode_', '');
    const en = r.value === 'multi';
    state.mh[k] = Object.assign(state.mh[k] || {}, { enabled: en });
    if (en && k === 'kafka' && (state.mh.kafka.brokers||[]).length !== (state.mh.kafka.count||3))
      state.mh.kafka.brokers = Array(state.mh.kafka.count||3).fill(null);
    if (en && k === 'redis' && (state.mh.redis.replicas||[]).length !== 2)
      state.mh.redis.replicas = [null, null];
    if (en && (k === 'mysql8' || k === 'mysql57') && (state.mh[k].replicas||[]).length !== (state.replicas[k]||1))
      state.mh[k].replicas = Array(state.replicas[k]||1).fill(null);
    saveLocal(); renderTopology(); renderDynamic();
    toast(en ? '多机部署: 请在服务器池中完成角色分配' : '同机部署: 所有容器运行在同一台服务器');
  });

  // ---- 事件: 从库数量 ----
  box.querySelectorAll('input[name^="reps_"]').forEach(r => r.onchange = () => {
    const k = r.name.replace('reps_', '');
    state.replicas[k] = +r.value;
    if (!state.mh[k].enabled) state.mh[k].replicas = Array(+r.value).fill(null);
    else state.mh[k].replicas = Array(+r.value).fill(null);
    saveLocal(); renderTopology();
    toast((k === 'mysql8' ? 'MySQL 8.0' : 'MySQL 5.7') + ' 从库数量: ' + r.value);
  });

  // ---- 事件: Kafka 节点数 ----
  box.querySelectorAll('input[name="kafkacnt"]').forEach(r => r.onchange = () => {
    state.mh.kafka.count = +r.value;
    state.mh.kafka.brokers = Array(+r.value).fill(null);
    saveLocal(); renderTopology();
    toast('Kafka 多机节点数: ' + r.value);
  });

  // ---- 事件: 角色分配下拉 ----
  box.querySelectorAll('select[data-mh]').forEach(sel => sel.onchange = () => {
    const [svc, field, idx] = sel.dataset.mh.split(':');
    const v = sel.value === '' ? null : +sel.value;
    if (field === 'master') state.mh[svc].master = v;
    else if (field === 'replicas') state.mh[svc].replicas[+idx] = v;
    else state.mh[svc].brokers[+idx] = v;
    saveLocal();
  });

  // ---- 事件: 读写分离开关(每个主从 MySQL 独立一个 ProxySQL 实例) ----
  box.querySelectorAll('input[data-feat]').forEach(c => c.onchange = () => {
    state.features[c.dataset.feat] = c.checked;
    const nm = c.dataset.feat.endsWith('mysql57') ? 'MySQL 5.7' : 'MySQL 8.0';
    saveLocal(); renderDynamic();
    toast(c.checked ? ('已启用 '+nm+' 主从的读写分离 (独立 ProxySQL 实例, 镜像需补料: proxysql/proxysql 2.6.6)') : ('已关闭 '+nm+' 主从的读写分离'));
  });

  // ---- 事件: 表名大小写不敏感开关 ----
  box.querySelectorAll('input[data-lc]').forEach(c => c.onchange = () => {
    state.features['lower_case_' + c.dataset.lc] = c.checked;
    saveLocal();
    toast(c.checked ? '已开启表名大小写不敏感 (lower_case_table_names=1)' : '已恢复表名大小写敏感 (lower_case_table_names=0)');
  });
}
/* 读写分离只对"已勾选 + 主从形态"的 MySQL 生效; 失去前提时清掉开关和端口, 避免配置残留 */
function pxApplicable(s){
  return selected.has(s) && (state.topology[s] || 'single') === 'master-slave';
}
function prunePx(){
  for (const s of ['mysql8', 'mysql57']){
    if (!selected.has(s)) delete state.features['lower_case_' + s];   // 未勾选 MySQL 不留该配置
    if (pxApplicable(s)) continue;
    delete state.features['proxysql_' + s];
    delete state.ports['proxysql_' + s];
    delete state.ports['proxysql_' + s + '_admin'];
  }
}
/* 目录驱动: 服务不支持当前架构时返回整行双语提示, 支持则返回 null */
function archBlockMsg(key, arch){
  const meta = (CATALOG.services || {})[key];
  if (!meta || (meta.supported_arch || ['amd64']).includes(arch)) return null;
  const lb = trLabel(meta.label);
  return arch === 'arm64'
    ? (lb + ' 不支持 arm64|' + lb + ' has no arm64 image')
    : (lb + ' 不支持 amd64|' + lb + ' has no amd64 image');
}
function toggleSvc(key){
  const why = archBlockMsg(key, $('#arch').value);
  if (why){ toast(why); return; }
  if (selected.has(key)) selected.delete(key); else selected.add(key);
  prunePx();
  renderSvcGridSync();
}
function onArchChange(){
  const toArm = $('#arch').value === 'arm64';
  // 架构切换后目录驱动清理: 移除不支持新架构的已选服务(如 MySQL 5.7 / XXL-Job 在 arm64 下)
  const dropped = [...selected].filter(k => archBlockMsg(k, $('#arch').value));
  dropped.forEach(k => selected.delete(k));
  const hadK8s = toArm && state.cluster.enabled;
  prunePx();
  renderSvcGridSync(); renderClusterCard();
  // 切换后始终给出可见反馈, 避免误以为选择未生效; ARM 下自动取消的项单独说明
  if (toArm && (dropped.length || hadK8s)){
    const why = [hadK8s ? 'K8s 集群暂仅支持 x86_64, 已自动取消勾选' : '',
                 ...dropped.map(k => trLabel((CATALOG.services[k] || {}).label) + ' 不支持 arm64, 已移除')].filter(Boolean).join('; ');
    toast('架构已切换: ARM (aarch64) — ' + why);
  } else {
    toast('架构已切换: ' + (toArm ? 'ARM (aarch64)' : 'x86_64 (amd64)'));
  }
}

/* ================= 动态渲染 ================= */
/* ---- 五步向导引擎 (低频视图同导航) ---- */
let curStep = 1;
/* 页签位置签名: 徽标文本未变且未 resize 时跳过 offsetLeft/Width 读取(强制同步布局,
   每次按键的就绪度刷新都会走到这里)与样式写入(会使布局失效) */
let _pillSig = '';
function movePill(v){
  const tab = document.querySelector('#wizSteps .wtab[data-v="'+v+'"]');
  const pill = document.getElementById('wizPill');
  if (!tab || !pill) return;
  const sig = v + '|' + Array.prototype.map.call(document.querySelectorAll('.wbadge.stepstat'), b => b.textContent).join(',');
  if (sig === _pillSig) return;
  _pillSig = sig;
  pill.style.left = tab.offsetLeft + 'px';
  pill.style.width = tab.offsetWidth + 'px';
}
function openDrawer(id, keep){
  /* keep: 保持打开的抽屉 id —— 详情抽屉压在历史抽屉之上时传 'out',
     关闭详情即回到列表而非主页面; 其余抽屉仍先全关再开 */
  const keepEl = keep ? document.getElementById('dw-' + keep) : null;
  $$('.dw-wrap').forEach(w => {
    if (w === keepEl) return;
    w.classList.add('hidden'); w.classList.remove('closing');
  });
  const el = document.getElementById('dw-' + id);
  if (el) el.classList.remove('hidden');
}
function closeDrawerEl(w, instant){
  if (!w || w.classList.contains('hidden')) return;
  if (instant){ w.classList.add('hidden'); w.classList.remove('closing'); return; }
  if (w.classList.contains('closing')) return;   // 出场动画进行中, 不重复触发
  w.classList.add('closing');
  setTimeout(() => { w.classList.add('hidden'); w.classList.remove('closing'); }, 280);
}
function closeDrawers(instant){
  $$('.dw-wrap').forEach(w => closeDrawerEl(w, instant));
}
/* 只关最上层抽屉(DOM 顺序即层叠顺序): 详情开着时 Esc 回到列表, 否则全关 */
function closeTopDrawer(instant){
  const open = $$('.dw-wrap').filter(w => !w.classList.contains('hidden'));
  if (open.length > 1) closeDrawerEl(open[open.length - 1], instant);
  else closeDrawers(instant);
}
function gotoView(v){
  v = String(v);
  curStep = v;
  $$('.wstep').forEach(w => w.classList.toggle('on', w.dataset.step === v));
  $$('#wizSteps .wtab').forEach(b => {
    const on = b.dataset.v === v;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
  });
  $('#btnPrev').disabled = (v === '1');
  $('#btnNext').disabled = (v === '5');
  $('#btnPreview').style.display = $('#btnPack').style.display = (v === '5') ? '' : 'none';
  movePill(v);
  setTimeout(() => movePill(v), 350);   // 过渡/词条替换落定后按最终页签宽度再校一次
  window.scrollTo(0, 0);
  // 无障碍: 切步后把焦点移到新步骤容器(不滚动), 便于键盘/读屏从新步骤开头继续
  const stepEl = document.querySelector('.wstep[data-step="' + v + '"]');
  if (stepEl){
    if (!stepEl.hasAttribute('tabindex')) stepEl.setAttribute('tabindex', '-1');
    try { stepEl.focus({ preventScroll: true }); } catch(e){ try { stepEl.focus(); } catch(e2){} }
  }
}
const gotoStep = gotoView;
function updateStepBadges(){ refreshReadiness(); }
// 分区序号动态重排: 隐藏的分区不占号, 避免 1→3 跳号
function renumberSections(){
  for (const step of document.querySelectorAll('.wstep')){
    let n = 0;
    for (const card of step.querySelectorAll('.card')){
      const num = card.querySelector('h2 .num');
      if (!num) continue;
      if (card.style.display === 'none'){ continue; }
      num.textContent = ++n;
    }
  }
}
let previewFailed = false;
function refreshStep5Empty(mode){
  const box = $('#step5Empty'); if (!box) return;
  const card = $('#previewCard');
  const hasPreview = card && card.style.display !== 'none';
  box.style.display = hasPreview ? 'none' : '';
  if (hasPreview) return;
  const el = $('#step5EmptyText'); if (!el) return;
  const n = (typeof selected !== 'undefined' && selected.size) || 0;
  const failed = mode === 'error' || previewFailed;
  const key = failed ? 'step5Fail' : (n ? 'step5Ready' : 'step5NoSel');
  el.textContent = t(key, {n:n});
  const fix = $('#step5Fix');
  if (fix){ fix.style.display = failed ? '' : 'none'; fix.textContent = t('step5FixBtn'); }
}
function renderDynamic(){
  const svcs = [...selected];
  const has = svcs.length > 0;
  $('#sec-port').style.display = has ? '' : 'none';
  $('#sec-proxy').style.display = has && selected.has('nginx') ? '' : 'none';
  $('#sec-nginx-conf').style.display = has && selected.has('nginx') ? '' : 'none';
  const hasSecret = CATALOG.secrets.some(it => it.services.some(s => selected.has(s)));
  $('#sec-pwd').style.display  = has && hasSecret ? '' : 'none';
  $('#sec-db').style.display   = has && svcs.some(s => s==='nacos'||s==='xxljob') ? '' : 'none';
  $('#sec-backup').style.display = has && svcs.some(s => ['mysql57','mysql8','postgres','mongodb','mysql_client'].includes(s)) ? '' : 'none';
  const vis = id => { const el = document.getElementById(id); return el && el.style.display !== 'none'; };
  $('#step3Empty').style.display = (vis('sec-port') || vis('sec-proxy') || vis('sec-nginx-conf')) ? 'none' : '';
  $('#step4Empty').style.display = (vis('sec-pwd') || vis('sec-db') || vis('sec-backup')) ? 'none' : '';
  renumberSections();
  refreshStep5Empty();
  renderTopology();
  renderPool();
  renderInfraTopology();

  // ---- 端口映射: host → container ----
  const KAFKA_CLUSTER_PORTS = [
    {key:'kafka_c1', label:'Kafka Broker 1 (SASL)', default:19092, container:9094},
    {key:'kafka_c2', label:'Kafka Broker 2 (SASL)', default:29092, container:9094},
    {key:'kafka_c3', label:'Kafka Broker 3 (SASL)', default:39092, container:9094}
  ];
  const KAFKA_MH_PORTS = [
    {key:'kafka_mh_inter', label:'Kafka 节点互联 (PLAINTEXT)', default:9092, container:9092},
    {key:'kafka_mh_ctrl', label:'Kafka 控制器 (KRaft)', default:9093, container:9093},
    {key:'kafka_mh_sasl', label:'Kafka SASL 对外', default:9094, container:9094}
  ];
  const mhOf = k => ((state.mh || {})[k] || {});
  const mhOn = k => mhOf(k).enabled && ['cluster','master-slave','sentinel'].includes(state.topology[k]);
  const pb = $('#portBox'); pb.innerHTML = '';
  for (const s of svcs){
    const meta = CATALOG.services[s];
    const kCluster = s === 'kafka' && state.topology.kafka === 'cluster';
    const kMulti = kCluster && mhOn('kafka');
    let portDefs = kCluster ? (kMulti ? KAFKA_MH_PORTS : KAFKA_CLUSTER_PORTS) : meta.ports;
    if (s === 'kafka' && kMulti){
      portDefs = portDefs.slice();
      const hint = '<div class="hint" style="margin:4px 0 2px">同一组端口应用到所有 Kafka 节点 (每台独立机器不冲突); 节点分配在「选择中间件」中维护</div>';
      var _kh = hint;   // 注入到 grp 标题后(见下方 html 拼接)
    } else { var _kh = ''; }
    if ((s === 'mysql8' || s === 'mysql57') && (mhOn(s) || state.topology[s] === 'master-slave')){
      const defs = meta.ports.slice();
      defs[0] = Object.assign({}, defs[0], {label:'主库端口|Master port'});
      defs.push({key:s+'_replica',
                 label: mhOn(s) ? '从库端口 (每台从机)|Replica port (each replica host)' : '从库端口|Replica port',
                 default: s === 'mysql8' ? 13308 : 13309, container:3306});
      if (!mhOn(s) && (state.replicas[s]||1) === 2)
        defs.push({key:s+'_replica2', label:'从库2端口|Replica-2 port',
                   default: s === 'mysql8' ? 13310 : 13311, container:3306});
      portDefs = defs;
    }
    if (s === 'redis' && (mhOn('redis') || state.topology.redis === 'sentinel')){
      const defs = meta.ports.slice();
      defs[0] = Object.assign({}, defs[0], {label:'主库端口|Master port'});
      defs.push({key:'redis_replica',
                 label: mhOn('redis') ? '从库端口 (每台从机)|Replica port (each replica host)' : '从库端口|Replica port',
                 default:16380, container:6379});
      if (mhOn('redis'))
        defs.push({key:'redis_sentinel', label:'哨兵端口 (每节点)|Sentinel port (per node)', default:26379, container:26379});
      portDefs = defs;
    }
    if (!portDefs.length && !(state.extra[s]||[]).length) continue;
    let html = '<div class="grp"><h3>'+logoSm(s)+esc(trLabel(meta.label))+(kCluster?' <span class="hint">'+(kMulti?'多机节点端口组':'3 节点集群 · SASL 端口')+'</span>':((mhOn(s))?' <span class="hint">多机 · 角色节点端口</span>':''))+'</h3>'+(_kh||'')+'<div class="map">'+
      '<div class="map-cols"><span></span><span>外部访问端口(宿主机)</span><span></span><span>容器端口</span></div>';
    for (const p of portDefs){
      if (!(p.key in state.ports)) state.ports[p.key] = p.default;
      html += '<div class="map-row">'+
        '<span class="mlabel" title="'+esc(trLabel(p.label))+'">'+esc(trLabel(p.label))+'</span>'+
        '<input type="text" data-port="'+p.key+'" value="'+esc(state.ports[p.key])+'">'+
        '<span class="arrow">→</span>'+
        '<span class="ctn" title="容器内端口">'+(p.container != null ? p.container : '?')+'</span></div>';
    }
    // 自定义映射
    const rows = state.extra[s] = state.extra[s] || [];
    rows.forEach((r, i) => {
      html += '<div class="map-row extra">'+
        '<span class="mlabel">自定义映射</span>'+
        '<input type="text" data-eh="'+s+':'+i+':host" value="'+esc(r.host)+'">'+
        '<span class="arrow">→</span>'+
        '<input type="text" data-eh="'+s+':'+i+':ctn" value="'+esc(r.container)+'">'+
        '<button type="button" class="delrow" data-edel="'+s+':'+i+'">×</button></div>';
    });
    html += '</div><button type="button" class="addport" title="添加自定义端口" aria-label="添加自定义端口" data-eadd="'+s+'">+</button></div>';
    pb.insertAdjacentHTML('beforeend', html);
  }
  // ---- ProxySQL 读写分离端口(每个启用的主从 MySQL 一个实例) ----
  for (const s of ['mysql8', 'mysql57']){
    if (!state.features['proxysql_' + s] || !pxApplicable(s)) continue;
    const nm = s === 'mysql8' ? 'MySQL 8.0' : 'MySQL 5.7';
    const pxDefs = [
      {key:'proxysql_'+s, label:'读写分离入口 ('+nm+' 主从)', default: s === 'mysql8' ? 16033 : 16035, container:6033},
      {key:'proxysql_'+s+'_admin', label:'ProxySQL 管理面 ('+nm+' 主从)', default: s === 'mysql8' ? 16032 : 16034, container:6032}];
    let ph = '<div class="grp"><h3>读写分离 ProxySQL ('+nm+' 主从) <span class="hint">运行在主部署机</span></h3><div class="map">'+
      '<div class="map-cols"><span></span><span>外部访问端口(宿主机)</span><span></span><span>容器端口</span></div>';
    for (const p of pxDefs){
      if (!(p.key in state.ports)) state.ports[p.key] = p.default;
      ph += '<div class="map-row">'+
        '<span class="mlabel" title="'+esc(trLabel(p.label))+'">'+esc(trLabel(p.label))+'</span>'+
        '<input type="text" data-port="'+p.key+'" value="'+esc(state.ports[p.key])+'">'+
        '<span class="arrow">→</span>'+
        '<span class="ctn">'+p.container+'</span></div>';
    }
    ph += '</div><div class="hint">应用连该实例入口端口: 写自动路由到 '+nm+' 主库, SELECT 自动分流到其从库; 管理面端口 (admin/admin) 供运维查看路由规则</div></div>';
    pb.insertAdjacentHTML('beforeend', ph);
  }
  pb.querySelectorAll('input[data-port]').forEach(i => i.oninput = () => { state.ports[i.dataset.port] = i.value; validatePorts(); saveLocal(); });
  const syncExtra = (sel) => {
    const [svc, idx, field] = sel.split(':');
    state.extra[svc][+idx][field === 'host' ? 'host' : 'container'] = pb.querySelector('[data-eh="'+sel+'"]').value;
    validatePorts(); saveLocal();
  };
  pb.querySelectorAll('input[data-eh]').forEach(i => i.oninput = () => syncExtra(i.dataset.eh));
  pb.querySelectorAll('[data-edel]').forEach(b => b.onclick = () => {
    const [svc, idx] = b.dataset.edel.split(':');
    state.extra[svc].splice(+idx, 1); renderDynamic();
  });
  pb.querySelectorAll('[data-eadd]').forEach(b => b.onclick = () => {
    const svc = b.dataset.eadd;
    state.extra[svc] = state.extra[svc] || [];
    state.extra[svc].push({host: '', container: ''});
    renderDynamic();
  });

  renderPwds();
  renderProxy();
  renderNginxConfs();
  renderDb();
  renderBackup();
  // 徽标/就绪度放在 renderDb 之后: state.db 在 renderDb 里才初始化, 先算会误报"待配置"。
  // 先搭长表单锚点导航(要移动 .grp 节点), 再统一算就绪度并刷新当前锚点。
  setupLongForm($('#portBox'), 'port');
  setupLongForm($('#pwdBox'), 'pwd');
  refreshReadiness();
  refreshAnchors();
}

/* ---- Nginx 反向代理向导 ---- */
function pxDefaultSite(){
  return { mode:'static', server_name:'', listen:80, root:'/usr/share/nginx/html/app',
           spa:true, api_prefix:'/api/', api_target:'', strip:true,
           ws:false, ws_path:'/ws/', body_size:'500m', realip:false,
           trusted:'10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16',
           ssl:false, redirect:true, cert_name:'', key_name:'', cert_pem:'', key_pem:'' };
}
function pxListenOptions(cur){
  let opts = CATALOG.services.nginx.ports.map(p => ({v: p.container, t: p.container + ' · 默认映射'}));
  (state.extra.nginx || []).forEach(r => {
    const c = parseInt(r.container, 10);
    if (c && !opts.some(o => +o.v === c)) opts.push({v: c, t: c + ' · 自定义映射'});
  });
  const curN = parseInt(cur, 10);
  if (curN && !opts.some(o => +o.v === curN)) opts.push({v: curN, t: curN + ' · 未映射!'});
  return opts;
}
function pxTargetOptions(){
  let opts = '';
  for (const s of selected){
    const m = CATALOG.services[s];
    const cn = s === 'xxljob' ? 'xxl-job' : s;
    for (const p of (m.ports||[])) opts += '<option value="http://'+cn+':'+(p.container != null ? p.container : '')+'">';
  }
  return opts;
}
/* 前缀改写示例: 随 输入实时更新 */
function pxExample(i){
  const p = state.proxies[i] || {};
  const el = document.querySelector('[data-pxex="'+i+'"]');
  if (!el) return;
  const pre = String(p.api_prefix || '').trim();
  if (p.mode === 'proxy' || !pre || pre === '/' || !p.api_target){ el.style.display = 'none'; return; }
  el.style.display = '';
  el.textContent = p.strip
    ? '示例: 浏览器请求 ' + pre + 'user/1?id=3   →   后端实际收到 /user/1?id=3'
    : '示例: 浏览器请求 ' + pre + 'user/1?id=3   →   后端实际收到 ' + pre + 'user/1?id=3';
}
function renderProxy(){
  const box = $('#proxyBox');
  if (!selected.has('nginx')){ box.innerHTML = ''; return; }
  let html = '';
  state.proxies.forEach((p, i) => {
    html += '<div class="dbbox" data-px="'+i+'">'+
      '<div class="dbhead"><span class="pxidx">'+(i+1)+'</span>'+
      '<input type="text" style="max-width:240px" placeholder="域名, 多个空格分隔; _ 为默认站点" data-pxf="'+i+':server_name" value="'+esc(p.server_name)+'">'+
      '<div class="segs">'+
      '<label><input type="radio" name="pxm_'+i+'" value="static" '+(p.mode!=='proxy'?'checked':'')+'>静态+接口</label>'+
      '<label><input type="radio" name="pxm_'+i+'" value="proxy" '+(p.mode==='proxy'?'checked':'')+'>整站反代</label>'+
      '</div><span style="flex:1"></span>'+
      '<div style="display:flex;align-items:center;gap:8px"><span class="hint">监听(容器端口)</span>'+
      '<select data-pxf="'+i+':listen" style="width:auto;max-width:160px">';
    for (const o of pxListenOptions(p.listen)) html += '<option value="'+o.v+'" '+(+p.listen===+o.v?'selected':'')+'>'+esc(o.t)+'</option>';
    html += '</select></div>'+
      '<button type="button" class="delrow" style="width:32px;height:32px;flex:none" title="删除站点" data-pxdel="'+i+'">×</button>'+
      '</div><div class="dbform" style="margin-top:11px">';
    if (p.mode !== 'proxy'){
      html += '<div class="row" style="gap:12px">'+
        '<div style="flex:2.4;min-width:240px"><label>前端目录 <span class="hint">容器内绝对路径, html 挂载于 /usr/share/nginx/html</span></label><input type="text" data-pxf="'+i+':root" value="'+esc(p.root)+'" placeholder="留空则不托管静态页"></div>'+
        '<div style="max-width:250px"><label>单页应用(SPA)</label><label style="margin:0;font-weight:500;cursor:pointer"><input type="checkbox" data-pxc="'+i+':spa" '+(p.spa?'checked':'')+'> 刷新子路径时回退 index.html</label></div>'+
        '</div>';
      html += '<div class="row" style="gap:12px;margin-top:10px;align-items:end">'+
        '<div style="max-width:150px"><label>接口前缀</label><input type="text" data-pxf="'+i+':api_prefix" value="'+esc(p.api_prefix)+'" placeholder="留空不代理"></div>'+
        '<div style="flex:2;min-width:220px"><label>后端地址 <span class="hint">http://服务名:容器端口</span></label><input type="text" list="pxTargets" data-pxf="'+i+':api_target" value="'+esc(p.api_target)+'" placeholder="http://xxl-job:8080"></div>'+
        '<div style="max-width:200px"><label>转发时去掉前缀</label><label style="margin:0;font-weight:500;cursor:pointer"><input type="checkbox" data-pxc="'+i+':strip" '+(p.strip?'checked':'')+'> 后端收到的路径不含前缀</label></div>'+
        '</div><div class="pxexample" data-pxex="'+i+'" style="display:none"></div>';
    } else {
      html += '<div class="row" style="gap:12px;align-items:end">'+
        '<div style="flex:2;min-width:260px"><label>后端地址 <span class="hint">整站所有路径转发到该服务</span></label><input type="text" list="pxTargets" data-pxf="'+i+':api_target" value="'+esc(p.api_target)+'" placeholder="http://nacos:8848"></div>'+
        '</div>';
    }
    html += '<div class="row" style="gap:12px;margin-top:10px;align-items:end">'+
      '<div style="display:flex;gap:10px;align-items:end"><div><label>WebSocket</label>'+
      '<label style="margin:0;font-weight:500;cursor:pointer;white-space:nowrap"><input type="checkbox" data-pxc="'+i+':ws" '+(p.ws?'checked':'')+'> 启用</label></div>'+
      '<input type="text" style="width:120px" data-pxf="'+i+':ws_path" value="'+esc(p.ws_path)+'"'+(p.ws?'':' disabled')+'></div>'+
      '<div style="max-width:130px"><label>上传限制</label><input type="text" data-pxf="'+i+':body_size" value="'+esc(p.body_size)+'"></div>'+
      '<div><label>HTTPS 证书</label><label style="margin:0;font-weight:500;cursor:pointer;white-space:nowrap"><input type="checkbox" data-pxc="'+i+':ssl" '+(p.ssl?'checked':'')+'> 上传证书, 部署即配好 SSL</label></div>'+
      '<div style="flex:1"></div>'+
      '<div><label>真实IP还原</label><label style="margin:0;font-weight:500;cursor:pointer;white-space:nowrap"><input type="checkbox" data-pxc="'+i+':realip" '+(p.realip?'checked':'')+'> 前面有 CDN/负载均衡时勾选</label></div>'+
      '</div>';
    if (p.ssl){
      html += '<div class="pxsub"><div class="row" style="gap:14px;align-items:end">'+
        '<div style="flex:1;min-width:230px"><label>证书文件 <span class="hint">fullchain.pem / .crt(含中间证书)</span></label>'+
        '<input type="file" accept=".pem,.crt,.cer" data-pxfile="'+i+':cert"></div>'+
        '<div style="flex:1;min-width:230px"><label>私钥文件 <span class="hint">.key(暂不支持加密私钥)</span></label>'+
        '<input type="file" accept=".key,.pem" data-pxfile="'+i+':key"></div>'+
        '<div style="max-width:190px"><label>HTTP 跳转</label><label style="margin:0;font-weight:500;cursor:pointer;white-space:nowrap"><input type="checkbox" data-pxc="'+i+':redirect" '+(p.redirect?'checked':'')+'> 80 端口 301 到 https</label></div>'+
        '</div><div class="hint" style="margin-top:8px" data-pxssl="'+i+'">'+pxSslStatus(p)+'</div></div>';
    }
    if (p.realip){
      html += '<div class="pxsub"><label>可信代理网段 <span class="hint">CIDR, 逗号或换行分隔; 只有这些来源的 XFF 头会被采信, 还原出的 IP 写入 $remote_addr 与日志</span></label>'+
        '<textarea rows="2" data-pxf="'+i+':trusted">'+esc(p.trusted)+'</textarea></div>';
    }
    html += '</div></div>';
  });
  html += '<datalist id="pxTargets">'+pxTargetOptions()+'</datalist>';
  html += '<button type="button" class="addport wide" data-pxadd>+ 添加站点</button>';
  html += '<div class="hint" style="margin-top:10px">生成的配置自动包含代理优化: upstream 长连接复用(keepalive) · 连接/读写超时 · 响应缓冲 · X-Real-IP / X-Forwarded-* 透传 · WebSocket 升级; gzip 与安全响应头已在 nginx.conf 全局开启。证书随包分发到 nginx/ssl/, 挂载于容器 /etc/nginx/ssl。</div>';
  box.innerHTML = html;
  state.proxies.forEach((_, i) => pxExample(i));

  const addSite = () => { state.proxies.push(pxDefaultSite()); saveLocal(); renderProxy(); };
  box.querySelectorAll('[data-pxadd]').forEach(b => b.onclick = addSite);
  box.querySelectorAll('[data-pxdel]').forEach(b => b.onclick = () => {
    state.proxies.splice(+b.dataset.pxdel, 1); saveLocal(); renderProxy();
  });
  box.querySelectorAll('input[name^=pxm]').forEach(r => r.onchange = () => {
    state.proxies[+r.name.slice(4)].mode = r.value; saveLocal(); withFocus(renderProxy);
  });
  box.querySelectorAll('[data-pxf]').forEach(n => {
    const [i, f] = n.dataset.pxf.split(':');
    const apply = () => {
      let v = n.value;
      if (f === 'listen') v = parseInt(v, 10) || 80;
      state.proxies[+i][f] = v;
      if (f === 'api_prefix' || f === 'api_target') pxExample(+i);
      saveLocal();
    };
    n.oninput = apply;
    if (n.tagName === 'SELECT' || n.tagName === 'TEXTAREA') n.onchange = apply;
  });
  box.querySelectorAll('[data-pxc]').forEach(c => {
    const [i, f] = c.dataset.pxc.split(':');
    c.onchange = () => {
      state.proxies[+i][f] = c.checked;
      if (f === 'ws'){
        const w = box.querySelector('[data-pxf="'+i+':ws_path"]'); if (w) w.disabled = !c.checked;
      }
      if (f === 'api_prefix' || f === 'strip') pxExample(+i);
      saveLocal();
      if (f === 'realip' || f === 'ssl') withFocus(renderProxy);   // 子面板按需出现
    };
  });
  // 证书文件读取(文本 PEM, 存进配置随包分发)
  box.querySelectorAll('[data-pxfile]').forEach(inp => inp.onchange = () => {
    const [i, kind] = inp.dataset.pxfile.split(':');
    const f = inp.files && inp.files[0];
    if (!f) return;
    if (f.size > 200 * 1024){ toast('证书文件过大(>200KB), 请确认选对了文件'); inp.value = ''; return; }
    const rd = new FileReader();
    rd.onload = () => {
      const p = state.proxies[+i];
      if (kind === 'cert'){ p.cert_pem = String(rd.result); p.cert_name = f.name; }
      else { p.key_pem = String(rd.result); p.key_name = f.name; }
      const st = box.querySelector('[data-pxssl="'+i+'"]');
      if (st) st.textContent = pxSslStatus(p);
      saveLocal();
      toast('已读取 ' + f.name);
    };
    rd.readAsText(f);
  });
}
function pxSslStatus(p){
  const c = p.cert_pem ? '证书 ' + (p.cert_name || '已加载') + ' ✓' : '证书未选择';
  const k = p.key_pem ? '私钥 ' + (p.key_name || '已加载') + ' ✓' : '私钥未选择';
  return '已加载: ' + c + ' · ' + k;
}

/* ---- NGINX 子配置(自定义 conf.d 片段, 每段一个文件直接粘贴) ---- */
function renderNginxConfs(){
  const box = $('#nginxConfBox');
  if (!box) return;
  if (!selected.has('nginx')){ box.innerHTML = ''; return; }
  const rows = state.nginxConfs = state.nginxConfs || [];
  let html = '';
  rows.forEach((r, i) => {
    html += '<div class="dbbox" data-nxc="'+i+'">'+
      '<div class="dbhead"><span class="hint mono" style="white-space:nowrap">/etc/nginx/conf.d/</span>'+
      '<input type="text" style="max-width:220px" placeholder="'+esc(t('nginxConfNamePh'))+'" data-nxf="'+i+':name" value="'+esc(r.name)+'">'+
      '<span class="hint mono">.conf</span><span style="flex:1"></span>'+
      '<button type="button" class="delrow" style="width:32px;height:32px;flex:none" title="'+esc(t('nginxConfDel'))+'" data-nxdel="'+i+'">×</button>'+
      '</div>'+
      '<textarea rows="9" spellcheck="false" style="width:100%;margin-top:10px" placeholder="'+esc(t('nginxConfContentPh'))+'" data-nxf="'+i+':content">'+esc(r.content)+'</textarea>'+
      '</div>';
  });
  html += '<button type="button" class="addport wide" data-nxadd>+ ' + esc(t('nginxConfAdd')) + '</button>';
  html += '<div class="hint" style="margin-top:10px">'+esc(t('nginxConfHint'))+'</div>';
  box.innerHTML = html;
  box.querySelectorAll('[data-nxadd]').forEach(b => b.onclick = () => {
    state.nginxConfs.push({name: '', content: ''}); saveLocal(); renderNginxConfs();
    const inputs = box.querySelectorAll('[data-nxf$=":name"]');
    if (inputs.length){ const last = inputs[inputs.length-1]; last.focus(); }
  });
  box.querySelectorAll('[data-nxdel]').forEach(b => b.onclick = () => {
    state.nginxConfs.splice(+b.dataset.nxdel, 1); saveLocal(); renderNginxConfs();
  });
  box.querySelectorAll('[data-nxf]').forEach(n => {
    const [i, f] = n.dataset.nxf.split(':');
    n.oninput = () => { state.nginxConfs[+i][f] = n.value; saveLocal(); };
  });
}

/* ---- 数据库备份策略(每种数据库独立 开关/星期/时间/保留份数) ---- */
const BK_ENGINES = {
  mysql: { name: 'MySQL', svcs: ['mysql57', 'mysql8'],
           hint: 'MySQL: mysqldump --single-transaction, 排除系统库, 每库一个 .sql.gz|MySQL: mysqldump --single-transaction, system DBs excluded, one .sql.gz per DB' },
  mysql_ext: { name: '外部 MySQL|External MySQL', svcs: ['mysql_client'],
           hint: '外部 MySQL: 经 mysql_client 容器远程 mysqldump 备份外部实例, 按库导出, 连接信息随 backup.conf 落盘(600)|External MySQL: remote mysqldump of an external instance via the mysql_client container, one file per DB; connection info stored in backup.conf (mode 600)' },
  pg:    { name: 'PostgreSQL', svcs: ['postgres'],
           hint: 'PostgreSQL: pg_dump 按库导出, 每库一个 .sql.gz|PostgreSQL: pg_dump, one .sql.gz per DB' },
  mongo: { name: 'MongoDB', svcs: ['mongodb'],
           hint: 'MongoDB: mongodump --archive --gzip, 每库一个 .archive|MongoDB: mongodump --archive --gzip, one .archive per DB' }
};
// 兼容旧版单一计划({enabled,days,hour,keep,dir}) -> 新版 {dir, engines:{mysql,pg,mongo}}
function normBackup(sb){
  const b = sb || {};
  const leg = Array.isArray(b.days)
    ? { enabled: b.enabled !== false, days: b.days.map(Number), hour: b.hour != null ? +b.hour : 3, keep: b.keep || 7 }
    : null;
  const src = b.engines || {};
  const engines = {};
  for (const k of Object.keys(BK_ENGINES)){
    const e = src[k] || {};
    // mysql_ext 是明确的开关且依赖连接信息, 默认必须关(也不随旧版单一计划迁移启用),
    // 否则全新页面会因空密码被打包校验阻断
    const defOn = k === 'mysql_ext' ? false : true;
    engines[k] = {
      enabled: e.enabled != null ? !!e.enabled : (leg && k !== 'mysql_ext' ? leg.enabled : defOn),
      days: Array.isArray(e.days) ? e.days.map(Number) : (leg ? leg.days.slice() : [1,2,3,4,5,6,7]),
      hour: e.hour != null ? +e.hour : (leg ? leg.hour : 3),
      keep: e.keep || (leg ? leg.keep : 7)
    };
    if (k === 'mysql_ext'){
      // 外部库连接信息: 引擎级字段, 随 backup.conf 落盘
      engines[k].host = e.host || '127.0.0.1';
      engines[k].port = e.port || 3306;
      engines[k].user = e.user || 'root';
      engines[k].password = e.password || '';
    }
  }
  return { dir: b.dir || '/data/backup/db', engines: engines };
}
function renderBackup(){
  const box = $('#backupBox');
  state.backup = normBackup(state.backup);
  const b = state.backup;
  const sep = LANG === 'en' ? '; ' : '；';
  const active = Object.keys(BK_ENGINES).filter(k => BK_ENGINES[k].svcs.some(s => selected.has(s)));
  let html = '<div class="map-row" style="grid-template-columns:150px 1fr">'+
    '<span class="mlabel">'+trLabel('备份目录|Backup dir')+'</span><div><input type="text" id="bkDir" value="'+esc(b.dir)+'">'+
    '<div class="hint" style="margin-top:4px">'+trLabel('备份根目录, 每种数据库各自存子目录|Backup root; each DB engine stores its own sub-directory')+'</div></div></div>';
  for (const k of active){
    const e = b.engines[k];
    html += '<div class="dbbox" style="margin-top:13px"><div class="dbhead"><b>'+trLabel(BK_ENGINES[k].name)+'</b>'+
      '<label style="font-weight:500;cursor:pointer;margin-left:auto"><input type="checkbox" data-bken="'+k+'" '+(e.enabled?'checked':'')+'> '+trLabel('启用该库备份|Enable backup')+'</label></div>'+
      '<div data-bkdet="'+k+'" style="margin-top:10px;'+(e.enabled?'':'opacity:.45;pointer-events:none')+'">';
    if (k === 'mysql_ext'){
      html += '<div class="row" style="margin-top:2px">'+
        '<div><label>'+trLabel('外部库地址|DB host')+'</label><input type="text" data-bx="host" value="'+esc(e.host)+'" style="max-width:220px"></div>'+
        '<div style="max-width:120px"><label>'+trLabel('端口|Port')+'</label><input type="text" data-bx="port" value="'+esc(e.port)+'"></div>'+
        '<div style="max-width:160px"><label>'+trLabel('账号|User')+'</label><input type="text" data-bx="user" value="'+esc(e.user)+'"></div>'+
        '<div style="max-width:200px"><label>'+trLabel('密码|Password')+'</label><input type="password" data-bx="password" value="'+esc(e.password)+'"></div></div>'+
        '<div class="hint" style="margin-top:6px">'+trLabel('备份该实例的全部业务库(排除系统库); 127.0.0.1 即本机(host 网络); 恢复: ./restore.sh mysql_ext <库名>|Backs up all business DBs of that instance (system DBs excluded); 127.0.0.1 = this host (host network); restore: ./restore.sh mysql_ext <db>')+'</div>';
    }
    html += '<label>'+trLabel('备份日|Backup days')+' <span class="hint">'+trLabel('可多选|multi-select')+'</span></label>'+
      '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><div class="segs">';
    for (let d=1; d<=7; d++) html += '<label><input type="checkbox" data-bkd="'+k+':'+d+'" '+(e.days.includes(d)?'checked':'')+'>'+WEEK[d]+'</label>';
    html += '</div>'+
      '<button type="button" class="mini" data-bkq="'+k+':every">'+trLabel('每天|Every day')+'</button>'+
      '<button type="button" class="mini" data-bkq="'+k+':week">'+trLabel('工作日|Weekdays')+'</button></div>';
    html += '<div class="row" style="margin-top:12px">'+
      '<div style="max-width:150px"><label>'+trLabel('备份时间|Backup time')+'</label><select data-bkhour="'+k+'">';
    for (let h=0; h<24; h++) html += '<option value="'+h+'" '+(e.hour===h?'selected':'')+'>'+String(h).padStart(2,'0')+':00</option>';
    html += '</select></div>'+
      '<div style="max-width:170px"><label>'+trLabel('每库保留份数|Copies kept per DB')+'</label><input type="text" data-bkkeep="'+k+'" value="'+esc(e.keep)+'"></div></div>';
    html += '</div></div>';
  }
  html += '<div class="hint" style="margin-top:10px">' + active.map(k => trLabel(BK_ENGINES[k].hint)).join(sep) + sep
        + trLabel('超出保留份数自动轮转删除|oldest files rotated out beyond retention') + '</div>';
  box.innerHTML = html;

  const dir = box.querySelector('#bkDir'); if (dir) dir.oninput = () => { b.dir = dir.value; saveLocal(); };
  for (const k of active){
    const e = b.engines[k];
    box.querySelector('[data-bken="'+k+'"]').onchange = ev => {
      e.enabled = ev.target.checked; saveLocal(); withFocus(renderBackup);
    };
    box.querySelectorAll('[data-bkd^="'+k+':"]').forEach(c => c.onchange = () => {
      const d = +c.dataset.bkd.split(':')[1];
      if (c.checked){ if (!e.days.includes(d)) e.days.push(d); }
      else e.days = e.days.filter(x => x !== d);
      saveLocal();
    });
    box.querySelectorAll('[data-bkq^="'+k+':"]').forEach(btn => btn.onclick = () => {
      const mode = btn.dataset.bkq.split(':')[1];
      e.days = mode === 'every' ? [1,2,3,4,5,6,7] : [1,2,3,4,5];
      saveLocal(); withFocus(renderBackup);
      toast(mode === 'every' ? trLabel('已选每天备份|Daily backup selected') : trLabel('已选工作日备份|Weekday backup selected'));
    });
    const h = box.querySelector('[data-bkhour="'+k+'"]'); if (h) h.onchange = () => { e.hour = +h.value; saveLocal(); };
    const kp = box.querySelector('[data-bkkeep="'+k+'"]'); if (kp) kp.oninput = () => { e.keep = kp.value; saveLocal(); };
    if (k === 'mysql_ext'){
      box.querySelectorAll('[data-bx]').forEach(i => i.oninput = () => {
        e[i.dataset.bx] = i.value; saveLocal();
      });
    }
  }
}

function renderPwds(){
  const wb = $('#pwdBox'); wb.innerHTML = '';
  const done = new Set();
  for (const item of CATALOG.secrets){
    if (!item.services.some(s => selected.has(s)) || done.has(item.key)) continue;
    done.add(item.key);
    if (!(item.key in state.secrets)) state.secrets[item.key] = item.default;
    const isToken = item.type === 'nacos_token';
    const isUser  = item.secret === false;
    const isPwd   = !isUser && !isToken;   // 真正的密码: 才有 显示/随机/强度
    const type = isPwd ? 'password' : 'text';
    const showBtn = isPwd ? '<button type="button" class="mini" data-show="'+item.key+'">显示</button>' : '';
    const genBtn  = isUser ? '' : '<button type="button" class="mini" data-gen="'+item.key+'" data-token="'+(isToken?1:0)+'">随机</button>';
    const st = isPwd ? '<span class="strength s'+pwStrength(state.secrets[item.key])+'" data-str="'+item.key+'"><i></i><i></i><i></i><i></i><em>'+strLabel(pwStrength(state.secrets[item.key]))+'</em></span>' : '<span></span>';
    let html = '<div class="grp"><h3>'+esc(trLabel(item.label))+'</h3><div class="pwline">'+
      '<div class="pwrow">'+
      '<input type="'+type+'" data-sec="'+item.key+'" value="'+esc(state.secrets[item.key])+'"'+(isUser?' autocomplete="off" spellcheck="false"':'')+'>'+
      showBtn + genBtn +
      '</div>'+
      st + '</div>';
    if (isPwd){
      const s0 = pwStrength(state.secrets[item.key]);
      html += '<div class="str-rule'+(s0 < 3 ? ' bad' : '')+'" data-str-rule="'+item.key+'">'+esc(strRule(s0))+'</div>';
    }
    html += '</div>';
    wb.insertAdjacentHTML('beforeend', html);
  }
  const hints = [];
  if (selected.has('xxljob')) hints.push('* XXL-Job 控制台初始账号 admin, 初始密码即上面登记的 XXL-Job admin 密码(打包时按该值初始化 SQL), 登录后请修改');
  if (selected.has('nacos'))  hints.push('* Nacos 控制台密码为初始登记值, 部署后请登录控制台改为自己要用的密码; .env 中该值仅作登记');
  if (hints.length) wb.insertAdjacentHTML('beforeend', '<div class="hint" style="margin-top:10px">'+hints.join('<br>')+'</div>');
  wb.querySelectorAll('input').forEach(i => i.oninput = () => {
    state.secrets[i.dataset.sec] = i.value;
    if (i.type === 'password' || document.querySelector('.strength[data-str="'+i.dataset.sec+'"]')) syncStrength(i.dataset.sec);
    saveLocal();
  });
  wb.querySelectorAll('[data-show]').forEach(b => b.onclick = () => {
    const inp = wb.querySelector('input[data-sec='+b.dataset.show+']');
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password'; b.textContent = show ? '隐藏' : '显示';
  });
  wb.querySelectorAll('[data-gen]').forEach(b => b.onclick = () => {
    const v = b.dataset.token === '1' ? randToken() : randPwd(16);
    state.secrets[b.dataset.gen] = v;
    const inp = wb.querySelector('input[data-sec='+b.dataset.gen+']');
    inp.value = v; inp.type = 'text';
    const sb = wb.querySelector('[data-show='+b.dataset.gen+']'); if (sb) sb.textContent = '隐藏';
    syncStrength(b.dataset.gen);
    saveLocal();
  });
}
function strLabel(s){
  return ['','弱','一般','良好','强'][s] || '';
}
function strRule(s){
  // s 取 1..4(弱/一般/良好/强), 数组无占位下标, 必须按 s-1 取;
  // 曾按 [s] 取导致整体错一位: 良好显示"符合推荐强度", 强反而越界回退成弱级建议"≥8 位..."
  return [t('strRule1'), t('strRule2'), t('strRule3'), t('strRule4')][s - 1] || t('strRule1');
}
function syncStrength(key){
  const bar = document.querySelector('.strength[data-str="'+key+'"]');
  if (!bar) return;
  const s = pwStrength(state.secrets[key] || '');
  bar.className = 'strength s' + s;
  bar.querySelector('em').textContent = strLabel(s);
  const rule = document.querySelector('.str-rule[data-str-rule="'+key+'"]');
  if (rule){ rule.textContent = strRule(s); rule.classList.toggle('bad', s < 3); }
}

/* ---- 数据库 ---- */
function renderDb(){
  const box = $('#dbBox'); box.innerHTML = '';
  const localMysqls = ['mysql57','mysql8'].filter(s => selected.has(s));
  for (const app of ['nacos','xxljob']){
    if (!selected.has(app)) continue;
    const schemaDefault = app === 'nacos' ? 'nacos' : 'xxl_job';
    const conf = state.db[app] || {};
    conf.mode = conf.mode || (localMysqls.length ? 'local' : 'external');
    if (conf.mode === 'local' && !localMysqls.length){
      conf.mode = 'external';
      toast(trLabel(CATALOG.services[app].label) + (LANG === 'en' ? ': MySQL not selected, switched to external database' : ': 本次未部署 MySQL, 已改为使用外部数据库'));
    }
    conf.local_svc = conf.local_svc || (localMysqls.includes('mysql8') ? 'mysql8' : (localMysqls[0] || ''));
    conf.schema = conf.schema || schemaDefault;
    conf.host = conf.host || '127.0.0.1'; conf.port = conf.port || 3306;
    conf.user = conf.user || 'root'; conf.password = conf.password || '';
    state.db[app] = conf;

    let html = '<div class="dbbox" data-app="'+app+'"><div class="dbhead"><b>'+esc(CATALOG.services[app].label)+'</b>'+
      '<div class="segs">'+
      '<label class="'+(localMysqls.length?'':'dis')+'"><input type="radio" name="dbm_'+app+'" value="local" '+(conf.mode==='local'?'checked':'')+(localMysqls.length?'':' disabled')+'>使用本次部署的 MySQL</label>'+
      '<label><input type="radio" name="dbm_'+app+'" value="external" '+(conf.mode==='external'?'checked':'')+'>使用外部数据库</label>'+
      '</div></div><div class="dbform">';
    if (conf.mode === 'local'){
      html += '<div class="row">';
      if (localMysqls.length > 1){
        html += '<div><label>使用哪个 MySQL</label><select data-dblsvc="'+app+'">';
        for (const m of localMysqls) html += '<option value="'+m+'" '+(conf.local_svc===m?'selected':'')+'>'+esc(CATALOG.services[m].label)+'</option>';
        html += '</select></div>';
      } else {
        html += '<div><label>MySQL 服务</label><input type="text" value="'+esc(CATALOG.services[localMysqls[0]].label)+'" disabled></div>';
      }
      html += '<div><label>库名</label><input type="text" data-dbschema="'+app+'" value="'+esc(conf.schema)+'"></div>'+
              '<div><label>连接账号</label><input type="text" value="'+esc(trText('root (自动使用 root 密码)'))+'" disabled></div>'+
              '</div><div class="hint" style="margin-top:8px">建库建表 SQL 会在首次启动时自动导入, 幂等可重跑</div>';
    } else {
      html += '<div class="row">'+
        '<div style="flex:2.2"><label>数据库地址 <span class="hint">127.0.0.1 自动改写 host-gateway</span></label><input type="text" data-dbhost="'+app+'" value="'+esc(conf.host)+'"></div>'+
        '<div style="max-width:120px;min-width:100px"><label>端口</label><input type="text" data-dbport="'+app+'" value="'+esc(conf.port)+'"></div>'+
        '</div><div class="row" style="margin-top:12px">'+
        '<div><label>库名</label><input type="text" data-dbschema="'+app+'" value="'+esc(conf.schema)+'"></div>'+
        '<div><label>账号</label><input type="text" data-dbuser="'+app+'" value="'+esc(conf.user)+'"></div>'+
        '<div><label>密码</label><input type="password" data-dbpass="'+app+'" value="'+esc(conf.password)+'"></div>'+
        '</div><div class="hint" style="margin-top:8px">部署时先测连再建库建表(已存在则跳过)</div>';
    }
    html += '</div></div>';
    box.insertAdjacentHTML('beforeend', html);
  }
  for (const app of Object.keys(state.db).filter(a => state.db[a] && selected.has(a))){
    const el = document.querySelector('.dbbox[data-app="'+app+'"]'); if (!el) continue;
    const conf = state.db[app];
    el.querySelectorAll('input[name=dbm_'+app+']').forEach(r => r.onchange = () => {
      conf.mode = r.value; saveLocal(); renderDb();
    });
    const sel = el.querySelector('[data-dblsvc]'); if (sel) sel.onchange = () => { conf.local_svc = sel.value; saveLocal(); };
    const bind = (attr, key) => { const n = el.querySelector(attr); if (n) n.oninput = () => { conf[key] = n.value; saveLocal(); }; };
    bind('[data-dbhost]','host'); bind('[data-dbport]','port'); bind('[data-dbschema]','schema');
    bind('[data-dbuser]','user'); bind('[data-dbpass]','password');
  }
}

/* ---- 端口冲突实时校验(仅宿主机端口查重; 容器端口只做合法性) ----
   多机部署的服务跑在不同机器上(主/从/哨兵各占一台, Kafka 多机节点组每台一致),
   同端口合法, 与打包校验(服务级 mh 豁免 + mh_node_keys + kafka_mh_ 前缀)同口径, 不标红 */
function mhPortExempt(key){
  const mh = state.mh || {};
  const on = s => !!(mh[s] && mh[s].enabled && ['master-slave','sentinel','cluster'].includes(state.topology[s]));
  key = String(key || '');
  if (key.indexOf('kafka_mh_') === 0) return true;
  if (key === 'mysql8' || key === 'mysql8_replica') return on('mysql8');
  if (key === 'mysql57' || key === 'mysql57_replica') return on('mysql57');
  if (key === 'redis' || key === 'redis_replica' || key === 'redis_sentinel') return on('redis');
  return false;
}
function validatePorts(){
  const seen = {};   // 宿主机端口 -> 代表元素
  const mark = (el, ok) => { el.classList.toggle('bad', !ok); el.title = ok ? '' : '端口不合法或冲突'; };
  const reg = (el, raw, isHost) => {
    const n = parseInt(raw, 10);
    const valid = /^\d+$/.test(String(raw).trim()) && n >= 1 && n <= 65535;
    if (!valid){ mark(el, false); return; }
    if (isHost){
      if (mhPortExempt(el.dataset.port)){ mark(el, true); return; }
      if (seen[n]){ mark(el, false); if (seen[n] !== el) mark(seen[n], false); }
      else { seen[n] = el; mark(el, true); }
    } else mark(el, true);
  };
  $$('#portBox input[data-port]').forEach(el => reg(el, state.ports[el.dataset.port], true));
  $$('#portBox input[data-eh]').forEach(el => {
    const [svc, idx, field] = el.dataset.eh.split(':');
    reg(el, state.extra[svc][+idx][field === 'host' ? 'host' : 'container'], field === 'host');
  });
}

function updateStat(){ refreshReadiness(); }

/* ================= 配置 导入/导出/恢复 ================= */
// 点「+ 添加自定义端口」会先落一条空白占位行; 生成配置时丢掉两列都为空的行,
// 避免用户还没填就被后端判为非法端口(只填一半仍保留, 由后端提示补全)。
function cleanExtraPorts(src){
  const out = {};
  Object.keys(src || {}).forEach(k => {
    const rows = (src[k] || []).filter(r =>
      String(r.host == null ? '' : r.host).trim() !== '' ||
      String(r.container == null ? '' : r.container).trim() !== '');
    if (rows.length) out[k] = rows;
  });
  return out;
}
function buildConfig(){
  return {
    schema_version: 1,
    project: $('#project').value.trim(),
    arch: $('#arch').value,
    lang: LANG,
    services: [...selected],
    ports: {...state.ports},
    service_versions: deepClone(state.service_versions || {}),
    secrets: {...state.secrets},
    deploy_dir: $('#deploy_dir').value.trim(),
    docker_data_root: $('#data_root').value.trim(),
    registry_mirrors: $('#mirrors').value.split('\n').map(s=>s.trim()).filter(Boolean),
    extra_ports: deepClone(cleanExtraPorts(state.extra)),
    backup: deepClone(normBackup(state.backup)),
    db: deepClone(state.db),
    topology: deepClone(state.topology || {}),
    servers: deepClone(state.servers || []),
    java: deepClone(state.java || {}),
    multihost: (() => {
      const out = {};
      for (const k of Object.keys(state.mh || {})){
        const m = state.mh[k] || {};
        if (!m.enabled) continue;
        if (k === 'kafka') out.kafka = { enabled:true, count: m.count || 3, brokers: m.brokers || [] };
        else out[k] = { enabled:true, master: m.master, replicas: m.replicas || [] };
      }
      return out;
    })(),
    replicas: deepClone(state.replicas || {}),
    features: deepClone(state.features || {}),
    cluster: deepClone(state.cluster || {enabled:false}),
    proxies: state.proxies.map(p => {
      const o = deepClone(p);
      o.trusted_proxies = p.realip ? String(p.trusted||'').split(/[\s,]+/).filter(Boolean) : [];
      return o;
    }),
    // NGINX 子配置: 与自定义端口行同口径, 名称与内容全空的占位行不入配置(只填一半保留, 由后端提示)
    nginx_extra_confs: (state.nginxConfs || []).map(r => ({
      name: String(r.name == null ? '' : r.name).trim(),
      content: String(r.content == null ? '' : r.content)
    })).filter(r => r.name !== '' || r.content.trim() !== ''),
  };
}
function applyConfig(cfg){
  $('#project').value = cfg.project || 'demo';
  $('#arch').value = cfg.arch === 'arm64' ? 'arm64' : 'amd64';
  $('#deploy_dir').value = cfg.deploy_dir || '/data/middleware';
  $('#data_root').value = cfg.docker_data_root || '/data/docker';
  $('#mirrors').value = ((cfg.registry_mirrors && cfg.registry_mirrors.length) ? cfg.registry_mirrors
    : (CATALOG.defaults.registry_mirrors || [])).join('\n');
  selected.clear(); (cfg.services || []).forEach(s => selected.add(s));
  Object.keys(state.service_versions).forEach(k => delete state.service_versions[k]);
  Object.assign(state.service_versions, cfg.service_versions || {});
  Object.keys(state.ports).forEach(k => delete state.ports[k]); Object.assign(state.ports, cfg.ports || {});
  Object.keys(state.secrets).forEach(k => delete state.secrets[k]); Object.assign(state.secrets, cfg.secrets || {});
  Object.keys(state.db).forEach(k => delete state.db[k]); Object.assign(state.db, cfg.db || {});
  Object.keys(state.extra).forEach(k => delete state.extra[k]);
  const xp = cfg.extra_ports || {};
  for (const k of Object.keys(xp)) state.extra[k] = xp[k];
  state.topology = Object.assign({ mysql8: 'single', mysql57: 'single', redis: 'single', kafka: 'single' }, cfg.topology || {});
  state.servers = (Array.isArray(cfg.servers) ? cfg.servers : []).map(v =>
    Object.assign({ name: '', user: 'root', ip: '', ssh: 22, pass: '' }, v || {}));
  // Java 运行时: 旧配置无 java 键 -> 默认关闭; 恢复时归一化(版本防空/默认版本合法性/目标类型/安装目录)
  state.java = Object.assign({ enabled: false, versions: ['17'], default: '17', install_dir: '/data/java', targets: ['local'] }, cfg.java || {});
  state.java.install_dir = String(state.java.install_dir || '/data/java').trim() || '/data/java';
  state.java.versions = (Array.isArray(state.java.versions) ? state.java.versions : ['17']).map(String)
    .filter(v => jmajorsOrder().includes(v));
  if (!state.java.versions.length) state.java.versions = ['17'];
  state.java.versions.sort((a,b) => jmajorsOrder().indexOf(a) - jmajorsOrder().indexOf(b));
  if (!state.java.versions.includes(state.java.default))
    state.java.default = state.java.versions[state.java.versions.length - 1];
  state.java.targets = (Array.isArray(state.java.targets) ? state.java.targets : ['local'])
    .map(t => t === 'local' ? 'local' : +t).filter(t => t === 'local' || t < state.servers.length);
  if (!state.java.targets.length) state.java.targets = ['local'];
  const mhIn = cfg.multihost || {};
  state.mh = {
    kafka: Object.assign({ enabled:false, count:3, brokers:[null,null,null] }, mhIn.kafka || {}),
    mysql8: Object.assign({ enabled:false, master:null, replicas:[null] }, mhIn.mysql8 || {}),
    mysql57: Object.assign({ enabled:false, master:null, replicas:[null] }, mhIn.mysql57 || {}),
    redis: Object.assign({ enabled:false, master:null, replicas:[null,null] }, mhIn.redis || {}),
  };
  state.replicas = Object.assign({ mysql8: 1, mysql57: 1 }, cfg.replicas || {});
  state.features = Object.assign({}, cfg.features || {});
  // 旧版单布尔读写分离迁移为按实例开关; 旧单实例端口迁移到 mysql8 实例(与打包校验同口径)
  if (cfg.features && cfg.features.proxysql === true && cfg.features.proxysql_mysql8 === undefined){
    state.features.proxysql_mysql8 = true; state.features.proxysql_mysql57 = true;
  }
  if (cfg.ports && cfg.ports.proxysql != null && cfg.ports.proxysql_mysql8 == null){
    state.ports.proxysql_mysql8 = cfg.ports.proxysql;
    state.ports.proxysql_mysql8_admin = cfg.ports.proxysql_admin;
  }
  state.cluster = Object.assign({ enabled: false, kube_version: '', mode: 'cache', cni_type: 'calico',
    proxy_mode: 'iptables', pod_cidr: '10.233.64.0/18', service_cidr: '10.233.0.0/18',
    timezone: 'Asia/Shanghai', os_distros: [], roles: {}, ha_type: 'local', ha_vip: '', upgrade_to: '',
    k8s_image_registry: '', container_manager: 'containerd', ipv4_mask_size: 24,
    multi_cni: 'none', multi_cni_tag: '', calico_values: '', cilium_values: '', flannel_values: '', kubeovn_values: '',
    dns: { coredns_tag: '', nodelocaldns_enabled: true, nodelocaldns_tag: '' },
    certs_renew_cron: '', kubeadm_config_dir: '/etc/kubekey/backup/kubernetes' }, cfg.cluster || {});
  state.cluster.dns = Object.assign({ coredns_tag: '', nodelocaldns_enabled: true, nodelocaldns_tag: '' },
    (state.cluster.dns) || {});
  // artifact 模式已下线(界面只留 纯离线/在线), 旧配置归一为纯离线, 避免页面勾选与实际打包不符
  if (state.cluster.mode === 'artifact') state.cluster.mode = 'cache';
  const bd = cfg.backup || {};
  state.backup = bd;   // normBackup() 在 renderBackup 时统一归一化(兼容旧版单一计划)
  state.proxies = (cfg.proxies || []).map(p => Object.assign(pxDefaultSite(), p, {
    trusted: Array.isArray(p.trusted_proxies) ? p.trusted_proxies.join(', ') : (p.trusted || '')
  }));
  // NGINX 子配置: 归一为 {name, content}, 旧配置无该键 -> 空
  state.nginxConfs = (Array.isArray(cfg.nginx_extra_confs) ? cfg.nginx_extra_confs : []).map(r =>
    Object.assign({ name: '', content: '' }, r && typeof r === 'object' ? r : {}));
  if ($('#arch').value === 'arm64') selected.delete('mysql57');
  prunePx();   // 旧配置里可能带着已取消服务的读写分离开关/端口, 恢复时对齐当前勾选
  renderSvcGridSync();
  // 集群卡片与角色分配区跟随恢复的配置重渲染(renderSvcGridSync 不覆盖这两块)
  renderClusterCard(); renderTopology(); renderPool(); renderInfraTopology();
}
function restoreLocal(){
  try {
    const raw = localStorage.getItem('packer-cfg-v1');
    if (raw){ applyConfig(JSON.parse(raw)); toast('已恢复上次填写的配置'); return; }
  } catch(e){}
  // 首次使用: 默认勾选常用组合(除 MySQL 5.7) + 实测可用的加速器
  for (const k of Object.keys(CATALOG.services)){
    if (k !== 'mysql57'){ selected.add(k); document.querySelector('.svc[data-key="'+k+'"]').classList.add('on'); }
  }
  $('#mirrors').value = (CATALOG.defaults.registry_mirrors || []).join('\n');
  // 首次使用默认全选后必须同步分类 chips: 否则「清空选择」仍按 selected=0 渲染,
  // 要等用户点一下中间件触发重渲染才出现(用户报的「按钮默认没了」根因)。
  renderSvcChips(); renderDynamic();
}
function doExport(){
  const blob = new Blob([JSON.stringify(buildConfig(), null, 2)], {type:'application/json'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = ($('#project').value.trim() || 'project') + '-packer.json';
  a.click(); URL.revokeObjectURL(a.href);
  toast('配置已导出, 可用 python packer.py --config 直接打包');
}
function doImport(e){
  const f = e.target.files[0]; if (!f) return;
  const rd = new FileReader();
  rd.onload = () => {
    try { applyConfig(JSON.parse(rd.result)); toast('配置已导入'); }
    catch(err){ msg('导入失败: ' + err.message, 'err'); }
  };
  rd.readAsText(f); e.target.value = '';
}

/* ================= 预览 / 打包 ================= */
let materialSourcesMap = {};   // 物料行内换源: 'scope|key' -> 当前源列表
let mtlBound = false;
let mtlBoxSig = '';            // 物料盒结构签名(行集合不变则只做动态更新, 动画不重启)
let mtlRefs = null;
function dlRightText(d){
  if (d.unit === 'count') return d.done + ' / ' + d.total + ' 个';
  if (d.unit === 'indeterminate') return trLabel('下载中…|downloading…');
  return fmtGB(Math.round(d.done/1048576*10)/10) + ' / ' + fmtGB(Math.round(d.total/1048576*10)/10);
}
function renderMaterialsBox(s){
  const dlBox = $('#mDownloads');
  const cached = s.cached || {n: 0, total: 0, names: []};
  const downloaded = s.downloaded || {n: 0, names: []};
  const pending = s.pending || [];
  const dls = s.downloads || [];
  const sig = JSON.stringify([dls.map(d => [d.name, d.unit]), cached.names, downloaded.names, pending]);
  if (sig === mtlBoxSig && mtlRefs){
    dls.forEach((d, i) => {
      const ref = mtlRefs.live[i];
      if (!ref) return;
      if (d.unit !== 'indeterminate'){
        const pct = d.total ? Math.min(100, Math.round(d.done * 100 / d.total)) : 0;
        ref.bar.style.width = pct + '%';
      }
      ref.right.textContent = dlRightText(d);
    });
    if (mtlRefs.chipC) mtlRefs.chipC.textContent = mtlRefs.chipCLabel + ' ' + cached.n + '/' + cached.total;
    if (mtlRefs.chipD) mtlRefs.chipD.textContent = mtlRefs.chipDLabel + ' ' + downloaded.n;
    return;
  }
  mtlBoxSig = sig;
  if (!(dls.length || cached.n || downloaded.n || pending.length)){
    dlBox.style.display = 'none'; dlBox.innerHTML = ''; mtlRefs = null;
    return;
  }
  dlBox.style.display = '';
  const row = (icon, name, label, labelColor) =>
    '<div style="display:flex;align-items:center;gap:8px;margin-bottom:5px;font-size:12px;color:#8a8a93">'+
    '<span style="flex:0 0 240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="'+esc(name)+'">'+icon+' '+esc(name)+'</span>'+
    '<span style="flex:1;font-size:11px;color:'+labelColor+'">'+label+'</span></div>';
  let html = '<div class="hint" style="margin-bottom:6px">物料自动收集(缺失自动下载, 国内可达源自动切换)';
  if (cached.total){
    html += ' <span class="dlchip" id="mtlChipC" title="已缓存(跳过下载): ' + esc(cached.names.join('、')) + '"></span>';
  }
  if (downloaded.n){
    html += ' <span class="dlchip dlchip-dl" id="mtlChipD" title="本次已下载: ' + esc(downloaded.names.join('、')) + '"></span>';
  }
  html += '</div>';
  // 下载中(实时条, 单位分流; bytes 条带 0.5s 过渡, 数字跳动更顺滑)
  html += dls.map(d => {
    const pct = d.total ? Math.min(100, Math.round(d.done * 100 / d.total)) : 0;
    const bar = d.unit === 'indeterminate'
      ? '<span class="bar-ind"></span>'
      : '<span class="dl-bar" style="display:block;height:100%;width:'+pct+'%;background:#3a7afe;border-radius:99px;transition:width .5s linear"></span>';
    return '<div class="dl-live" style="display:flex;align-items:center;gap:8px;margin-bottom:5px;font-size:12px">'+
      '<span style="flex:0 0 240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="'+esc(d.name)+'">'+esc(d.name)+'</span>'+
      '<span style="flex:1;height:8px;border-radius:99px;background:#e8e8ed;overflow:hidden;display:block">'+bar+'</span>'+
      '<span class="dl-right" style="flex:0 0 110px;text-align:right;color:#666">'+dlRightText(d)+'</span></div>';
  }).join('');
  pending.slice(0, 6).forEach(n => { html += row('·', n, trLabel('排队待下载|queued'), '#8a8a93'); });
  if (pending.length > 6) html += '<div style="font-size:11px;color:#8a8a93;margin-bottom:5px">…' + trLabel('以及另外|and') + ' ' + (pending.length - 6) + ' ' + trLabel('项待下载|more to download') + '</div>';
  downloaded.names.slice(0, 10).forEach(n => { html += row('↓', n, trLabel('已下载|downloaded'), '#3a7afe'); });
  if (downloaded.names.length > 10) html += '<div style="font-size:11px;color:#8a8a93;margin-bottom:5px">…' + trLabel('以及另外|and') + ' ' + (downloaded.names.length - 10) + ' ' + trLabel('项已下载|more downloaded') + '</div>';
  cached.names.slice(0, 10).forEach(n => { html += row('✓', n, trLabel('已缓存, 跳过下载|cached, skipped'), '#1a7f37'); });
  if (cached.names.length > 10){
    html += '<div style="font-size:11px;color:#8a8a93;margin-bottom:5px">…' + trLabel('以及另外|and') + ' ' + (cached.names.length - 10) + ' ' + trLabel('项已缓存|more cached') + '</div>';
  }
  dlBox.innerHTML = html;
  mtlRefs = {
    live: [...dlBox.querySelectorAll('.dl-live')].map(el => ({
      bar: el.querySelector('.dl-bar'), right: el.querySelector('.dl-right')
    })),
    chipC: $('#mtlChipC'), chipD: $('#mtlChipD'),
    chipCLabel: trLabel('已缓存|Cached'), chipDLabel: trLabel('本次下载|downloaded')
  };
  if (mtlRefs.chipC) mtlRefs.chipC.textContent = mtlRefs.chipCLabel + ' ' + cached.n + '/' + cached.total;
  if (mtlRefs.chipD) mtlRefs.chipD.textContent = mtlRefs.chipDLabel + ' ' + downloaded.n;
}
let lastPreview = null;        // 上一次预览文本(内存), 供「与上次预览 diff」行级对比
let hasLastPreview = false;
let previewCount = 0;
let diffMode = false;
function switchTab(t){
  curTab = t;
  $$('#previewCard .tabs button[data-t]').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  const diffBtn = $('#btnDiff');
  if (diffBtn) diffBtn.style.display = (t === 'materials') ? 'none' : '';
  if (t === 'materials' && diffMode){ diffMode = false; updateDiffButton(); }
  renderPreviewTab();
}
function renderPreviewTab(){
  const pre = $('#previewPre');
  if (curTab === 'materials'){
    pre.classList.remove('code-view');
    pre.innerHTML = previewData.materialsHtml || '';
    bindMaterialEditor();
    return;
  }
  const text = previewData[curTab] || '';
  pre.classList.add('code-view');
  pre.innerHTML = diffMode ? renderDiff((lastPreview && lastPreview[curTab]) || '', text) : renderCode(text, curTab);
}
function updateDiffButton(){
  const b = $('#btnDiff'); if (!b) return;
  b.classList.toggle('on', diffMode);
  b.textContent = diffMode ? t('diffBack') : t('btnDiff');
}
function toggleDiff(){
  if (!hasLastPreview){ toast(t('diffFirst')); return; }
  if (curTab === 'materials'){ toast(t('diffNoMaterials')); return; }
  diffMode = !diffMode;
  updateDiffButton();
  renderPreviewTab();
}
function bindMaterialEditor(){
  if (mtlBound) return;
  mtlBound = true;
  $('#previewPre').addEventListener('click', async (e) => {
    const btn = e.target.closest('.mtl-edit-btn');
    if (!btn) return;
    const row = btn.closest('.mtl-row');
    const prev = row.nextElementSibling;
    if (prev && prev.classList.contains('mtl-edit')){ prev.remove(); return; }   // 再点一次收起
    const id = btn.dataset.scope + '|' + btn.dataset.key;
    const box = document.createElement('div');
    box.className = 'mtl-edit';
    box.innerHTML = '<textarea rows="4" spellcheck="false"></textarea>' +
      '<div class="mtl-edit-btns"><button class="mini mtl-save">' + trLabel('保存|Save') + '</button>' +
      ' <button class="mini mtl-cancel">' + trLabel('取消|Cancel') + '</button>' +
      '<span class="hint">' + trLabel('每行一个源, 按顺序尝试; 支持 http(s):// 与 GH/ 前缀|One URL per line, tried in order; http(s):// and GH/ supported') + '</span></div>';
    box.querySelector('textarea').value = (materialSourcesMap[id] || []).join('\n');
    row.after(box);
    box.querySelector('.mtl-cancel').onclick = () => box.remove();
    box.querySelector('.mtl-save').onclick = async () => {
      const sources = box.querySelector('textarea').value.split('\n').map(s => s.trim()).filter(Boolean);
      try {
        await api('/api/material_sources', {scope: btn.dataset.scope, key: btn.dataset.key, sources});
        toast(trLabel('源已写回 versions.json|Sources saved to versions.json'));
        box.remove();
        doPreview();   // 重新生成预览, 立即看到新源
      } catch(err){ msg(err.message, 'err'); }
    };
  });
}
async function doCopy(){
  try { await navigator.clipboard.writeText(previewData[curTab] || ''); toast('已复制到剪贴板'); }
  catch(e){ toast('复制失败, 请手动选择复制'); }
}
async function doPreview(){
  msg(''); previewFailed = false; $('#btnPreview').disabled = true;
  try {
    const d = await api('/api/preview', buildConfig());
    const prev = Object.assign({}, previewData);   // 快照「上一次预览」, 供行级 diff
    previewData = d;
    if (d.nodes && d.nodes.length){
      previewData.nodes = d.nodes.map(n =>
        '# ' + n.name + '  ' + n.user + '@' + n.ip + ' (SSH ' + n.ssh + ')' +
        '\n# 角色: ' + n.roles.join(', ') +
        '\n# 镜像: ' + (n.images.length ? n.images.join(', ') : '(无)')).join('\n\n') +
        (d.proxysql_conf ? '\n\n# ---- ProxySQL 读写分离配置 (conf/<实例名>/proxysql.cnf) ----\n' + d.proxysql_conf : '');
    }
    $('#tabKafkaNodes').style.display = (d.nodes && d.nodes.length) ? '' : 'none';
    previewData.clusterInv = d.cluster_inventory || '';
    previewData.clusterCfg = d.cluster_config || '';
    $('#tabClusterInv').style.display = d.cluster_inventory ? '' : 'none';
    $('#tabClusterCfg').style.display = d.cluster_config ? '' : 'none';
    // 物料下载清单: ✓ 已缓存 / ↓ 待下载 + 各自的下载源(按顺序尝试); HTML 富文本渲染 + 行内换源
    const mts = d.materials || {rows: [], cached_n: 0, total: 0};
    const mrows = mts.rows || [];
    materialSourcesMap = {};
    previewData.materials = '';
    previewData.materialsHtml = '';
    if (mrows.length){
      mrows.forEach(r => { if (r.scope && r.key) materialSourcesMap[r.scope + '|' + r.key] = r.sources || []; });
      // --- 纯文本版(复制用) ---
      const lines = [trLabel('物料清单 (✓ 仓库已缓存 / ↓ 待下载; 源按顺序逐个尝试, 失败自动换下一源)|Materials (✓ cached / ↓ to download; sources tried in order with auto-failover)')];
      let lastGroup = '';
      for (const r of mrows){
        if (r.group !== lastGroup){ lines.push(''); lines.push('# ---- ' + trLabel(r.group) + ' ----'); lastGroup = r.group; }
        lines.push((r.cached ? '✓ ' : '↓ ') + r.name + (r.note ? '    # ' + trMsg(r.note) : ''));
        if (!r.cached && r.sources && r.sources.length){
          lines.push('      ' + trLabel('源|sources') + ' (' + trLabel('按顺序尝试|in order') + '): ' +
            r.sources.map((s, i) => (i + 1) + '. ' + s).join('  ->  '));
        }
      }
      lines.push('');
      const miss = mts.total - mts.cached_n;
      lines.push(trLabel('已缓存|Cached') + ' ' + mts.cached_n + ' / ' + mts.total +
        (miss > 0 ? '  ·  ' + trLabel('待下载|to download') + ' ' + miss + trLabel(' 项(打包时自动下载)|(items; auto-download at pack)')
                  : '  ·  ' + trLabel('全部就绪, 无需下载|all ready, nothing to download')));
      previewData.materials = lines.join('\n');
      // --- HTML 版(彩色高亮 + 行内换源) ---
      let h = '<div class="mtl-note">' + esc(trLabel(
        '↓ 待下载项按顺序逐源尝试下载, 失败自动切换下一源(30 秒无速度判失败); 点「换源」可直接修改源列表并写回 versions.json' +
        '|Missing items try sources in order with auto-failover (30s no-speed = fail); "Edit sources" rewrites versions.json')) + '</div>';
      lastGroup = '';
      for (const r of mrows){
        if (r.group !== lastGroup){ h += '<div class="mtl-group"># ---- ' + esc(trLabel(r.group)) + ' ----</div>'; lastGroup = r.group; }
        if (r.cached){
          h += '<div class="mtl-row ok"><span class="mk">✓</span><span class="mname">' + esc(r.name) + '</span>' +
            (r.note ? '<span class="mtl-note2"># ' + esc(trMsg(r.note)) + '</span>' : '') + '</div>';
        } else {
          h += '<div class="mtl-row miss"><span class="mk">↓</span><span class="mname">' + esc(r.name) + '</span>' +
            (r.note ? '<span class="mtl-note2"># ' + esc(trMsg(r.note)) + '</span>' : '') +
            (r.scope && r.key ? '<button class="mini mtl-edit-btn" data-scope="' + esc(r.scope) + '" data-key="' + esc(r.key) + '">' + trLabel('换源|Edit sources') + '</button>' : '') +
            '</div>';
          if (r.sources && r.sources.length){
            h += '<div class="mtl-srcs">' + r.sources.map((s, i) =>
              '<span class="src"><b>' + (i + 1) + '</b>' + esc(s) + '</span>').join('') +
              '<span class="src-order">' + esc(trLabel('↑ 按顺序尝试, 失败自动换下一源|tried in order, auto-failover')) + '</span></div>';
          }
        }
      }
      const miss2 = mts.total - mts.cached_n;
      h += '<div class="mtl-sum">' + esc(trLabel('已缓存|Cached')) + ' <b>' + mts.cached_n + ' / ' + mts.total + '</b>' +
        (miss2 > 0 ? ' · <span class="miss-c">' + esc(trLabel('待下载|to download')) + ' ' + miss2 + esc(trLabel(' 项|items')) + '</span>'
                   : ' · <span class="ok-c">' + esc(trLabel('全部就绪, 无需下载|all ready')) + '</span>') + '</div>';
      previewData.materialsHtml = h;
    }
    $('#tabMaterials').style.display = mrows.length ? '' : 'none';
    // 更新「上次预览」快照: 第 2 次起才有可对比的历史; diff 视图复位
    lastPreview = prev; previewCount++; hasLastPreview = previewCount >= 2;
    diffMode = false; updateDiffButton();
    $('#previewCard').style.display = '';
    $('#step5Empty').style.display = 'none';   // 预览已生成, 收起「请先勾选组件」的空状态提示
    switchTab(d.compose ? 'compose' : (d.cluster_inventory ? 'clusterInv' : 'compose'));
    renderPreviewNotice(d);
    renderDockerHint(d);   // 预览页只给静态入口, 不自动弹窗打扰
    $('#previewCard').scrollIntoView({behavior:'smooth'});
  } catch(e){
    previewFailed = true;
    msg(t('previewFailedPrefix') + ': ' + trMsg(e.message), 'err');
    refreshStep5Empty('error');   // 失败时给出「修正后重试」引导, 而不是留一屏空白
  }
  $('#btnPreview').disabled = false;
}
/* ================================================================
   方案 A: 本机 Docker「只检测 + 引导」, 绝不自动安装
   - 仅「开始打包」且预览结果明确需要 Docker 补镜像时自动弹
   - 预览页只给可点的静态入口, 不主动打扰
   - Docker 可用 / 会话内静音 / 静态演示模式: 完全无感
   ================================================================ */
const DOCKER_HELP = {
  Windows: {
    title: 'Windows · Docker Desktop|Windows · Docker Desktop',
    cmd: 'winget install -e --id Docker.DockerDesktop',
    note: '需要 WSL2 或 Hyper-V 与管理员权限; 安装完成后手动启动 Docker Desktop 并等守护进程就绪|Requires WSL2 or Hyper-V and admin rights; start Docker Desktop manually and wait for the daemon',
    url: 'https://docs.docker.com/desktop/setup/install/windows-install/'
  },
  Linux: {
    title: 'Linux · Docker Engine|Linux · Docker Engine',
    cmd: 'curl -fsSL https://get.docker.com -o get-docker.sh\nsudo sh get-docker.sh\nsudo systemctl enable --now docker',
    note: '先审阅脚本再执行; 内网/信创环境请改用发行版官方仓库, 或复用项目包内 packages/<arch>/docker-*.tgz 的静态二进制|Review the script first; on air-gapped networks use the distro repo or the static binaries in packages/<arch>/docker-*.tgz',
    url: 'https://docs.docker.com/engine/install/'
  },
  Darwin: {
    title: 'macOS · Docker Desktop|macOS · Docker Desktop',
    cmd: 'brew install --cask docker',
    note: '安装后手动启动 Docker Desktop 并等守护进程就绪|Start Docker Desktop manually and wait for the daemon',
    url: 'https://docs.docker.com/desktop/setup/install/mac-install/'
  }
};
function dockerNeedsFromPreview(d){
  if (!d) return false;
  const warns = (d.warnings || []).map(w => trMsg(w) || w);
  if (warns.some(w => /需打包机 Docker|Docker required|docker pull/i.test(String(w)))) return true;
  const rows = ((d.materials || {}).rows || []);
  return rows.some(r => !r.cached && (r.sources || []).some(s => /docker pull/i.test(String(s))));
}
async function fetchDockerEnv(){
  try { return await api('/api/env'); }
  catch(e){ return {platform:'', docker:{found:false, path:'', version:'', compose:false, daemon:false}}; }
}
function dockerDetectHtml(env){
  const dc = (env && env.docker) || {};
  if (!dc.found) return '<span class="dh-bad">'+esc(t('dhNotFound'))+'</span>';
  const bits = [dc.daemon ? '<span class="dh-ok">'+esc(t('dhDaemonOk'))+'</span>'
                          : '<span class="dh-warn">'+esc(t('dhNoDaemon'))+'</span>'];
  if (dc.version) bits.push('<span>'+esc(t('dhVersion', {a:dc.version}))+'</span>');
  if (dc.path) bits.push('<span>'+esc(t('dhPath', {a:dc.path}))+'</span>');
  if (!dc.compose) bits.push('<span>'+esc(t('dhNoCompose'))+'</span>');
  return bits.join('');
}
function dockerPlatformHtml(env){
  const p = (env && env.platform) || '';
  const order = [p, 'Windows', 'Linux', 'Darwin'].filter((v, i, a) => v && a.indexOf(v) === i);
  return order.map(k => {
    const h = DOCKER_HELP[k]; if (!h) return '';
    const cur = k === p;   // 当前平台默认展开, 其余折叠成可点标题, 三个平台一屏可见
    return '<div class="dh-plat'+(cur ? '' : ' folded')+'" data-dh-plat="'+esc(k)+'">'+
      '<button type="button" class="dh-plat-h" data-dh-fold="'+esc(k)+'" aria-expanded="'+cur+'">'+
      esc(trLabel(h.title)) + (cur ? ' <span class="dh-cur">'+esc(t('dhCurrent'))+'</span>' : '')+
      '<span class="dh-chev">⌄</span></button>'+
      '<pre class="dh-cmd">'+esc(h.cmd)+'</pre>'+
      '<div class="dh-plat-a"><button type="button" class="mini" data-dh-copy="'+esc(k)+'">'+esc(t('dhCopy'))+'</button>'+
      '<a href="'+esc(h.url)+'" target="_blank" rel="noopener noreferrer">'+esc(t('dhDocs'))+' ↗</a></div>'+
      '<div class="dh-note">'+esc(trLabel(h.note))+'</div></div>';
  }).join('');
}
function renderDockerDialog(env){
  $('#dhTitle').textContent = t('dhTitle');
  $('#dhWhy').textContent = t('dhWhy');
  $('#dhDetect').innerHTML = '<b>'+esc(t('dhDetectLabel'))+'</b> ' + dockerDetectHtml(env);
  $('#dhPlatformTitle').textContent = t('dhPlatformTitle');
  $('#dhPlatforms').innerHTML = dockerPlatformHtml(env);
  $('#dhNote').textContent = t('dhNote');
  $('#dhMuteLabel').textContent = t('dhMute');
  $('#dhRecheck').textContent = t('dhRecheck');
  $('#dhCancel').textContent = t('dhCancel');
  $('#dhSkip').textContent = t('dhSkip');
  $('#dhClose').setAttribute('aria-label', t('dhClose'));
  try { $('#dhMute').checked = sessionStorage.getItem('packer-docker-help-muted') === '1'; } catch(e){}
  $('#dockerHelp').querySelectorAll('[data-dh-copy]').forEach(b => b.onclick = () => {
    const h = DOCKER_HELP[b.dataset.dhCopy]; if (!h) return;
    if (navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(h.cmd).then(() => toast(t('dhCopied'))).catch(() => toast(t('dhCopyFail')));
    } else toast(t('dhCopyFail'));
  });
  $('#dockerHelp').querySelectorAll('[data-dh-fold]').forEach(b => b.onclick = () => {
    const box = b.closest('.dh-plat'); if (!box) return;
    const folded = box.classList.toggle('folded');
    b.setAttribute('aria-expanded', String(!folded));
  });
}
let dockerHelpResolve = null, dockerHelpFocus = null;
function showDockerHelp(env){
  const dlg = $('#dockerHelp');
  dockerHelpFocus = document.activeElement;
  renderDockerDialog(env);
  if (!dlg.open) dlg.showModal();
  return new Promise(resolve => { dockerHelpResolve = resolve; });
}
function closeDockerHelp(v){
  const dlg = $('#dockerHelp');
  if (dlg.open) dlg.close();
  if (dockerHelpFocus && dockerHelpFocus.focus){
    try { dockerHelpFocus.focus({preventScroll:true}); } catch(e){}
  }
  dockerHelpFocus = null;
  const r = dockerHelpResolve; dockerHelpResolve = null;
  if (r) r(!!v);
}
async function ensureDockerReady(preview){
  if (STATIC_MODE || !dockerNeedsFromPreview(preview)) return true;
  try { if (sessionStorage.getItem('packer-docker-help-muted') === '1') return true; } catch(e){}
  const env = await fetchDockerEnv();
  if (env && env.docker && env.docker.daemon) return true;
  return showDockerHelp(env);
}
function renderDockerHint(preview){
  const box = $('#dockerHint'); if (!box) return;
  if (STATIC_MODE || !dockerNeedsFromPreview(preview)){ box.hidden = true; box.innerHTML = ''; return; }
  fetchDockerEnv().then(env => {
    if (env && env.docker && env.docker.daemon){ box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = '<span>'+esc(t('dhWhyShort'))+'</span> <button type="button" class="mini" id="dhOpen">'+esc(t('dhHint'))+'</button>';
    const b = $('#dhOpen');
    if (b) b.onclick = async () => { await showDockerHelp(await fetchDockerEnv()); };
  });
}
async function doPack(){
  msg('');
  let d;
  try { d = await api('/api/preview', buildConfig()); }
  catch(e){
    previewFailed = true;
    msg(t('previewFailedPrefix') + ': ' + trMsg(e.message), 'err');
    refreshStep5Empty('error');
    return;
  }
  if (!(await ensureDockerReady(d))) return;   // 方案 A: 仅当本次真的要用到本机 Docker
  try { await api('/api/pack', buildConfig()); }
  catch(e){ msg(e.message, 'err'); return; }
  openProgress();
}
let pollTimer = null;
let wasCollecting = false;    // 上一轮是否处于物料收集阶段(检测「物料就绪」转变)
let mtlReadyShown = false;    // 「物料就绪」toast 只弹一次
function openProgress(){
  $('#modal').classList.remove('hidden');
  $$('#modal .msg').forEach(x => x.remove());
  $('#mTitle').innerHTML = '<span class="spin"></span>正在打包';
  $('#mBar').style.width = '0%';                       // 清掉上一轮残留的 100% 进度条
  $('#mPct').textContent = '0% · 0 MB / 0 MB';
  $('#mFile').textContent = ''; $('#mStat').textContent = '';
  $('#mDownloads').style.display = 'none'; $('#mDownloads').innerHTML = '';
  $('#mCancel').classList.remove('hidden'); $('#mClose').classList.add('hidden');
  $('#mOpen').classList.add('hidden');
  clearInterval(pollTimer);
  wasCollecting = false; mtlReadyShown = false;
  mtlBoxSig = ''; mtlRefs = null;   // 新一轮打包: 物料盒强制重建
  pollTimer = setInterval(poll, 800);
  poll();
}
async function poll(){
  let s;
  try { s = await api('/api/progress'); } catch(e){ return; }
  $('#mBar').style.width = s.percent + '%';
  $('#mPct').textContent = s.percent + '% · ' + fmtGB(Math.round(s.done/1048576)) + ' / ' + fmtGB(Math.round(s.total/1048576));
  $('#mFile').textContent = s.current ? '正在打包: ' + s.current : (s.stage || '');
  // 速度双通道: 收集阶段=网络速率(后端 8s 窗口); docker pull 无字节回调时明确显示处理中
  let spd;
  if (s.speed > 0) spd = '速度 ' + s.speed + ' MB/s';
  else if ((s.downloads || []).length) spd = trLabel('镜像拉取/处理中(无字节统计)|pulling / processing (no byte stats)');
  else spd = '速度 0 MB/s';
  $('#mStat').textContent = spd + ' · 已用 ' + fmtTime(s.elapsed) + (s.eta ? ' · 预计剩余 ' + fmtTime(s.eta) : '');
  // 物料收集 → 压缩打包 的转变: 提示一次「物料就绪」(构建 kk artifact 也是物料准备的一部分)
  const collecting = (s.downloads || []).length > 0 || /收集|下载|构建/.test(s.stage || '');
  if (wasCollecting && !collecting && s.running && s.total > 0 && !mtlReadyShown){
    mtlReadyShown = true;
    toast(trLabel('物料准备完毕, 开始压缩打包|Materials ready; packing (compress) started'));
  }
  wasCollecting = collecting;
  // 物料自动收集盒: 结构不变时只更新数字/条宽(DOM 复用), 流光动画不因 800ms 重建而卡顿
  renderMaterialsBox(s);
  if (!s.running){
    if (!s.result && !s.error) return;   // 打包线程尚未 begin()(校验/物料收集前置阶段): 继续轮询, 不误判结束
    clearInterval(pollTimer); pollTimer = null;
    $('#mBar').style.width = '100%';
    $('#mCancel').classList.add('hidden'); $('#mClose').classList.remove('hidden');
    if (s.error){
      $('#mTitle').textContent = s.error === '打包已取消' ? '已取消打包' : '打包失败';
      $('#mFile').textContent = ''; $('#mStat').textContent = '';
      const err = document.createElement('div');
      err.className = 'msg err'; err.style.marginTop = '12px'; err.textContent = s.error;
      $('#mStat').after(err);
    } else if (s.result){
      $('#mTitle').textContent = '打包完成';
      $('#mFile').textContent = s.result.path;
      $('#mStat').textContent = '产物大小 ' + s.result.size_mb + ' MB · 含 ' + s.result.images + ' 个镜像包' +
        (s.result.sha256 ? '\nSHA256: ' + s.result.sha256 : '') +
        (s.result.warnings.length ? '\n提示:\n- ' + s.result.warnings.join('\n- ') : '');
      msg('打包完成!\n' + s.result.path + ' (' + s.result.size_mb + ' MB)\n' +
          '已生成同名 .sha256 校验文件, 与压缩包一起拷贝到服务器可在部署时自动校验完整性\n\n' +
          '服务器部署: 解压后进入目录执行  ./deploy.sh  (root; 多机节点自动分发, 未免密会提示输一次密码)', 'ok');
      $('#mOpen').classList.remove('hidden');   // 完成即给「打开本地目录」直达 dist/
    }
  }
}
async function checkRunning(){
  try {
    const s = await api('/api/progress');
    if (s.running) openProgress();
  } catch(e){}
}

/* ================= 仓库状态 / 产物列表 ================= */
const whFilter = { tab: 'mw', kind: 'all', arch: 'all' };
function renderWarehouse(){
  if (typeof STATIC_MODE !== 'undefined' && STATIC_MODE){
    $('#whBody').innerHTML = '<tr><td colspan="5" class="hint">静态演示模式: 物料状态需在本地运行 python packer.py 后查看</td></tr>';
    const bd = $('#badgeWh'); if (bd){ bd.textContent = '演示'; bd.className = 'wbadge warn'; }
    return;
  }
  const p = CATALOG.files_present, sz = CATALOG.sizes;
  let rows = '', miss = 0;
  const row = (name, arch, ok, size, note, kind) => {
    if (!ok) miss++;
    rows += '<tr data-kind="'+kind+'" data-arch="'+arch+'"><td class="mono">'+esc(name)+'</td><td>'+(arch==='amd64'?'x86_64':'aarch64')+'</td>'+
      '<td><span class="dot '+(ok?'ok':'no')+'"></span>'+(ok?'就绪':'缺失')+'</td>'+
      '<td>'+(ok?fmtGB(size):'-')+'</td><td class="hint">'+esc(note||'')+'</td></tr>';
  };
  for (const arch of ['amd64','arm64']){
    row('docker 安装包', arch, p['docker_'+arch], sz.docker[arch], 'Docker 静态二进制', 'pkg');
    row('docker-compose 插件', arch, p['compose_'+arch], sz.compose[arch], 'compose v2 二进制', 'pkg');
  }
  // ---- Java 运行时物料(Temurin JDK; 双架构各一行, 架构筛选可用; 未 resolve 的打包时自动下载, 不计入缺料徽章) ----
  for (const v of ((CATALOG.java||{}).majors || ['8','17','21'])){
    for (const arch of ['amd64','arm64']){
      const ok = p['java_'+v+'_'+arch] === true;
      rows += '<tr data-kind="pkg" data-arch="'+arch+'"><td class="mono">'+esc(trLabel('Java 运行时包 (Temurin JDK '+v+')|Java runtime bundle (Temurin JDK '+v+')'))+'</td><td>'+(arch==='amd64'?'x86_64':'aarch64')+'</td>'+
        '<td><span class="dot '+(ok?'ok':'no')+'"></span>'+(ok?'就绪':'打包时下载')+'</td>'+
        '<td>-</td><td class="hint">'+(LANG==='en'?'python prepare_java.py --download to pre-fetch (auto-fetched at pack time otherwise)'
                                          :'python prepare_java.py --download 可预下载 (打包时也会自动补齐)')+'</td></tr>';
    }
  }
  // ---- K8s 集群物料(基础平台; 集群暂仅 amd64) ----
  const cc = CATALOG.cluster || {};
  if (cc.versions){
    // k8s 物料三态: ok=就绪 / na=可选(构建产物或自备) / dl=缺失(打包时自动下载)
    const k8sRow = (name, state3, note) => {
      const dot = state3 === 'ok' ? 'ok' : 'no';
      const label = state3 === 'ok' ? '就绪' : (state3 === 'na' ? '可选' : '打包时下载');
      rows += '<tr data-kind="k8s" data-arch="amd64"><td class="mono">'+esc(name)+'</td><td>x86_64</td>'+
        '<td><span class="dot '+dot+'"></span>'+label+'</td>'+
        '<td>-</td><td class="hint">'+esc(note||'')+'</td></tr>';
    };
    row('kk 二进制 (信创补丁构建)', 'amd64', p['cluster_kk_amd64'], (sz.cluster_k8s||{}).amd64 || 0, (cc.kk||{}).version || '', 'k8s');
    const cacheLabel = { kube:'kube 三件套', etcd:'etcd', cni_plugins:'CNI 插件', helm:'Helm', containerd:'containerd', crictl:'crictl', runc:'runc' };
    for (const [ver, vm] of Object.entries(cc.versions)){
      // artifact 是有网机器构建时的产物, 不计入缺失
      const compNames = Object.keys(vm.components || {}).map(k => cacheLabel[k] || k).join('/');
      k8sRow('K8s '+ver+' artifact 产物', p['cluster_artifact_'+ver+'_amd64'] ? 'ok' : 'na',
          '打包可选; 构建: python prepare_cluster.py --artifact-export 后执行生成的 .bat');
      k8sRow('K8s '+ver+' 二进制缓存', p['cluster_cache_ready_'+ver] !== false,
          '缺失不影响打包: 点「开始打包」时自动从国内源下载 ('+compNames+')');
      // 后端该键为已收集 CNI 名数组(web.py catalog_response): 空数组=尚未收集, 显示"打包时下载"
      k8sRow('K8s '+ver+' 离线镜像包', (p['cluster_images_'+ver+'_amd64'] || []).length > 0,
          '纯离线模式必需: 打包时按原生 tag 自动收集 (docker pull+save), 或 python prepare_cluster.py --images '+
          (vm.cni_versions ? 'flannel' : ''));
    }
    for (const [d, m] of Object.entries(cc.distros || {})){
      const closed = m.open === false;
      k8sRow('K8s OS 依赖包 · '+m.label, p['cluster_os_'+d] ? 'ok' : 'na',
          closed ? '闭源/无公开镜像: 需自行提取放置 (可选, 不影响其他发行版)'
                 : '缺失时「开始打包」自动下载或自备 (可选)');
    }
  }
  for (const [s, meta] of Object.entries(CATALOG.services)){
    const versions = Object.keys(meta.versions || {});
    if (versions.length > 1){
      // 多版本服务: 每个可选版本单独一行(默认版本标注), 所选版本的缺料才计入打包阻断
      for (const ver of versions){
        const isDefault = ver === meta.tag;
        const verNote = (meta.is_plugin ? '插件 · ' : '') +
          (isDefault ? trLabel('默认版本|default') : trLabel('可选版本|optional')) + ' · ' + ver;
        for (const arch of (meta.supported_arch || ['amd64'])){
          const ok = p['img_'+s+'_'+ver+'_'+arch];
          row(trLabel(meta.label) + ' ' + ver, arch, ok,
              (((sz.images_ver||{})[s]||{})[ver]||{})[arch] || 0, verNote, 'img');
        }
      }
    } else {
      for (const arch of (meta.supported_arch || ['amd64'])){
        const ok = p['img_'+s+'_'+arch];
        row(trLabel(meta.label) + (LANG === 'en' ? ' image' : ' 镜像'), arch, ok, (sz.images[s]||{})[arch] || 0,
            (meta.is_plugin ? '插件' : ''), 'img');
      }
    }
    if (meta.cluster && meta.cluster.images){
      for (const arch of (meta.supported_arch || ['amd64'])){
        const ok = p['img_'+s+'_cluster_'+arch];
        row(trLabel(meta.label) + (LANG === 'en' ? ' cluster image ('+meta.cluster.tag+')' : ' 集群镜像 ('+meta.cluster.tag+')'), arch, ok,
            ((sz.cluster||{})[s]||{})[arch] || 0, LANG === 'en' ? 'for cluster topology' : '集群形态专用', 'img');
      }
    }
  }
  $('#whBody').innerHTML = rows;
  applyWhFilter();
  const bd = $('#badgeWh');
  if (bd){ bd.textContent = miss > 0 ? ('缺 ' + miss) : ''; bd.className = 'wbadge' + (miss > 0 ? ' warn' : ''); }
}
function applyWhFilter(){
  $$('#whBody tr').forEach(tr => {
    const kind = tr.dataset.kind;
    if (!kind) return;   // 无类型行(如静态演示提示)始终显示
    const isK8s = kind === 'k8s';
    let ok = whFilter.tab === 'k8s' ? isK8s : !isK8s;
    if (ok && whFilter.tab === 'mw'){
      ok = (whFilter.kind === 'all' || kind === whFilter.kind) &&
           (whFilter.arch === 'all' || tr.dataset.arch === whFilter.arch);
    }
    tr.classList.toggle('hide', !ok);
  });
}
function setupWhFilter(){
  const wire = (sel, key, attr) => {
    $$(sel + ' button').forEach(b => b.onclick = () => {
      whFilter[key] = b.dataset[attr];
      $$(sel + ' button').forEach(x => x.classList.toggle('on', x === b));
      applyWhFilter();
    });
  };
  wire('#fKind', 'kind', 'k');
  wire('#fArch', 'arch', 'a');
  // K8s 页签独立展示集群物料; 其均为 amd64 且不分安装包/镜像, 类型与架构筛选只属于中间件页签
  $$('#whTab button').forEach(b => b.onclick = () => {
    whFilter.tab = b.dataset.t;
    $$('#whTab button').forEach(x => x.classList.toggle('on', x === b));
    $('#whFilters').style.display = whFilter.tab === 'mw' ? '' : 'none';
    applyWhFilter();
  });
}
/* ---------- 历史产物(打包记录入库) 与 配置模板 ---------- */
const histFilter = { status: '' };
let histDelArm = null, tplDelArm = null, histQTimer = null;

function histStatusBadge(st){
  const map = { success:['histStOk','ok'], failed:['histStFail','bad'], running:['histStRun','run'] };
  const it = map[st] || [null, 'run'];
  return '<span class="hst ' + it[1] + '">' + esc(it[0] ? t(it[0]) : trText(st)) + '</span>';
}
function histRowHtml(b){
  const name = b.name || ((b.project || '未命名方案') + ' · ' + (b.arch || ''));
  const tips = [];
  if (b.project) tips.push('项目: ' + b.project);
  const svcs = (() => { try { return JSON.parse(b.services || '[]'); } catch(e){ return []; } })();
  if (svcs.length) tips.push('组件: ' + svcs.join(', '));
  if (b.cluster) tips.push('K8s 集群');
  if (b.error) tips.push('错误: ' + b.error);
  if (b.source === 'disk') tips.push('历史文件(打包记录功能上线前产物)');
  const del = b.source === 'db'
    ? '<button class="mini hdet" data-id="' + b.id + '">' + esc(t('histDetail')) + '</button> ' +
      '<button class="mini hdel' + (histDelArm === b.id ? ' arm' : '') + '" data-id="' + b.id + '">' +
      esc(histDelArm === b.id ? t('histDelArm') : t('histDel')) + '</button>'
    : '';
  const missing = b.file_exists === false && b.status === 'success' ? ' <span class="hint" title="文件已被手工清理, 仅剩记录">⚠</span>' : '';
  return '<tr>' +
    '<td class="mono" style="max-width:230px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + esc(tips.join(' | ')) + '">' +
      esc(name) + missing + '</td>' +
    '<td>' + (b.arch ? esc(b.arch) : '—') + '</td>' +
    '<td>' + histStatusBadge(b.status) + '</td>' +
    '<td>' + (b.size_mb ? b.size_mb + ' MB' : '—') + '</td>' +
    '<td>' + (b.duration_s ? fmtTime(b.duration_s) : '—') + '</td>' +
    '<td>' + esc(b.created_at || '') + '</td>' +
    '<td class="mono hint" style="max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + esc(b.sha256 || '') + '">' +
      (b.sha256 ? esc(b.sha256.slice(0, 16)) + '…' : '—') + '</td>' +
    '<td>' + del + '</td></tr>';
}
async function loadBundles(){
  try {
    const p = new URLSearchParams();
    if (histFilter.status) p.set('status', histFilter.status);
    const q = (($('#histQ') && $('#histQ').value) || '').trim();
    if (q) p.set('q', q);
    const d = await api('/api/history' + (p.toString() ? '?' + p.toString() : ''));
    const rows = d.records || [];
    $('#outBody').innerHTML = rows.length
      ? rows.map(histRowHtml).join('')
      : '<tr><td colspan="8" class="hint">' + esc(t('histEmpty')) + '</td></tr>';
    $$('#outBody .hdet').forEach(btn => btn.onclick = async () => {
      try {
        showDetail(await api('/api/history/get?id=' + btn.dataset.id));
      } catch(e){ toast(t('detFail') + ': ' + trMsg(e.message)); }
    });
    $$('#outBody .hdel').forEach(btn => btn.onclick = () => {
      const id = +btn.dataset.id;
      if (histDelArm !== id){   // 两段式确认: 首次点变红, 3 秒不点自动还原
        histDelArm = id; loadBundles();
        setTimeout(() => { if (histDelArm === id){ histDelArm = null; loadBundles(); } }, 3000);
        return;
      }
      histDelArm = null;
      api('/api/history/delete', { id: id }).then(() => { toast(t('histDeleted')); loadBundles(); })
        .catch(e => { toast(trMsg(e.message)); loadBundles(); });
    });
  } catch(e){}
}
function showDetail(d){
  /* 打包详情抽屉: 脱敏配置快照 + 物料清单(打包记录的完整回看) */
  const name = d.name || ((d.project || '未命名方案') + ' · ' + (d.arch || ''));
  $('#detMeta').textContent = name + (d.created_at ? ' · ' + d.created_at : '');
  const cfgEl = $('#detCfg');
  if (d.config && Object.keys(d.config).length){
    cfgEl.textContent = JSON.stringify(d.config, null, 2);
    cfgEl.classList.remove('hint');
  } else {
    cfgEl.textContent = t('detCfgEmpty');
    cfgEl.classList.add('hint');
  }
  const mats = d.materials || [];
  $('#detBody').innerHTML = mats.length
    ? mats.map(m => '<tr>' +
        '<td>' + esc(m.service) + '</td>' +
        '<td class="mono" style="max-width:170px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + esc(m.ref || '') + '">' +
          esc(m.ref || '—') + '</td>' +
        '<td class="mono hint" style="max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + esc(m.file || '') + '">' +
          esc(m.file || '—') + '</td>' +
        '<td>' + (m.size_mb ? m.size_mb + ' MB' : '—') + '</td></tr>').join('')
    : '<tr><td colspan="4" class="hint">' + esc(t('detMatEmpty')) + '</td></tr>';
  openDrawer('detail', 'out');   // 历史抽屉保持打开: 关闭详情即返回列表
}
function tplRowHtml(tp){
  return '<tr>' +
    '<td class="mono">' + esc(tp.name) + '</td>' +
    '<td class="hint" style="max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + esc(tp.remark || '') + '">' +
      esc(tp.remark || '—') + '</td>' +
    '<td>' + esc(tp.updated_at || '') + '</td>' +
    '<td><button class="mini tload" data-id="' + tp.id + '">' + esc(t('tplLoad')) + '</button> ' +
      '<button class="mini tdel' + (tplDelArm === tp.id ? ' arm' : '') + '" data-id="' + tp.id + '">' +
      esc(tplDelArm === tp.id ? t('tplDeleteArm') : t('tplDelete')) + '</button></td></tr>';
}
async function loadTemplates(){
  try {
    const d = await api('/api/templates');
    const rows = d.templates || [];
    $('#tplBody').innerHTML = rows.length
      ? rows.map(tplRowHtml).join('')
      : '<tr><td colspan="4" class="hint">' + esc(t('tplEmpty')) + '</td></tr>';
    $$('#tplBody .tload').forEach(btn => btn.onclick = async () => {
      try {
        const d2 = await api('/api/templates/get', { id: +btn.dataset.id });
        applyConfig(d2.config);
        closeDrawers();
        toast(t('tplLoaded') + ': ' + (d2.name || ''));
      } catch(e){ toast(t('tplLoadFail') + ': ' + trMsg(e.message)); }
    });
    $$('#tplBody .tdel').forEach(btn => btn.onclick = () => {
      const id = +btn.dataset.id;
      if (tplDelArm !== id){   // 两段式确认, 与历史记录删除同口径
        tplDelArm = id; loadTemplates();
        setTimeout(() => { if (tplDelArm === id){ tplDelArm = null; loadTemplates(); } }, 3000);
        return;
      }
      tplDelArm = null;
      api('/api/templates/delete', { id: id }).then(() => { toast(t('tplDeleted')); loadTemplates(); })
        .catch(e => { toast(trMsg(e.message)); loadTemplates(); });
    });
  } catch(e){
    $('#tplBody').innerHTML = '<tr><td colspan="4" class="hint">' + esc(trMsg(e.message)) + '</td></tr>';
  }
}
async function saveTemplate(){
  const name = (($('#tplName') && $('#tplName').value) || '').trim();
  if (!name){ toast(t('tplNeedName')); return; }
  try {
    await api('/api/templates', { name: name, remark: (($('#tplRemark') && $('#tplRemark').value) || '').trim(),
                                 config: buildConfig() });
    $('#tplName').value = ''; $('#tplRemark').value = '';
    toast(t('tplSaved') + ': ' + name);
    loadTemplates();
  } catch(e){ toast(trMsg(e.message)); }
}

/* ================================================================
   UI 改造增量逻辑 (7 项)
   - 打包就绪度: collectReadiness / renderReadinessBar / renderStepStatus / refreshReadiness
   - 长表单: setupLongForm / decorateLongForms / refreshAnchors
   - 密码页: genAllSecrets / exportCredentials
   - 预览: renderCode / hlLine / 折叠 / renderDiff / renderPreviewNotice
   复用既有 validatePorts() / pwStrength() / CATALOG.files_present / clusterMaterialStatus(),
   不重复实现校验逻辑; 保留 EN_DICT / MutationObserver 作兜底。
   ================================================================ */

/* ---------- 打包就绪度 ---------- */
function pwProblem(v, it){
  const raw = String(v == null ? '' : v);
  if (!raw.trim()) return 'empty';
  if (it.type === 'nacos_token') return '';      // 结构校验交给后端
  if (it.secret === false) return '';            // 用户名: 仅检查必填
  if (!/^[A-Za-z0-9@#%*+=_.:/~-]+$/.test(raw)) return 'illegal';  // 与 PASSWORD_RE 同口径
  if (pwStrength(raw) < 3) return 'weak';
  return '';
}
function collectReadiness(){
  const res = { byStep: {1:0,2:0,3:0,4:0,5:0}, byStepWarn: {1:0,2:0,3:0,4:0,5:0},
                materials: [], ports: [], passwords: [], k8s: [], info: [], summary: '' };
  if (!CATALOG) return res;
  const svcs = [...selected];
  const clOn = !!(state.cluster && state.cluster.enabled);
  const arch = ($('#arch') && $('#arch').value) || 'amd64';

  // 简短汇总(沿用原 updateStat 计算; 中文由 EN_DICT/observer 兜底翻译); 多版本按所选版本取体积
  let mb = (CATALOG.sizes.docker[arch] || 0) + (CATALOG.sizes.compose[arch] || 0);
  for (const s of svcs){
    const m = CATALOG.services[s] || {};
    const chosen = state.service_versions[s];
    const verSz = (chosen && m.versions && m.versions[chosen])
      ? (((CATALOG.sizes.images_ver || {})[s] || {})[chosen] || {})[arch] : null;
    mb += verSz != null ? verSz : (CATALOG.sizes.images[s] || {})[arch] || 0;
  }
  const parts = [];
  if (svcs.length) parts.push('中间件 <b>' + svcs.length + '</b> 项');
  if (clOn) parts.push('K8s 集群 <b>' + esc(state.cluster.kube_version) + '</b>');
  if (clOn) mb += (CATALOG.sizes.cluster_k8s || {})[arch] || 0;
  res.summary = '已选 ' + parts.join(' + ') + ' · 目标 ' +
    (arch === 'amd64' ? 'x86_64' : 'ARM') + ' · 原始物料 <b>' + fmtGB(mb) + '</b> · 打包后约为其 35%~45%';

  // 端口冲突/非法: 直接复用 validatePorts() 打上的 .bad 标记
  validatePorts();
  $$('#portBox input.bad').forEach(el => {
    const grp = el.closest('.grp');
    const h3 = grp && grp.querySelector('h3');
    res.ports.push({ label: (h3 ? h3.textContent.trim() : (el.dataset.port || el.dataset.eh || '')), el: el, step: 3 });
  });

  // 弱密码 / 必填未填: 复用 pwStrength() 与既有必填口径(webhook 可留空)
  const done = new Set();
  const pwdInputs = [...document.querySelectorAll('#pwdBox input[data-sec]')];
  for (const it of (CATALOG.secrets || [])){
    if (it.type === 'webhook') continue;
    if (!it.services.some(s => selected.has(s)) || done.has(it.key)) continue;
    done.add(it.key);
    const problem = pwProblem(state.secrets[it.key], it);
    if (problem) res.passwords.push({ label: trLabel(it.label),
      el: pwdInputs.find(i => i.dataset.sec === it.key) || null, step: 4, problem: problem });
  }
  if (selected.has('nacos') && !state.db.nacos) res.passwords.push({ label: t('dbNacos'), el: null, step: 4, problem: 'empty' });
  if (selected.has('xxljob') && !state.db.xxljob) res.passwords.push({ label: t('dbXxljob'), el: null, step: 4, problem: 'empty' });
  // 外部 MySQL 备份: 启用后连接信息必须填全(地址/账号/密码), 否则服务器上每轮备份都会失败
  if (selected.has('mysql_client')){
    const bx = normBackup(state.backup).engines.mysql_ext;
    if (bx.enabled && (!String(bx.host).trim() || !String(bx.user).trim() || !bx.password))
      res.passwords.push({ label: trLabel('外部 MySQL 备份连接|External MySQL backup connection'), el: null, step: 4, problem: 'empty' });
  }

  // 物料缺失: 复用 CATALOG.files_present; 静态演示无后端数据时不误报
  if (!STATIC_MODE){
    const fp = CATALOG.files_present || {};
    if (!fp['docker_' + arch]) res.materials.push({ label: t('mtlDocker', {a:arch}), step: 1 });
    if (!fp['compose_' + arch]) res.materials.push({ label: t('mtlCompose', {a:arch}), step: 1 });
    for (const s of svcs){
      const meta = CATALOG.services[s] || {};
      // 多版本服务: 按所选版本判缺料(选了 1.31.8 只看 1.31.8 的 tar), 单版本/默认走原键
      const chosen = state.service_versions[s];
      const key = (chosen && meta.versions && meta.versions[chosen])
        ? 'img_' + s + '_' + chosen + '_' + arch : 'img_' + s + '_' + arch;
      if (!fp[key]) res.materials.push({ label: t('mtlImage', {a:trLabel(meta.label)}) +
          (chosen && meta.versions && meta.versions[chosen] ? ' (' + chosen + ')' : ''),
          svc: s, step: 2 });   // 镜像缺料归「选择中间件」(版本下拉在该页), docker/compose 归基础设施
    }
  }

  // K8s / 多机: 只把「需要人改配置」的算提醒; 物料缺失在打包阶段会自动下载补齐,
  // 属于信息项, 不进步骤计数、不染红也不染黄(用户反馈: 单纯缺料不是问题)。
  if (clOn){
    const mat = clusterMaterialStatus();
    if (!mat.ok) res.info.push({ label: t('k8sMatAuto', {a:mat.missing}), step: 1 });
    const hasCp = v => (Array.isArray(v) ? v : String(v || '').split(',')).some(x => String(x).trim() === 'control-plane');
    if (!Object.values(state.cluster.roles || {}).some(hasCp)) res.k8s.push({ label: t('k8sNoCp'), step: 1 });
    if (!state.servers.length) res.k8s.push({ label: t('k8sNoNodes'), step: 1 });
  }

  const mat1 = res.materials.filter(x => x.step === 1).length;   // docker/compose 二进制: 基础设施
  const mat2 = res.materials.length - mat1;                      // 镜像 tar: 「选择中间件」页的版本选错/缺料
  res.byStep[1] = mat1 + res.k8s.length;
  res.byStepWarn[1] = res.k8s.length;   // 配置类提醒(黄色), 不含自动补齐的信息项
  res.byStep[2] = (!svcs.length && !clOn ? 1 : 0) + mat2;
  res.byStep[3] = res.ports.length;
  res.byStep[4] = res.passwords.length;
  return res;
}
function renderReadinessBar(r){
  const el = $('#statLine'); if (!el) return;
  const svcs = [...selected];
  const nothing = !svcs.length && !(state.cluster && state.cluster.enabled);
  $('#btnPack').disabled = $('#btnPreview').disabled = nothing;
  if (nothing){ el.innerHTML = esc(t('statEmpty')); return; }
  const errs = r.materials.length + r.ports.length + r.passwords.length;
  let html = errs === 0
    ? '<span class="rd-state ok">✓ ' + esc(t('statReady')) + '</span>'
    : '<span class="rd-state bad">⛔ ' + esc(t('statBlocked', {n: errs})) + '</span>';
  const chip = (kind, n, key) => n > 0
    ? '<button type="button" class="rd-chip ' + kind + '" data-rd="' + key + '">' + esc(t('rd_' + key)) + ' <b>' + n + '</b></button>'
    : '';
  html += chip('bad', r.materials.length, 'materials');
  html += chip('bad', r.ports.length, 'ports');
  html += chip('bad', r.passwords.length, 'passwords');
  html += chip('warn', r.k8s.length, 'k8s');
  html += chip('info', (r.info || []).length, 'info');   // 仅告知, 不阻断、不算问题
  html += '<span class="rd-sum">' + r.summary + '</span>';
  el.innerHTML = html;
}
function renderStepStatus(r){
  const vis = id => { const e = document.getElementById(id); return !!e && e.style.display !== 'none'; };
  const configured = { 1:false, 2:selected.size > 0, 3:vis('sec-port'), 4:vis('sec-pwd'), 5:false };
  const ids = { 1:'stb1', 2:'badge2', 3:'badge3', 4:'badge4', 5:'stb5' };
  for (const s of [1,2,3,4,5]){
    const el = document.getElementById(ids[s]); if (!el) continue;
    const n = r.byStep[s] || 0, w = (r.byStepWarn && r.byStepWarn[s]) || 0;
    const blocking = n - w;
    const details = [...r.materials, ...r.ports, ...r.passwords, ...r.k8s, ...(r.info || [])]
      .filter(x => x.step === s).map(x => x.label);
    if (s === 2 && n > 0 && !details.length) details.push(t('statEmpty'));
    el.title = details.join('\n');
    el.dataset.rdStep = String(s);
    if (blocking > 0){ el.textContent = t('stepProblems', {n:blocking}); el.className = 'wbadge stepstat bad'; }
    else if (w > 0){ el.textContent = t('stepWarnings', {n:w}); el.className = 'wbadge stepstat notice'; }
    else if (configured[s]){ el.textContent = t('stepConfigured'); el.className = 'wbadge stepstat ok'; }
    else { el.textContent = t('stepReady'); el.className = 'wbadge stepstat'; }
  }
  movePill(curStep);
}
function refreshReadiness(){
  const r = collectReadiness();
  renderReadinessBar(r);
  renderStepStatus(r);
  decorateLongForms();
}
/* 勾选类交互会整块重建 DOM(如备份开关重建 backupBox), 键盘/读屏用户的焦点随元素销毁掉回 body。
   包住重渲染调用: 记住焦点元素的定位特征(data-* 属性/id/name + 同名序号 + 光标位置), 渲染后找回并还原。 */
function withFocus(fn){
  const ae = document.activeElement;
  let q = null, idx = -1, sel = null;
  if (ae && ae !== document.body && ae.tagName){
    const attr = ae.attributes && Array.prototype.find.call(ae.attributes, a => a.name.indexOf('data-') === 0);
    if (attr) q = '[' + attr.name + '="' + attr.value + '"]';
    else if (ae.id) q = '#' + ae.id;
    else if (ae.name) q = '[name="' + ae.name + '"]';
    if (q){
      const all = document.querySelectorAll(q);
      idx = Array.prototype.indexOf.call(all, ae);
      if (ae.selectionStart != null){ sel = [ae.selectionStart, ae.selectionEnd]; }
    }
  }
  fn();
  if (!q) return;
  const all = document.querySelectorAll(q);
  const el = all[idx >= 0 ? idx : 0];
  if (el && el.focus){
    try {
      el.focus({ preventScroll: true });
      if (sel && el.setSelectionRange) el.setSelectionRange(sel[0], sel[1]);
    } catch(_){}
  }
}
function flashField(el){
  if (!el) return;
  el.classList.remove('flash', 'flash-card');
  void el.offsetWidth;
  el.classList.add(/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) ? 'flash' : 'flash-card');
  setTimeout(() => el.classList.remove('flash', 'flash-card'), 1500);
}
function expandGroupOf(el){
  const grp = el && el.closest('.grp');
  if (!grp || !grp.classList.contains('collapsed')) return;
  grp.classList.remove('collapsed');
  const h3 = grp.querySelector('h3');
  if (h3) h3.setAttribute('aria-expanded', 'true');
}
/* 点击就绪度 chip / 步骤徽标: 先展开「具体哪一条、是否阻断」的明细, 再精准定位到元素。
   旧实现只把整个 #sec-cluster 大分区闪 1.5 秒, 用户根本看不出 K8s 缺的是哪一项。 */
function readinessKindsOfStep(s){
  return ({1:['materials','k8s','info'], 2:['materials'], 3:['ports'], 4:['passwords'], 5:[]})[s] || [];
}
function showReadinessPanel(kinds, r, step){
  const bar = document.querySelector('.actionbar'); if (!bar) return;
  let p = document.getElementById('rdPanel');
  if (!p){
    p = document.createElement('div');
    p.id = 'rdPanel'; p.className = 'rd-panel'; p.hidden = true;
    p.setAttribute('role', 'region'); p.setAttribute('aria-live', 'polite');
    bar.appendChild(p);
  }
  const items = [];
  (kinds || []).forEach(k => (r[k] || []).forEach((it, i) => {
    if (step && it.step && Number(step) !== it.step) return;   // materials 跨两页: 面板只列本步骤的条目
    items.push({ kind:k, idx:i, it:it });
  }));
  const head = '<div class="rd-panel-h"><b>'+esc(t('rdPanelTitle'))+'</b>'+
    '<button type="button" class="rd-panel-x" aria-label="'+esc(t('rdPanelClose'))+'">✕</button></div>';
  if (!items.length){
    p.innerHTML = head + '<div class="rd-panel-empty">'+esc(t('rdPanelEmpty'))+'</div>';
  } else {
    p.innerHTML = head + '<ul class="rd-list">' + items.map(x => {
      const sev = x.kind === 'info' ? 'info' : (x.kind === 'k8s' ? 'warn' : 'bad');
      const tag = x.kind === 'info' ? t('rdAuto') : (x.kind === 'k8s' ? t('rdNotice') : t('rdBlocking'));
      return '<li><button type="button" class="rd-item" data-rd-kind="'+x.kind+'" data-rd-idx="'+x.idx+'">'+
        '<span class="rd-dot '+sev+'"></span>'+
        '<span class="rd-txt">'+esc(x.it.label)+'</span>'+
        '<span class="rd-tag '+sev+'">'+esc(tag)+'</span>'+
        '<span class="rd-go">'+esc(t('rdLocate'))+' ›</span></button></li>';
    }).join('') + '</ul>';
    p.querySelectorAll('.rd-item').forEach(b => b.onclick = () =>
      locateReadiness(b.dataset.rdKind, Number(b.dataset.rdIdx), r));
  }
  p.hidden = false;
  p.querySelector('.rd-panel-x').onclick = () => { p.hidden = true; };
}
function locateReadiness(kind, idx, r){
  const list = r[kind] || [], item = list[idx] || list[0];
  if (kind === 'materials'){
    if (item && item.step === 2){   // 镜像缺料: 版本下拉在「选择中间件」卡片上, 跳过去换版本
      gotoView('2');
      setTimeout(() => {
        const card = item.svc && document.querySelector('.svc[data-key="' + item.svc + '"]');
        if (!card) return;
        card.scrollIntoView({ behavior:'smooth', block:'center' });
        flashField(card);
      }, 80);
      return;
    }
    gotoView('1'); openDrawer('wh'); flashField($('#btnWh')); return;
  }
  if (kind === 'k8s' || kind === 'info'){
    gotoView('1');
    setTimeout(() => {
      const card = $('#k8sSvcCard'), badge = $('#k8sMatBadge');
      const target = badge || card;
      if (!target) return;
      target.scrollIntoView({ behavior:'smooth', block:'center' });
      // 信息项用蓝色环, 不要套 flashField 的红色告警动画
      if (badge){
        badge.classList.remove('flash', 'flash-card');
        badge.classList.add('rd-target');
        setTimeout(() => badge.classList.remove('rd-target'), 4500);
      } else flashField(card);
    }, 90);
    return;
  }
  const el = item && item.el;
  gotoView(String((item && item.step) || (kind === 'ports' ? 3 : kind === 'passwords' ? 4 : 1)));
  if (!el) return;
  setTimeout(() => {
    expandGroupOf(el);
    el.scrollIntoView({ behavior:'smooth', block:'center' });
    flashField(el);
    try { el.focus({ preventScroll:true }); } catch(e){}
  }, 80);
}
function jumpToReadiness(kind){
  const r = collectReadiness();
  showReadinessPanel([kind], r);   // 明细常驻可见, 不再只闪一下大分区
  locateReadiness(kind, 0, r);
}

/* ---------- 长表单: 粘性锚点 + 搜索 + 分组折叠 ---------- */
let anchorTick = 0;
function setupLongForm(box, key){
  if (!box) return;
  if (box.firstElementChild && box.firstElementChild.classList.contains('lf-nav')) return;
  const children = [...box.children];
  const grps = children.filter(c => c.classList.contains('grp'));
  if (!grps.length) return;

  grps.forEach((g, i) => {
    if (!g.id) g.id = key + '-grp-' + i;
    const h3 = g.querySelector('h3');
    if (h3){
      h3.setAttribute('role', 'button');
      h3.setAttribute('tabindex', '0');
      h3.setAttribute('aria-expanded', 'true');
      h3.insertAdjacentHTML('afterbegin', '<span class="lf-caret" aria-hidden="true">▾</span> ');
      const toggle = () => {
        const collapsed = g.classList.toggle('collapsed');
        h3.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      };
      h3.onclick = toggle;
      h3.onkeydown = e => { if (e.key === 'Enter' || e.key === ' '){ e.preventDefault(); toggle(); } };
    }
  });

  const nav = document.createElement('div');
  nav.className = 'lf-nav';
  nav.setAttribute('role', 'navigation');
  nav.setAttribute('aria-label', t('lfNavLabel'));
  const anchors = grps.map((g, i) => {
    const h3 = g.querySelector('h3');
    const label = (h3 ? h3.textContent : (key + ' ' + (i+1))).replace(/^▾\s*/, '').trim() || (key + ' ' + (i+1));
    const searchable = LANG === 'en' ? (label + ' ' + trText(label)) : label;
    return '<button type="button" class="lf-anchor" data-lf-target="' + g.id + '"' +
      ' aria-current="false" data-lf-label="' + esc(searchable) + '">' +
      '<span class="lf-dot" aria-hidden="true"></span><span>' + esc(label) + '</span>' +
      '<span class="lf-n">' + (i+1) + '</span></button>';
  }).join('');
  nav.innerHTML = '<div class="lf-tools">' +
      '<input type="text" class="lf-search" data-lf-search placeholder="' + esc(t('lfSearch')) + '" aria-label="' + esc(t('lfSearch')) + '">' +
      '<div class="lf-mini">' +
        '<button type="button" class="mini" data-lf-all="open">' + esc(t('lfExpand')) + '</button>' +
        '<button type="button" class="mini" data-lf-all="close">' + esc(t('lfCollapse')) + '</button>' +
      '</div></div><div class="lf-list">' + anchors + '</div>' +
      '<div class="lf-empty hidden" data-lf-empty>' + esc(t('lfNoMatch')) + '</div>';

  const body = document.createElement('div');
  body.className = 'lf-body';
  children.forEach(c => body.appendChild(c));   // 移动节点, 保留其上已绑定的事件
  box.innerHTML = '';
  box.classList.add('lf');
  box.appendChild(nav);
  box.appendChild(body);

  nav.querySelectorAll('[data-lf-target]').forEach(b => b.onclick = () => {
    const g = document.getElementById(b.dataset.lfTarget);
    if (!g) return;
    expandGroupOf(g);
    g.scrollIntoView({ behavior:'smooth', block:'start' });
    nav.querySelectorAll('[data-lf-target]').forEach(x => x.setAttribute('aria-current', x === b ? 'true' : 'false'));
  });
  const search = nav.querySelector('[data-lf-search]');
  search.oninput = () => {
    const q = search.value.trim().toLowerCase();
    let shown = 0;
    nav.querySelectorAll('[data-lf-target]').forEach(b => {
      const hit = !q || (b.dataset.lfLabel || '').toLowerCase().includes(q);
      b.style.display = hit ? '' : 'none';
      const g = document.getElementById(b.dataset.lfTarget);
      if (g) g.style.display = hit ? '' : 'none';
      if (hit) shown++;
    });
    const empty = nav.querySelector('[data-lf-empty]');
    if (empty) empty.classList.toggle('hidden', shown > 0);
  };
  nav.querySelectorAll('[data-lf-all]').forEach(b => b.onclick = () => {
    const collapse = b.dataset.lfAll === 'close';
    grps.forEach(g => {
      g.classList.toggle('collapsed', collapse);
      const h3 = g.querySelector('h3');
      if (h3) h3.setAttribute('aria-expanded', collapse ? 'false' : 'true');
    });
  });
}
function decorateLongForms(){
  $$('.lf-nav [data-lf-target]').forEach(b => {
    const g = document.getElementById(b.dataset.lfTarget);
    if (!g) return;
    const st = g.querySelector('.strength');
    const weak = st && /\bs[12]\b/.test(st.className);
    const hasBad = !!g.querySelector('input.bad') || !!g.querySelector('.str-rule.bad') || !!weak;
    b.classList.toggle('has-err', hasBad);
  });
}
function refreshAnchors(){
  $$('.lf').forEach(lf => {
    const nav = lf.querySelector('.lf-nav'), body = lf.querySelector('.lf-body');
    if (!nav || !body) return;
    const grps = [...body.querySelectorAll('.grp')];
    if (!grps.length) return;
    let active = grps[0];
    for (const g of grps){ if (g.getBoundingClientRect().top <= 150) active = g; }
    nav.querySelectorAll('[data-lf-target]').forEach(b =>
      b.setAttribute('aria-current', b.dataset.lfTarget === active.id ? 'true' : 'false'));
  });
}

/* ---------- 密码页: 批量生成 / 导出凭据 ---------- */
function genAllSecrets(){
  const done = new Set();
  const inputs = [...document.querySelectorAll('#pwdBox input[data-sec]')];
  for (const it of (CATALOG.secrets || [])){
    if (it.type === 'webhook' || it.secret === false) continue;   // 用户名不随机
    if (!it.services.some(s => selected.has(s)) || done.has(it.key)) continue;
    done.add(it.key);
    const v = it.type === 'nacos_token' ? randToken() : randPwd(16);
    state.secrets[it.key] = v;
    const inp = inputs.find(i => i.dataset.sec === it.key);
    if (inp){ inp.value = v; inp.type = 'text'; }
    const sb = document.querySelector('#pwdBox [data-show="' + it.key + '"]');
    if (sb) sb.textContent = t('pwdHide');
    syncStrength(it.key);
  }
  saveLocal(); refreshReadiness();
  toast(t('genAllDone'));
}
function exportCredentials(){
  const project = ($('#project') && $('#project').value.trim()) || 'project';
  const creds = [], done = new Set();
  for (const it of (CATALOG.secrets || [])){
    if (!it.services.some(s => selected.has(s)) || done.has(it.key)) continue;
    done.add(it.key);
    creds.push({ key: it.key, label: trLabel(it.label),
      type: it.secret === false ? 'username' : 'secret',
      value: String(state.secrets[it.key] ?? '') });
  }
  const data = { project: project, generated_at: new Date().toISOString(), credentials: creds };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = project + '-credentials.json';
  a.click(); URL.revokeObjectURL(a.href);
  toast(t('exportCredsDone'));   // 只下载文件, 不把密码回显到页面文本
}

/* ---------- 预览: 行号 / 服务折叠 / 纯 JS 语法高亮 ---------- */
function hlLine(line){
  const re = /(#.*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|\b(\d+(?:\.\d+)?)\b|(^\s*-?\s*[A-Za-z_][\w.\-]*(?=\s*:))|(\b(?:true|false|null|yes|no|on|off)\b)|(\$\{?[A-Za-z_][A-Za-z0-9_]*\}?)/g;
  let out = '', last = 0, m;
  while ((m = re.exec(line))){
    out += esc(line.slice(last, m.index));
    let cls = '';
    if (m[1]) cls = 'syn-com';
    else if (m[2]) cls = 'syn-str';
    else if (m[3]) cls = 'syn-num';
    else if (m[4]) cls = 'syn-key';
    else if (m[5]) cls = 'syn-bool';
    else if (m[6]) cls = 'syn-var';
    out += '<span class="' + cls + '">' + esc(m[0]) + '</span>';
    last = m.index + m[0].length;
    if (m[0].length === 0) re.lastIndex++;
  }
  return out + esc(line.slice(last));
}
function codeSectionStarts(lines){
  const out = [];
  for (let i = 0; i < lines.length; i++){
    const L = lines[i]; let m;
    if ((m = L.match(/^\s*#\s*[-=]{3,}\s*(.*?)\s*[-=]{3,}\s*$/))){ out.push({i:i, title:(m[1]||'').trim() || L.trim()}); continue; }
    if ((m = L.match(/^\s*#\s*-{3,}\s*(.+)$/))){ out.push({i:i, title:m[1].replace(/-{2,}\s*$/, '').trim() || L.trim()}); continue; }
    if ((m = L.match(/^( {0,2})([A-Za-z_][\w.\-]*):\s*(#.*)?$/))){ out.push({i:i, title:m[2]}); continue; }
    if ((m = L.match(/^\s*(?:function\s+)?([A-Za-z_][\w-]*)\s*\(\)\s*\{/))){ out.push({i:i, title:m[1] + '()'}); }
  }
  return out;
}
function splitCodeSections(lines, starts){
  if (!starts.length) return [{ title:t('codeHeader'), start:0, end:lines.length - 1 }];
  const secs = [];
  if (starts[0].i > 0) secs.push({ title:t('codeHeader'), start:0, end:starts[0].i - 1 });
  for (let s = 0; s < starts.length; s++){
    const st = starts[s].i;
    const en = (s + 1 < starts.length ? starts[s + 1].i : lines.length) - 1;
    secs.push({ title:starts[s].title, start:st, end:Math.max(st, en) });
  }
  return secs;
}
function renderCode(text){
  const lines = String(text || '').split('\n');
  const secs = splitCodeSections(lines, codeSectionStarts(lines));
  const foldable = secs.length > 1;   // 单组(如 .env)不折叠, 避免整页被收起
  let h = '';
  if (foldable){
    h += '<div class="code-tools">' +
      '<button type="button" class="mini" data-code-fold="open">' + esc(t('codeExpandAll')) + '</button>' +
      '<button type="button" class="mini" data-code-fold="close">' + esc(t('codeCollapseAll')) + '</button>' +
      '<span class="code-meta">' + lines.length + ' ' + esc(t('codeLines')) + ' · ' + secs.length + ' ' + esc(t('codeGroups')) + '</span></div>';
  }
  secs.forEach(sec => {
    const open = !foldable;   // 默认折叠到服务级
    h += '<div class="code-grp" data-open="' + (open ? 1 : 0) + '">' +
      '<div class="code-grp-h" role="button" tabindex="0" aria-expanded="' + open + '">' +
        '<span class="cg-caret" aria-hidden="true">▸</span>' +
        '<span class="cg-title">' + esc(sec.title) + '</span>' +
        '<span class="cg-range">L' + (sec.start + 1) + '–L' + (sec.end + 1) + '</span>' +
        '<span class="cg-count">' + (sec.end - sec.start + 1) + ' ' + esc(t('codeLines')) + '</span></div>' +
      '<div class="code-grp-body"' + (open ? '' : ' hidden') + '>';
    for (let i = sec.start; i <= sec.end; i++){
      h += '<div class="cline"><span class="ln">' + (i + 1) + '</span><span class="lc">' + hlLine(lines[i]) + '</span></div>';
    }
    h += '</div></div>';
  });
  return h;
}
function toggleCodeGroup(grp){
  if (!grp) return;
  const open = grp.getAttribute('data-open') !== '1';
  grp.setAttribute('data-open', open ? '1' : '0');
  const body = grp.querySelector('.code-grp-body'); if (body) body.hidden = !open;
  const h = grp.querySelector('.code-grp-h'); if (h) h.setAttribute('aria-expanded', String(open));
}
function setAllCodeGroups(open){
  $$('#previewPre .code-grp').forEach(g => {
    g.setAttribute('data-open', open ? '1' : '0');
    const body = g.querySelector('.code-grp-body'); if (body) body.hidden = !open;
    const h = g.querySelector('.code-grp-h'); if (h) h.setAttribute('aria-expanded', String(open));
  });
}
/* ---------- 预览: 行级 diff (内存保存上一次预览文本) ---------- */
function lcsDiff(a, b){
  const n = a.length, m = b.length;
  if (n * m > 400000){   // 超大文本退化为逐行对齐, 避免 O(n*m) 卡顿
    const ops = [], L = Math.max(n, m);
    for (let i = 0; i < L; i++){
      const x = i < n ? a[i] : null, y = i < m ? b[i] : null;
      if (x === y) ops.push(['=', x, i + 1, i + 1]);
      else { if (x !== null) ops.push(['-', x, i + 1, null]); if (y !== null) ops.push(['+', y, null, i + 1]); }
    }
    return ops;
  }
  const dp = [];
  for (let i = 0; i <= n; i++) dp.push(new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i+1][j+1] + 1 : Math.max(dp[i+1][j], dp[i][j+1]);
  const ops = []; let i = 0, j = 0;
  while (i < n && j < m){
    if (a[i] === b[j]){ ops.push(['=', a[i], i + 1, j + 1]); i++; j++; }
    else if (dp[i+1][j] >= dp[i][j+1]){ ops.push(['-', a[i], i + 1, null]); i++; }
    else { ops.push(['+', b[j], null, j + 1]); j++; }
  }
  while (i < n){ ops.push(['-', a[i], i + 1, null]); i++; }
  while (j < m){ ops.push(['+', b[j], null, j + 1]); j++; }
  return ops;
}
function renderDiff(oldT, newT){
  const ops = lcsDiff(String(oldT || '').split('\n'), String(newT || '').split('\n'));
  let added = 0, removed = 0;
  for (const o of ops){ if (o[0] === '+') added++; else if (o[0] === '-') removed++; }
  let h = '<div class="diff-head">' + esc(t('diffTitle')) + '</div>' +
    '<div class="diff-stat">+' + added + ' ' + esc(t('diffAdd')) + ' / -' + removed + ' ' + esc(t('diffDel')) + '</div>' +
    '<div class="diff-body">';
  for (const o of ops){
    const k = o[0], cls = k === '+' ? 'diff-add' : k === '-' ? 'diff-del' : 'diff-ctx';
    const sign = k === '+' ? '+' : k === '-' ? '-' : ' ';
    h += '<div class="diff-line ' + cls + '">' +
      '<span class="dl-a">' + (o[2] == null ? '' : o[2]) + '</span>' +
      '<span class="dl-b">' + (o[3] == null ? '' : o[3]) + '</span>' +
      '<span class="dl-s">' + sign + '</span>' +
      '<span class="dl-t">' + hlLine(String(o[1])) + '</span></div>';
  }
  return h + '</div>';
}
/* ---------- 预览三级提示框: 错误(阻断) / 警告(可继续) / 信息 ---------- */
function sumGroup(kind, title, items, open, mark){
  const marker = kind === 'err' ? '⛔' : kind === 'warn' ? '⚠' : 'ℹ';
  let h = '<details class="sum-grp sum-' + kind + '"' + (open ? ' open' : '') + '>' +
    '<summary><span class="sum-marker" aria-hidden="true">' + marker + '</span><b>' + esc(title) + '</b>' +
    '<span class="sum-count">' + items.length + '</span><span class="sum-caret" aria-hidden="true">▾</span></summary>' +
    '<ul class="sum-list">';
  for (const it of items){
    const text = typeof it === 'string' ? it : it.text;
    const rd = typeof it === 'string' ? '' : (it.rd || '');
    h += '<li' + (rd ? ' class="sum-link" data-rd="' + esc(rd) + '" tabindex="0"' : '') + '>' +
      (mark ? '<span class="sum-x" aria-hidden="true">⛔</span>' : '') + esc(text) + '</li>';
  }
  if (!items.length) h += '<li class="sum-none">' + esc(t('sumNone')) + '</li>';
  return h + '</ul></details>';
}
function renderPreviewNotice(d){
  const r = collectReadiness();
  const errItems = [];
  r.materials.forEach(x => errItems.push({ text:x.label, rd:'materials' }));
  r.ports.forEach(x => errItems.push({ text:x.label, rd:'ports' }));
  r.passwords.forEach(x => {
    const tag = x.problem === 'weak' ? t('sumPwdWeak') : x.problem === 'illegal' ? t('sumPwdIllegal') : t('sumPwdEmpty');
    errItems.push({ text:x.label + ' · ' + tag, rd:'passwords' });
  });
  const warnItems = (d.warnings || []).map(w => String(trMsg(w)));
  r.k8s.forEach(x => warnItems.push(x.label));
  const infoItems = [];
  if ((d.images || []).length) infoItems.push(t('sumImages') + ' ' + (d.images || []).join(', '));
  if (d.backup_crons && d.backup_crons.length) infoItems.push(t('sumBackup') + ' ' + d.backup_crons.join('; '));
  infoItems.push(t('sumDeploy'));
  $('#msg').innerHTML = '<div class="sum-box">' +
    sumGroup('err', t('sumErrTitle'), errItems, true, true) +
    sumGroup('warn', t('sumWarnTitle'), warnItems, false, false) +
    sumGroup('info', t('sumInfoTitle'), infoItems, false, false) + '</div>';
  $('#msg').querySelectorAll('[data-rd]').forEach(li => {
    li.onclick = () => jumpToReadiness(li.dataset.rd);
    li.onkeydown = e => { if (e.key === 'Enter' || e.key === ' '){ e.preventDefault(); jumpToReadiness(li.dataset.rd); } };
  });
}

init().then(() => {
  applyI18n(document);
  // 英文词条替换会改变步骤页签宽度, 胶囊位置需按新布局重算
  if (typeof movePill === 'function') movePill(curStep);
});
