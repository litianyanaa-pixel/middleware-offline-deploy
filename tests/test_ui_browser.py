# -*- coding: utf-8 -*-
"""前端视图 / 流程浏览器测试 (Playwright + 系统 Edge/Chrome)。

真实启动本地打包器 Web 服务, 用系统浏览器跑完整 5 步向导并截图核对视图。
浏览器用系统已装的 Edge/Chrome, 不需要 `playwright install` 下载浏览器。

运行:
  TMPDIR='E:\\tmp\\ui' TMP='E:\\tmp\\ui' TEMP='E:\\tmp\\ui' \\
    python -m pytest tests/test_ui_browser.py -q -s
截图目录: 环境变量 UI_SHOT_DIR, 缺省为系统临时目录/packer-ui-shots。
无 playwright 或找不到浏览器时自动 skip; 本机跑请务必把 TMPDIR 指到 E 盘。
"""
import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

import pytest

pytest.importorskip("playwright.sync_api", reason="未安装 playwright, 跳过浏览器测试")
from playwright.sync_api import sync_playwright  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SHOT_DIR = Path(os.environ.get("UI_SHOT_DIR") or (Path(tempfile.gettempdir()) / "packer-ui-shots"))
BROWSERS = [
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
]


def _browser_exe():
    for p in BROWSERS:
        if Path(p).is_file():
            return p
    pytest.skip("未找到系统 Edge/Chrome, 跳过浏览器测试")


def _free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


@pytest.fixture(scope="module")
def app_server():
    port = _free_port()
    proc = subprocess.Popen(
        [sys.executable, str(ROOT / "packer.py"), "--no-browser", "--port", str(port)],
        cwd=str(ROOT), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    base = "http://127.0.0.1:%d" % port
    try:
        for _ in range(80):
            try:
                urllib.request.urlopen(base + "/api/catalog", timeout=1).read()
                break
            except Exception:
                time.sleep(0.25)
        else:
            pytest.skip("本地打包器服务未能启动, 跳过浏览器测试")
        yield base
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


@pytest.fixture(scope="module")
def playwright_engine():
    with sync_playwright() as p:
        yield p


@pytest.fixture
def page(app_server, playwright_engine):
    browser = playwright_engine.chromium.launch(
        executable_path=_browser_exe(), headless=True,
        args=["--no-sandbox", "--disable-dev-shm-usage"])
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
    pg = ctx.new_page()
    errors = []
    pg.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    pg.on("console", lambda m: errors.append("console: " + m.text) if m.type == "error" else None)
    pg.goto(app_server, wait_until="domcontentloaded", timeout=30000)
    pg.wait_for_selector(".wtab", timeout=15000)
    pg.wait_for_timeout(1200)
    SHOT_DIR.mkdir(parents=True, exist_ok=True)
    yield pg, errors, ctx
    ctx.close()
    browser.close()


def _shot(pg, name):
    pg.screenshot(path=str(SHOT_DIR / name), full_page=False)


def _step(pg, n):
    pg.locator('button.wtab[data-v="%d"]' % n).click()
    pg.wait_for_timeout(600)


def test_ui_full_wizard_flow(page):
    """视图 + 流程: 5 步向导、服务卡片、长表单、密码批量、预览、配置导出"""
    pg, errors, ctx = page
    assert pg.locator(".wtab").count() == 5
    assert pg.locator("#statLine").count() == 1
    assert pg.locator("#statLine").inner_text().strip()
    _shot(pg, "01-basic.png")

    # 步骤 2: 套件轻分组 + 服务卡主选择单元 + 就绪度联动
    _step(pg, 2)
    assert pg.locator("#suiteBox .suite-group").count() >= 1, "套件应为轻分组"
    cards = pg.locator("#svcCats .svc")
    assert cards.count() >= 5
    before = pg.locator("#svcCats .svc.on").count()
    cards.first.click()
    pg.wait_for_timeout(400)
    assert pg.locator("#svcCats .svc.on").count() != before
    assert pg.locator("#statLine .rd-state").count() == 1, "底部状态条应给出就绪度"
    _shot(pg, "02-services.png")

    # 步骤 3: 长表单左侧粘性锚点 + 端口输入
    _step(pg, 3)
    assert pg.locator("#portBox .lf-nav").count() == 1, "端口页应有服务锚点导航"
    ports = pg.locator("#portBox input[data-port]")
    assert ports.count() >= 2
    _shot(pg, "03-ports.png")

    # 步骤 4: 批量随机 + 凭据导出(只下载, 不回显)
    _step(pg, 4)
    assert pg.locator("#btnGenAll").count() == 1 and pg.locator("#btnExportCreds").count() == 1
    pg.locator("#btnGenAll").click()
    pg.wait_for_timeout(400)
    with pg.expect_download(timeout=15000) as dl:
        pg.locator("#btnExportCreds").click()
    creds = json.loads(Path(dl.value.path()).read_text(encoding="utf-8"))
    assert "credentials" in creds and isinstance(creds["credentials"], list)
    _shot(pg, "04-secrets.png")

    # 步骤 5: 预览(不触发真实打包) — 代码块折叠工具 + 三级提示分组
    _step(pg, 5)
    pg.locator("#btnPreview").click()
    pg.wait_for_function("document.querySelector('#previewPre') && document.querySelector('#previewPre').innerText.length > 50", timeout=30000)
    assert pg.locator("#previewPre .code-tools").count() == 1, "代码块应有行号/折叠工具"
    assert pg.locator("#msg .sum-box").count() == 1, "提示应分错误/警告/信息三级"
    assert pg.locator("#step5Empty").is_hidden(), "预览生成后应收起空状态提示"
    pg.locator("#btnDiff").click()
    pg.wait_for_timeout(500)
    _shot(pg, "05-preview.png")

    # 导出配置: 必须带 schema_version(契约版本化)
    with pg.expect_download(timeout=15000) as dl2:
        pg.locator("#btnExport").click()
    cfg = json.loads(Path(dl2.value.path()).read_text(encoding="utf-8"))
    assert cfg.get("schema_version") == 1
    assert "Change_Me" not in pg.locator("body").inner_text(), "密码不得回显到页面"
    assert not errors, "页面存在 JS 错误: %s" % errors[:5]


def test_ui_mysql_lower_case_toggle_flows_to_export(page):
    """MySQL 表名大小写不敏感开关: 步骤 2 部署形态勾选后, 导出配置携带该开关 (预览/打包链路
    由 tests/test_packer.py 的 gen_compose 断言覆盖)"""
    pg, errors, ctx = page
    _step(pg, 2)
    lc = pg.locator('#topoBox input[data-lc="mysql8"]')
    assert lc.count() == 1, "MySQL 8.0 部署形态应有表名大小写不敏感开关"
    assert not lc.is_checked()
    lc.scroll_into_view_if_needed()
    _shot(pg, "06-lowercase-off.png")
    lc.click()
    pg.wait_for_timeout(300)
    assert lc.is_checked()
    _shot(pg, "07-lowercase-on.png")
    _step(pg, 5)
    pg.locator("#btnPreview").click()
    pg.wait_for_function(
        "document.querySelector('#previewPre') && document.querySelector('#previewPre').innerText.length > 50",
        timeout=30000)
    # 导出配置必须带 schema_version 与开关值(契约 _CONFIG_KEYS.features 指纹覆盖)
    with pg.expect_download(timeout=15000) as dl:
        pg.locator("#btnExport").click()
    cfg = json.loads(Path(dl.value.path()).read_text(encoding="utf-8"))
    assert cfg["features"]["lower_case_mysql8"] is True
    assert not errors, "页面存在 JS 错误: %s" % errors[:5]


def test_ui_readiness_reports_blockers(page):
    """制造端口冲突 -> 底部就绪度与步骤条应显示阻塞项"""
    pg, errors, ctx = page
    _step(pg, 3)
    ports = pg.locator("#portBox input[data-port]")
    if ports.count() >= 2:
        ports.nth(0).fill("18080")
        ports.nth(1).fill("18080")
        pg.wait_for_timeout(700)
        assert pg.locator("#statLine .rd-state.bad, #statLine .rd-chip.bad").count() >= 1, \
            "端口冲突应在就绪度里报阻塞"
        assert pg.locator(".wbadge.stepstat.bad").count() >= 1, "步骤条应有错误态"
        _shot(pg, "06-blocked.png")
    assert not errors, "页面存在 JS 错误: %s" % errors[:5]


def test_ui_i18n_switch(page):
    """中英切换: 关键导航文案应变为英文, 再切回中文"""
    pg, errors, ctx = page
    zh = pg.locator(".wtab").first.inner_text()
    pg.locator("#btnLang").click()
    pg.wait_for_timeout(900)
    en = pg.locator(".wtab").first.inner_text()
    assert en != zh and any(c.isalpha() and ord(c) < 128 for c in en), \
        "切换后步骤条应为英文: %r" % en
    _shot(pg, "07-en.png")
    pg.locator("#btnLang").click()
    pg.wait_for_timeout(900)
    assert pg.locator(".wtab").first.inner_text() == zh
    assert not errors, "页面存在 JS 错误: %s" % errors[:5]


def test_ui_dark_mode_and_responsive(app_server, playwright_engine):
    """深色模式 + 900px 断点响应式: 无横向溢出, 深色背景生效"""
    browser = playwright_engine.chromium.launch(
        executable_path=_browser_exe(), headless=True,
        args=["--no-sandbox", "--disable-dev-shm-usage"])
    try:
        dark = browser.new_context(viewport={"width": 1440, "height": 900}, color_scheme="dark")
        pg = dark.new_page()
        pg.goto(app_server, wait_until="domcontentloaded", timeout=30000)
        pg.wait_for_timeout(1200)
        bg = pg.evaluate("getComputedStyle(document.body).backgroundColor")
        nums = [int(x) for x in bg.replace("rgba(", "").replace("rgb(", "").replace(")", "").split(",")[:3] if x.strip().isdigit()]
        assert nums and sum(nums) / len(nums) < 110, "深色模式背景应偏暗: %s" % bg
        repeat = pg.evaluate("getComputedStyle(document.querySelector('select')).backgroundRepeat")
        assert repeat == "no-repeat", "深色模式下拉箭头不得平铺: %s" % repeat
        _shot(pg, "08-dark.png")
        dark.close()

        small = browser.new_context(viewport={"width": 800, "height": 900})
        pg2 = small.new_page()
        pg2.goto(app_server, wait_until="domcontentloaded", timeout=30000)
        pg2.wait_for_timeout(1200)
        assert pg2.locator(".wtab").count() == 5
        overflow = pg2.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        assert overflow <= 30, "窄屏不应出现横向溢出: %s px" % overflow
        _shot(pg2, "09-narrow.png")
        small.close()
    finally:
        browser.close()


def test_ui_clear_button_always_visible(page):
    """清空选择按钮默认就在(禁用态), 选中后可用, 点击后真的清空"""
    pg, errors, ctx = page
    _step(pg, 2)
    clear = pg.locator("#catChips .chip-f.clear")
    assert clear.count() == 1, "清空选择按钮应始终存在, 不能等选中才出现"
    if pg.locator("#svcCats .svc.on").count():
        clear.click()          #  fixture 可能从 localStorage 恢复了上次的勾选
        pg.wait_for_timeout(300)
        clear = pg.locator("#catChips .chip-f.clear")
    assert clear.is_disabled(), "未选中时应为禁用态"
    pg.locator("#svcCats .svc").first.click()
    pg.wait_for_timeout(350)
    assert pg.locator("#svcCats .svc.on").count() >= 1
    assert not pg.locator("#catChips .chip-f.clear").is_disabled(), "有勾选时应可点击"
    pg.locator("#catChips .chip-f.clear").click()
    pg.wait_for_timeout(350)
    assert pg.locator("#svcCats .svc.on").count() == 0, "点击后应清空全部选择"
    assert pg.locator("#catChips .chip-f.clear").is_disabled()
    assert not errors, "页面存在 JS 错误: %s" % errors[:5]


def test_ui_card_center_click_toggles(page):
    """回归: 版本下拉曾在 label 下方横跨卡片正中(select stopPropagation 吞掉点击),
    点卡片中部必须仍能勾选/取消 — 下拉只应吞掉自己身上的点击"""
    pg, errors, ctx = page
    _step(pg, 2)
    # 有多版本下拉的服务卡(nginx 必在)存在
    assert pg.locator('select[data-sver="nginx"]').count() == 1
    before = pg.locator("#svcCats .svc.on").count()
    pg.locator('.svc[data-key="nginx"]').click()   # Playwright 默认点元素正中
    pg.wait_for_timeout(350)
    after = pg.locator("#svcCats .svc.on").count()
    assert after != before, "点卡片正中应触发勾选切换(不能被版本下拉挡住)"
    pg.locator('.svc[data-key="nginx"]').click()   # 复原
    pg.wait_for_timeout(350)
    assert pg.locator("#svcCats .svc.on").count() == before
    # 下拉自身切换仍正常
    pg.locator('select[data-sver="nginx"]').select_option(
        pg.evaluate("() => (state.service_versions.nginx || '1.31.5') === '1.31.5' ? '1.31.8' : '1.31.5'"))
    pg.wait_for_timeout(350)
    switched = pg.evaluate("() => state.service_versions.nginx")
    assert switched in ("1.31.5", "1.31.8")
    assert not errors, "页面存在 JS 错误: %s" % errors[:5]


def test_ui_k8s_missing_material_is_info_not_problem(page):
    """缺料会自动补齐 -> 信息级, 不报红色问题; 点开明细能定位到具体缺料项"""
    pg, errors, ctx = page
    # 固定成「kk 二进制缺失」场景, 不依赖本机物料是否恰好齐全
    pg.evaluate("""() => {
      if (typeof CATALOG !== 'undefined' && CATALOG.files_present)
        CATALOG.files_present['cluster_kk_amd64'] = false;
      if (typeof state !== 'undefined'){
        state.cluster.enabled = true;
        state.cluster.roles = {'0': 'control-plane'};   // 排除配置类提醒, 只留缺料
        state.servers = [{name:'node1', user:'root', ip:'10.0.0.1', ssh:22, pass:''}];
      }
      if (typeof renderClusterCard === 'function') renderClusterCard();
      if (typeof refreshReadiness === 'function') refreshReadiness();
    }""")
    pg.wait_for_timeout(500)
    badge1 = pg.locator("#stb1")
    cls = (badge1.get_attribute("class") or "").split()
    assert "bad" not in cls and "notice" not in cls, \
        "单纯缺料不该有红色/黄色徽标: %r %r" % (badge1.inner_text(), cls)
    assert "问题" not in badge1.inner_text(), "单纯缺料不该报『问题』: %r" % badge1.inner_text()
    assert pg.locator("#statLine .rd-state.ok").count() == 1, "缺料不应阻断打包"
    info = pg.locator("#statLine .rd-chip.info")
    assert info.count() == 1, "应以信息级 chip 告知会自动补齐"
    assert "自动补齐" in info.inner_text()

    info.click()
    pg.wait_for_timeout(350)
    panel = pg.locator("#rdPanel")
    assert panel.is_visible(), "点击 chip 应展开可核对的明细面板"
    assert panel.locator(".rd-item").count() >= 1
    assert panel.locator(".rd-tag.info").count() >= 1, "明细需标注『自动补齐』而非阻断"
    assert "kk 二进制" in panel.inner_text(), "明细应写明具体缺什么"
    _shot(pg, "10-k8s-info-panel.png")

    panel.locator(".rd-item").first.click()
    pg.wait_for_timeout(450)
    assert pg.locator("#k8sMatBadge.rd-target").count() == 1, "定位应高亮卡片上的缺料徽章"
    # 缺料说明只在徽章里出现一次, 不再重复一条信息条
    assert pg.locator("#k8sSvcCard .warnline.is-info").count() == 0, "卡片内不该再重复缺料说明"
    assert pg.locator("#k8sSvcCard .warnline").is_hidden(), "仅 ARM64 阻断时才显示 warnline"
    card_text = pg.locator("#k8sSvcCard").inner_text()
    assert card_text.count("kk 二进制") == 1, "同一缺料信息在卡片内只能出现一次: %r" % card_text
    _shot(pg, "11-k8s-info-located.png")

    # 步骤徽标本身也可点开明细, hover title 已列出具体条目
    badge1.click()
    pg.wait_for_timeout(300)
    assert pg.locator("#rdPanel").is_visible()
    assert not errors, "页面存在 JS 错误: %s" % errors[:5]


def test_ui_image_material_badge_on_middleware_step(page):
    """回归: 镜像缺料要记到「选择中间件」徽标(tab2), 不再误记到基础设施(tab1) —
    版本下拉在中间件页, 用户在 tab2 换个版本就能消除阻断"""
    pg, errors, ctx = page
    _step(pg, 2)
    # 场景固定化: 无论仓库将来是否补了 1.31.8 的 tar, 测试都强制判缺
    pg.evaluate("() => { if (typeof CATALOG !== 'undefined' && CATALOG.files_present) "
                "CATALOG.files_present['img_nginx_1.31.8_amd64'] = false; }")
    if not pg.locator('.svc[data-key="nginx"].on').count():
        pg.locator('.svc[data-key="nginx"]').click()
        pg.wait_for_timeout(350)
    pg.locator('select[data-sver="nginx"]').select_option('1.31.8')
    pg.wait_for_timeout(600)

    b1, b2 = pg.locator("#stb1"), pg.locator("#badge2")
    cls1 = (b1.get_attribute("class") or "").split()
    assert "bad" not in cls1 and "问题" not in b1.inner_text(), \
        "镜像缺料不应记到基础设施徽标: %r %r" % (b1.inner_text(), cls1)
    cls2 = (b2.get_attribute("class") or "").split()
    assert "bad" in cls2 and "问题" in b2.inner_text(), \
        "镜像缺料应让「选择中间件」徽标变红: %r %r" % (b2.inner_text(), cls2)
    assert "NGINX" in (b2.get_attribute("title") or ""), "徽标 hover 应写明是 NGINX 镜像缺料"

    # 徽标点开明细面板: 只列本步骤的条目, 标注阻断
    b2.click()
    pg.wait_for_timeout(400)
    panel = pg.locator("#rdPanel")
    assert panel.is_visible(), "点击「选择中间件」徽标应展开明细面板"
    assert "NGINX 镜像" in panel.inner_text(), "明细应写明具体缺什么"
    assert panel.locator(".rd-tag.bad").count() >= 1

    # 点明细项: 应跳到中间件页并高亮 nginx 卡片(当场可换版本消除阻断)
    _step(pg, 1)   # 先离开中间件页, 让「跳到 tab2」可被观察
    pg.wait_for_timeout(200)
    panel.locator(".rd-item").first.click()
    pg.wait_for_timeout(450)
    card = pg.locator('.svc[data-key="nginx"]')
    assert pg.evaluate("() => String(curStep)") == "2", "定位应跳到「选择中间件」页"
    assert "flash-card" in (card.get_attribute("class") or ""), "定位应高亮 nginx 卡片"
    # 换回有料的版本 -> 阻断消除(徽标恢复)
    pg.locator('select[data-sver="nginx"]').select_option('1.31.5')
    pg.wait_for_timeout(600)
    cls2_after = (pg.locator("#badge2").get_attribute("class") or "").split()
    assert "bad" not in cls2_after, "换回有物料的版本后「选择中间件」徽标应恢复"
    assert not errors, "页面存在 JS 错误: %s" % errors[:5]


def test_ui_version_select_syncs_on_config_apply(page):
    """回归: applyConfig(导入配置/启动恢复本地配置)只走 renderSvcGridSync 不重画卡片,
    版本下拉必须同步到 state — 曾出现下拉显示 1.31.5 而 state 是 1.31.8、
    就绪度按 1.31.8 报缺料的显示/状态分叉(用户截图: 报错说 1.31.8, 下拉却是 1.31.5)"""
    pg, errors, ctx = page
    _step(pg, 2)
    if not pg.locator('.svc[data-key="nginx"].on').count():
        pg.locator('.svc[data-key="nginx"]').click()
        pg.wait_for_timeout(350)
    # 缺料前提不依赖真实仓库状态(物料补齐后该用例曾因此误红): 强制判缺 1.31.8
    pg.evaluate("() => { CATALOG.files_present['img_nginx_1.31.8_amd64'] = false; "
                "CATALOG.files_present['img_nginx_1.31.8_arm64'] = false; }")
    # 模拟 applyConfig 的路径: 不经下拉 onchange, 直接改 state 后只做 grid sync
    pg.evaluate("() => { state.service_versions.nginx = '1.31.8'; "
                "renderSvcGridSync(); refreshReadiness(); }")
    pg.wait_for_timeout(500)
    assert pg.locator('select[data-sver="nginx"]').input_value() == '1.31.8', \
        "state 改为 1.31.8 后下拉应同步显示 1.31.8 (显示与状态不得分叉)"
    # 阻断如实指向 1.31.8(缺料是真的), 且与下拉显示一致
    assert "1.31.8" in (pg.locator("#badge2").get_attribute("title") or ""), \
        "徽标 hover 应指向与下拉一致的版本"
    # 反向: state 回到 1.31.5, 下拉与阻断同时恢复
    pg.evaluate("() => { state.service_versions.nginx = '1.31.5'; "
                "renderSvcGridSync(); refreshReadiness(); }")
    pg.wait_for_timeout(500)
    assert pg.locator('select[data-sver="nginx"]').input_value() == '1.31.5'
    cls2 = (pg.locator("#badge2").get_attribute("class") or "").split()
    assert "bad" not in cls2, "回到有物料的 1.31.5 后不应再有镜像缺料阻断"
    assert not errors, "页面存在 JS 错误: %s" % errors[:5]


def test_ui_pack_done_offers_open_output_folder(page):
    """打包完成弹窗应给出「打开本地目录」: 完成态出现且点击调 /api/open_folder;
    进行中隐藏, 取消/失败不出现; 历史产物抽屉里有常驻入口(不真开文件管理器, stub api)"""
    pg, errors, ctx = page
    # 进行中: 打开目录按钮不可见
    pg.evaluate("() => openProgress()")
    pg.wait_for_timeout(200)
    assert not pg.locator("#mOpen").is_visible(), "打包进行中不应出现「打开本地目录」"
    # stub 掉 api 与轮询, 注入一次「打包完成」结果走真实 poll() 完成分支
    pg.evaluate("""() => {
      clearInterval(pollTimer); pollTimer = null;
      window.__calls = [];
      window.__api = api;
      window.api = (path, body) => {
        window.__calls.push([path, body === undefined ? null : body]);
        if (path === '/api/progress')
          return Promise.resolve({running:false, percent:100, done:1, total:1,
            speed:0, elapsed:1, eta:0, stage:'', current:'',
            downloads:[], result:{path:'dist/demo.tar.gz', size_mb:1, images:2,
                                  sha256:'abc', warnings:[]}});
        return Promise.resolve({ok:true});
      };
      poll();
    }""")
    pg.wait_for_timeout(1200)
    assert pg.locator("#mOpen").is_visible(), "打包完成后应出现「打开本地目录」"
    assert pg.locator("#mTitle").inner_text() == "打包完成"
    # 点击弹窗内按钮 -> 调 /api/open_folder
    pg.locator("#mOpen").click()
    pg.wait_for_timeout(300)
    # 关掉完成弹窗(遮罩会挡住页面按钮), 历史产物抽屉常驻入口同样接线
    pg.locator("#mClose").click()
    pg.wait_for_timeout(300)
    pg.locator("#btnOut").click()
    pg.wait_for_timeout(400)
    assert pg.locator("#btnOpenDist").is_visible()
    pg.locator("#btnOpenDist").click()
    pg.wait_for_timeout(300)
    calls = pg.evaluate("() => window.__calls")
    opens = [c for c in calls if c[0] == "/api/open_folder"]
    assert len(opens) == 2 and opens[0][1] == {} and opens[1][1] == {}, \
        "两个入口都应以 POST {} 调 /api/open_folder, 实际: %s" % calls
    assert not errors, "页面存在 JS 错误: %s" % errors[:5]


def test_ui_nginx_extra_confs_paste_and_roundtrip(page):
    """NGINX 子配置: 步骤3卡片随勾选显隐; 新增行/粘贴片段入配置; 导入恢复回显; 全空行不入配置"""
    pg, errors, ctx = page
    # 默认全选(含 nginx) -> 卡片可见
    _step(pg, 3)
    assert pg.locator("#sec-nginx-conf").is_visible()
    pg.locator("[data-nxadd]").click()
    pg.wait_for_timeout(200)
    snippet = "upstream demo {\n    server mysql8:13307;\n}\n"
    pg.locator('[data-nxf="0:name"]').fill("myapp.conf")   # 前端不拦, 后端归一去 .conf
    pg.locator('[data-nxf="0:content"]').fill(snippet)
    cfg = pg.evaluate("() => buildConfig()")
    assert cfg["nginx_extra_confs"] == [{"name": "myapp.conf", "content": snippet}]
    # 后端归一化后的配置导入 -> 行内回显已去 .conf 的名称
    cfg2 = dict(cfg)
    cfg2["nginx_extra_confs"] = [{"name": "myapp", "content": "keepalive 32;"}]
    pg.evaluate("(c) => applyConfig(c)", cfg2)
    _step(pg, 3)
    assert pg.locator('[data-nxf="0:name"]').input_value() == "myapp"
    assert pg.locator('[data-nxf="0:content"]').input_value() == "keepalive 32;"
    # 再加一条全空占位行: 不入配置(与自定义端口行同口径)
    pg.locator("[data-nxadd]").click()
    pg.wait_for_timeout(200)
    assert pg.evaluate("() => buildConfig()")["nginx_extra_confs"] == [
        {"name": "myapp", "content": "keepalive 32;"}]
    # 删除行清空配置
    pg.locator('[data-nxdel="0"]').click()
    pg.wait_for_timeout(200)
    assert pg.evaluate("() => buildConfig()")["nginx_extra_confs"] == []
    # 取消勾选 NGINX -> 卡片隐藏(与反代向导同规则)
    _step(pg, 2)
    pg.locator('.svc[data-key="nginx"]').click()
    pg.wait_for_timeout(350)
    _step(pg, 3)
    assert not pg.locator("#sec-nginx-conf").is_visible()
    assert not errors, "页面存在 JS 错误: %s" % errors[:5]


def test_ui_service_cards_render_brand_logos(page):
    """回归: packer_logos.js 曾被空占位覆盖, 全部卡片退化成字母头像。
    卡片头像必须渲染真实品牌 logo(LOGOS 源 + <img>), 无 logo 的服务仍走字母兜底"""
    pg, errors, ctx = page
    _step(pg, 2)
    n = pg.evaluate("() => (typeof LOGOS === 'undefined' ? 0 : Object.keys(LOGOS).length)")
    assert n >= 15, "LOGOS 应加载真实 logo 源(>=15 个条目), 实际 %d" % n
    img = pg.locator('.svc[data-key="nginx"] .avatar img')
    assert img.count() == 1, "nginx 卡片头像应为 <img> 品牌 logo, 而非字母块"
    assert (img.get_attribute("src") or "").startswith("data:image"), "nginx 头像应使用内联 logo 数据"
    # 无 logo 条目的服务(如 mysql_client)仍应渲染字母兜底, 不能空白
    fb = pg.locator('.svc[data-key="mysql_client"] .avatar .letter')
    assert fb.count() == 1, "无 logo 服务的字母头像兜底应保留"
    assert not errors, "页面存在 JS 错误: %s" % errors[:5]


# ---------------------------------------------------------------- 方案 A: Docker 引导弹窗
# 用请求拦截构造「需要/不需要本机 Docker」的预览与环境探测结果, 不触碰真实打包线程。
DOCKER_PREVIEW_NEED = {
    "compose": "", "env": "",
    "warnings": ["物料缺失(打包时缺失镜像将自动拉取, 需打包机 Docker 可用): nginx:1.25"
                 "|Missing materials (missing image tars auto-pull at pack time, Docker required): nginx:1.25"],
    "materials": {"rows": [
        {"group": "中间件镜像", "name": "nginx:1.25", "cached": False,
         "sources": ["docker pull(国内源候选, 需打包机 Docker)"], "note": ""}],
        "cached_n": 0, "total": 1},
}
DOCKER_PREVIEW_CLEAN = {
    "compose": "", "env": "", "warnings": [],
    "materials": {"rows": [
        {"group": "中间件镜像", "name": "nginx:1.25", "cached": True,
         "sources": [], "note": ""}], "cached_n": 1, "total": 1},
}
DOCKER_ENV_MISSING = {"platform": "Windows", "docker": {
    "found": False, "path": "", "version": "", "compose": False, "daemon": False}}
DOCKER_ENV_READY = {"platform": "Windows", "docker": {
    "found": True, "path": "C:/Program Files/Docker/docker.exe",
    "version": "Docker version 26.1.4", "compose": True, "daemon": True}}
DOCKER_PROGRESS_DONE = {
    "running": False, "percent": 100, "done": 1048576, "total": 1048576,
    "elapsed": 1, "speed": 0, "downloads": [], "stage": "", "current": "",
    "result": {"path": "mock.tar.gz", "size_mb": 1, "images": 0,
               "sha256": "", "warnings": []},
}


def _docker_routes(pg, holder):
    """holder: {'preview':..., 'env':..., 'calls': {'env':0,'pack':0}}

    全部返回 200(400 会被浏览器记成 console error); /api/pack 只计次,
    /api/progress 立刻给完成态, 不启动真实打包线程也不留轮询定时器。
    """
    def handler(route):
        url = route.request.url
        if url.endswith("/api/env"):
            holder["calls"]["env"] += 1
            route.fulfill(status=200, content_type="application/json",
                          body=json.dumps(holder["env"], ensure_ascii=False))
        elif url.endswith("/api/preview"):
            route.fulfill(status=200, content_type="application/json",
                          body=json.dumps(holder["preview"], ensure_ascii=False))
        elif url.endswith("/api/pack"):
            holder["calls"]["pack"] += 1
            route.fulfill(status=200, content_type="application/json",
                          body=json.dumps({"ok": True}))
        elif url.endswith("/api/progress"):
            route.fulfill(status=200, content_type="application/json",
                          body=json.dumps(DOCKER_PROGRESS_DONE))
        else:
            route.continue_()
    pg.route("**/api/*", handler)


def _reset_pack_modal(pg):
    """上一轮打包完成会留下遮罩, 复位后再点「开始打包」才能命中按钮"""
    pg.evaluate("""() => {
      if (typeof pollTimer !== 'undefined' && pollTimer){ clearInterval(pollTimer); pollTimer = null; }
      const m = document.querySelector('#modal'); if (m) m.classList.add('hidden');
      if (typeof msg === 'function') msg('');
    }""")


def test_ui_docker_guide_blocks_pack_until_choice(page):
    """视图+流程: 需要本机 Docker 时弹窗; 取消不打包, 跳过并继续才放行"""
    pg, errors, ctx = page
    holder = {"preview": DOCKER_PREVIEW_NEED, "env": DOCKER_ENV_MISSING,
              "calls": {"env": 0, "pack": 0}}
    _docker_routes(pg, holder)
    _step(pg, 5)
    dlg = pg.locator("#dockerHelp")

    pg.locator("#btnPack").click()
    dlg.wait_for(state="visible", timeout=10000)
    box = dlg.bounding_box()
    assert box and box["x"] > 150 and box["y"] > 20, \
        "弹窗应居中显示, 不能贴左上角: %r" % (box,)
    assert "未找到 docker" in pg.locator("#dhDetect").inner_text(), "应展示只读检测结果"
    assert pg.locator("#dhPlatforms .dh-plat").count() == 3, "应给出三平台安装方式"
    assert pg.locator("#dhPlatforms .dh-plat.folded").count() == 2, \
        "非当前平台应折叠成标题, 三个平台一屏可见"
    assert "当前系统" in pg.locator("#dhPlatforms").inner_text(), "应标出当前平台"
    assert "winget" in pg.locator("#dhPlatforms").inner_text(), "应给出可复制的安装命令"
    pg.locator('[data-dh-fold="Darwin"]').click()
    pg.wait_for_timeout(200)
    assert pg.locator('[data-dh-plat="Darwin"] .dh-cmd').is_visible(), "点标题应展开该平台命令"
    pg.locator('[data-dh-fold="Darwin"]').click()
    pg.wait_for_timeout(200)
    assert "不会替你安装" in pg.locator("#dhNote").inner_text(), "须明确声明不自动安装"
    dbox = dlg.bounding_box()
    for sel in ("#dhNote", "#dhMute"):
        bb = pg.locator(sel).bounding_box()
        assert bb and bb["y"] + bb["height"] <= dbox["y"] + dbox["height"] + 2, \
            "%s 应固定在弹窗可见区, 不能藏在滚动列表下面" % sel
    assert holder["calls"]["pack"] == 0, "弹窗期间不得开始打包"
    _shot(pg, "12-docker-guide.png")

    pg.locator("#dhCancel").click()
    pg.wait_for_timeout(300)
    assert not dlg.is_visible(), "取消应关闭弹窗"
    assert holder["calls"]["pack"] == 0, "取消后不得继续打包"

    pg.locator("#btnPack").click()
    dlg.wait_for(state="visible", timeout=10000)
    pg.locator("#dhSkip").click()
    pg.wait_for_timeout(500)
    assert not dlg.is_visible()
    assert holder["calls"]["pack"] == 1, "「跳过并继续」应放行打包"
    assert not errors, "页面存在 JS 错误: %s" % errors[:5]


def test_ui_docker_guide_copy_mute_recheck(page):
    """复制命令 / 静音可撤销 / Docker 就绪后重新检测自动放行 / 深色视图"""
    pg, errors, ctx = page
    holder = {"preview": DOCKER_PREVIEW_NEED, "env": DOCKER_ENV_MISSING,
              "calls": {"env": 0, "pack": 0}}
    _docker_routes(pg, holder)
    ctx.grant_permissions(["clipboard-read", "clipboard-write"])
    pg.emulate_media(color_scheme="dark")

    pg.evaluate("""(p) => {
      window.__dhDone = null;
      ensureDockerReady(p).then(v => { window.__dhDone = v; });
    }""", DOCKER_PREVIEW_NEED)
    dlg = pg.locator("#dockerHelp")
    dlg.wait_for(state="visible", timeout=10000)

    # 复制按钮真的把命令写进剪贴板, 而不是执行它
    pg.locator('[data-dh-copy="Windows"]').click()
    pg.wait_for_timeout(300)
    clip = pg.evaluate("navigator.clipboard.readText()")
    assert "winget" in clip and "Docker.DockerDesktop" in clip, "复制内容应为安装命令: %r" % clip
    _shot(pg, "13-docker-dark.png")

    # 「本次不再提示」勾选后要能撤销(曾出现取消勾选仍静音的 bug)
    pg.locator("#dhMute").check()
    assert pg.evaluate("sessionStorage.getItem('packer-docker-help-muted')") == "1"
    pg.locator("#dhMute").uncheck()
    assert pg.evaluate("sessionStorage.getItem('packer-docker-help-muted')") is None, \
        "取消勾选应撤销静音"
    pg.locator("#dhMute").check()
    pg.locator("#dhSkip").click()
    pg.wait_for_timeout(300)
    assert pg.evaluate("window.__dhDone") is True, "跳过应放行"
    n = holder["calls"]["env"]
    assert pg.evaluate("async (p) => await ensureDockerReady(p)", DOCKER_PREVIEW_NEED) is True, \
        "静音后应完全无感"
    assert holder["calls"]["env"] == n, "静音后不应再请求 /api/env"

    # 重新检测: 环境变为就绪时自动关闭并放行
    pg.evaluate("sessionStorage.removeItem('packer-docker-help-muted')")
    holder["env"] = DOCKER_ENV_READY
    pg.evaluate("""(p) => {
      window.__dhDone2 = null;
      ensureDockerReady(p).then(v => { window.__dhDone2 = v; });
    }""", DOCKER_PREVIEW_NEED)
    # 首次探测已是 ready -> 不该弹窗, 直接放行
    pg.wait_for_timeout(400)
    assert not dlg.is_visible(), "Docker 已就绪不该弹窗"
    assert pg.evaluate("window.__dhDone2") is True

    # 手动打开弹窗核对「守护进程已就绪」这条正向检测结果
    pg.evaluate("""(env) => { showDockerHelp(env); }""", DOCKER_ENV_READY)
    dlg.wait_for(state="visible", timeout=5000)
    assert "守护进程已就绪" in pg.locator("#dhDetect").inner_text(), \
        "就绪时应显示正向检测结果, 不能固定显示守护进程未运行"
    assert pg.locator("#dhDetect .dh-ok").count() == 1
    pg.locator("#dhClose").click()
    assert not errors, "页面存在 JS 错误: %s" % errors[:5]


def test_ui_docker_guide_does_not_disturb(page):
    """不需要本机 Docker / Docker 已就绪时完全无感: 不弹窗、不探测、直接打包"""
    pg, errors, ctx = page
    holder = {"preview": DOCKER_PREVIEW_CLEAN, "env": DOCKER_ENV_MISSING,
              "calls": {"env": 0, "pack": 0}}
    _docker_routes(pg, holder)
    _step(pg, 5)
    pg.locator("#btnPack").click()
    pg.wait_for_timeout(900)
    assert not pg.locator("#dockerHelp").is_visible(), "物料齐全不该弹 Docker 引导"
    assert holder["calls"]["env"] == 0, "不需要 Docker 时连探测都不该发, 避免打扰"
    assert holder["calls"]["pack"] == 1, "应直接开始打包"
    assert pg.locator("#dockerHint").is_hidden(), "预览提示条不该出现"

    # 需要 Docker 但守护进程可用 -> 探测一次, 不弹窗
    _reset_pack_modal(pg)
    holder["preview"] = DOCKER_PREVIEW_NEED
    holder["env"] = DOCKER_ENV_READY
    pg.locator("#btnPack").click()
    pg.wait_for_timeout(900)
    assert not pg.locator("#dockerHelp").is_visible()
    assert holder["calls"]["env"] == 1
    assert holder["calls"]["pack"] == 2
    assert not errors, "页面存在 JS 错误: %s" % errors[:5]


# ---------------------------------------------------------------- 交互走查回归
CJK = re.compile(r"[\u4e00-\u9fff]")


def test_ui_english_no_chinese_residue(page):
    """英文模式下动态渲染的物料抽屉 / Java 卡片不得残留中文或半吊子翻译"""
    pg, errors, ctx = page
    pg.locator("#btnLang").click()
    pg.wait_for_timeout(1000)
    # textContent 覆盖折叠区与隐藏抽屉; 必须排除 <script>, 否则会读进源码里的双语词条
    txt = pg.evaluate("""() => {
      const c = document.body.cloneNode(true);
      c.querySelectorAll('script,style,noscript,template').forEach(n => n.remove());
      return c.textContent;
    }""")
    assert "按台分发" not in txt, "Java 卡片 JDK 说明未翻译"
    assert "runtime包" not in txt, "物料抽屉出现半吊子翻译(runtime包)"
    assert "IP未填" not in txt
    pg.locator("#btnWh").click()
    pg.wait_for_timeout(500)
    rows = pg.locator("#whBody tr")
    assert rows.count() > 20, "物料抽屉应列出物料"
    bad = [t for t in rows.all_inner_texts() if CJK.search(t)]
    assert not bad, "英文模式物料抽屉残留中文: %s" % bad[:3]
    assert "Java runtime bundle" in pg.locator("#whBody").inner_text()
    assert not errors, "页面存在 JS 错误: %s" % errors[:5]


def test_ui_step5_empty_state_matches_context(page):
    """空态文案随状态变化; 预览失败给明确引导而不是一屏空白"""
    pg, errors, ctx = page
    # 1) 未选组件
    _step(pg, 2)
    clr = pg.locator("#catChips .chip-f.clear")
    if not clr.is_disabled():
        clr.click()
        pg.wait_for_timeout(300)
    _step(pg, 5)
    assert "请先到" in pg.locator("#step5EmptyText").inner_text(), \
        "未选组件时应引导去步骤2, 而不是让用户点不可用的预览按钮"
    assert pg.locator("#btnPreview").is_disabled()

    # 2) 已选组件但尚未预览
    _step(pg, 2)
    pg.locator("#svcCats .svc").first.click()
    pg.wait_for_timeout(300)
    _step(pg, 5)
    assert "已选 1 项" in pg.locator("#step5EmptyText").inner_text()

    # 3) 端口非法 -> 预览失败
    _step(pg, 3)
    ports = pg.locator("#portBox input[data-port]")
    assert ports.count() >= 1
    ports.first.fill("0")
    pg.wait_for_timeout(300)
    _step(pg, 5)
    pg.locator("#btnPreview").click()
    pg.wait_for_timeout(2200)
    msgtext = pg.locator("#msg").inner_text()
    assert "预览未通过" in msgtext, "预览失败应给出明确标题: %r" % msgtext
    assert "超出允许端口范围 1-65535" in msgtext, "应透出后端校验原因"
    assert "端口 HTTP 端口" not in msgtext, "端口号文案不得重复拼接"
    assert pg.locator("#step5Empty").is_visible(), "失败时不能只留一屏空白"
    assert "上次预览未通过" in pg.locator("#step5EmptyText").inner_text(), \
        "失败态应引导修正后重试, 而不是提示勾选组件"
    assert pg.locator("#previewCard").is_hidden()
    assert pg.locator("#step5Fix").is_visible(), "失败态应给「去修正配置」入口"
    _shot(pg, "14-preview-failed.png")
    pg.locator("#step5Fix").click()
    pg.wait_for_timeout(500)
    assert pg.locator("#rdPanel").is_visible(), "点击应展开可读的问题明细"
    assert pg.locator('button.wtab[data-v="3"].on').count() == 1, "应跳到出问题的步骤"

    # 4) 修正后重新预览 -> 恢复
    _step(pg, 3)
    pg.locator("#portBox input[data-port]").first.fill("80")
    pg.wait_for_timeout(300)
    _step(pg, 5)
    pg.locator("#btnPreview").click()
    pg.wait_for_function("document.querySelector('#previewCard').style.display !== 'none'",
                         timeout=30000)
    assert pg.locator("#step5Empty").is_hidden(), "预览成功后应收起空态"
    assert "预览未通过" not in pg.locator("#msg").inner_text(), "成功后应清掉失败提示"
    _shot(pg, "15-preview-recovered.png")
    # 后端对非法端口返回 400 会被浏览器记成资源错误, 属预期; 其余 JS 错误不接受
    real = [e for e in errors if "400 (Bad Request)" not in e]
    assert not real, "页面存在 JS 错误: %s" % real[:5]


def test_ui_blank_extra_port_does_not_block_preview(page):
    """点「+」后还没填的空白自定义端口行, 不该让预览直接 400"""
    pg, errors, ctx = page
    _step(pg, 3)
    add = pg.locator("#portBox .addport")
    assert add.count() >= 1
    add.first.click()
    pg.wait_for_timeout(350)
    assert pg.locator("#portBox .map-row.extra").count() >= 1, "应新增一行待填的自定义映射"

    # 导出配置不应带出空白行
    with pg.expect_download(timeout=10000) as dl:
        pg.locator("#btnExport").click()
    cfg = json.loads(Path(dl.value.path()).read_text(encoding="utf-8"))
    blank = [(k, r) for k, rows in (cfg.get("extra_ports") or {}).items() for r in rows
             if not str(r.get("host", "")).strip() and not str(r.get("container", "")).strip()]
    assert not blank, "导出的配置含空白占位行: %s" % blank[:2]

    _step(pg, 5)
    pg.locator("#btnPreview").click()
    pg.wait_for_function("document.querySelector('#previewCard').style.display !== 'none'",
                         timeout=30000)
    assert "预览未通过" not in pg.locator("#msg").inner_text(), \
        "空白占位行不应阻断预览: %s" % pg.locator("#msg").inner_text()[:200]
    assert not errors, "页面存在 JS 错误: %s" % errors[:5]


def test_ui_password_strength_hint_matches_level(page):
    """回归: 强度提示文案曾整体错一位——良好显示「符合推荐强度」,
    强越界回退成弱级建议「≥8 位...」。条/标签/提示在每个等级都必须同源一致"""
    pg, errors, ctx = page
    _step(pg, 4)   # 账号与数据(密码区在默认全选中含 nacos, 直接切到该步可见)
    pg.wait_for_selector('input[data-sec="NACOS_AUTH_PASSWORD"]', timeout=10000, state="attached")
    cases = [
        # (密码, 条上标签, 提示文案, 是否标红)
        ("UnH6_K_T+anFsF", "强", "符合推荐强度", False),
        ("t3fgYKjjCkQ7VcY4", "良好", "接近推荐强度", False),
        ("abc123", "弱", "≥8 位, 建议 12 位以上并混合大小写/数字/符号", True),
    ]
    for val, label, rule, bad in cases:
        pg.locator('input[data-sec="NACOS_AUTH_PASSWORD"]').fill(val)
        pg.wait_for_timeout(120)
        st = pg.evaluate('''(() => {
          const bar = document.querySelector('.strength[data-str="NACOS_AUTH_PASSWORD"]');
          const rule = document.querySelector('.str-rule[data-str-rule="NACOS_AUTH_PASSWORD"]');
          return { label: bar.querySelector('em').textContent,
                   rule: rule.textContent, bad: rule.classList.contains('bad') };
        })()''')
        assert st["label"] == label, "密码 %r 标签应为 %s, 实际 %s" % (val, label, st["label"])
        assert st["rule"] == rule, "密码 %r 提示应为 %r, 实际 %r" % (val, rule, st["rule"])
        assert st["bad"] is bad, "密码 %r 标红应为 %s" % (val, bad)
    assert not errors, "页面存在 JS 错误: %s" % errors[:5]


def test_ui_history_and_template_drawers(page):
    """打包历史入库 + 配置模板抽屉: 记录渲染(状态徽标/耗时/失败行项目名兜底)、
    状态筛选传参、两段式删除确认、模板保存/载入/删除 (stub api, 不碰真实库)"""
    pg, errors, ctx = page
    pg.evaluate("""() => {
      window.__calls = [];
      window.api = (path, body) => {
        window.__calls.push([path, body === undefined ? null : body]);
        if (path.startsWith('/api/history') && !path.includes('delete'))
          return Promise.resolve({total: 2, records: [
            {id: 1, name: 'demo-x86-offline', project: 'demo', arch: 'amd64',
             services: '["nginx","redis"]', cluster: 0, config_sha: '', size_mb: 363,
             sha256: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', images: 3, warn_count: 0,
             status: 'success', error: '', duration_s: 34.3,
             created_at: '2026-11-29 10:00:00', finished_at: '',
             file_exists: true, source: 'db'},
            {id: 2, name: '', project: 'broken', arch: 'arm64', services: '[]',
             cluster: 0, config_sha: '', size_mb: 0, sha256: '', images: 0,
             warn_count: 0, status: 'failed', error: '集群物料不全', duration_s: 3.2,
             created_at: '2026-11-29 09:00:00', finished_at: '',
             file_exists: false, source: 'db'}]});
        if (path === '/api/templates')
          return Promise.resolve({templates: [
            {id: 5, name: '门户生产', config_sha: 'x', remark: '主从+哨兵',
             created_at: '2026-11-29 08:00:00', updated_at: '2026-11-29 08:30:00'}]});
        if (path === '/api/templates/get')
          return Promise.resolve({id: 5, name: '门户生产', remark: '',
                                  config: {project: 'portal-prod', arch: 'amd64'}});
        return Promise.resolve({ok: true});
      };
    }""")
    # ---- 历史产物抽屉: 两行记录, 成功/失败徽标, 耗时 mm:ss, 失败行以项目名兜底 ----
    pg.locator("#btnOut").click()
    pg.wait_for_timeout(400)
    assert pg.locator("#outBody tr").count() == 2
    body = pg.locator("#outBody").inner_text()
    assert "demo-x86-offline" in body
    assert "broken · arm64" in body, "无包名的失败记录应以「项目名 · 架构」兜底: %s" % body
    assert "00:34" in body, "耗时 34.3s 应显示为 00:34: %s" % body
    assert pg.locator("#outBody .hst.ok").count() == 1
    assert pg.locator("#outBody .hst.bad").count() == 1
    # 状态筛选: 请求带 status=failed
    pg.locator('#histStatus button[data-s="failed"]').click()
    pg.wait_for_timeout(300)
    calls = pg.evaluate("() => window.__calls")
    assert any(c[0] == "/api/history?status=failed" for c in calls), "筛选应带 status=failed: %s" % \
        [c[0] for c in calls]
    # 两段式删除: 首次点变「确认删除?」, 再点才 POST
    pg.locator("#outBody .hdel").first.click()
    pg.wait_for_timeout(250)
    assert "确认删除" in pg.locator("#outBody .hdel").first.inner_text()
    assert not any(c[0] == "/api/history/delete" for c in pg.evaluate("() => window.__calls")), \
        "首次点击不应直接删除"
    pg.locator("#outBody .hdel").first.click()
    pg.wait_for_timeout(300)
    calls = pg.evaluate("() => window.__calls")
    dels = [c for c in calls if c[0] == "/api/history/delete"]
    assert dels and dels[-1][1] == {"id": 1}, \
        "确认后应以 {id} POST /api/history/delete: %s" % calls
    pg.keyboard.press("Escape")
    pg.wait_for_timeout(300)
    # ---- 配置模板抽屉: 列表渲染 / 空名拦截 / 保存带整套配置 / 载入回填 / 删除 ----
    pg.locator("#btnTpl").click()
    pg.wait_for_timeout(400)
    assert pg.locator("#tplBody tr").count() == 1
    assert "门户生产" in pg.locator("#tplBody").inner_text()
    n0 = len(pg.evaluate("() => window.__calls"))
    pg.locator("#btnTplSave").click()   # 名称为空: 只 toast, 不发请求
    pg.wait_for_timeout(250)
    assert len(pg.evaluate("() => window.__calls")) == n0, "空名称不应调用保存接口"
    pg.locator("#tplName").fill("tpl-browser")
    pg.locator("#btnTplSave").click()
    pg.wait_for_timeout(300)
    calls = pg.evaluate("() => window.__calls")
    saves = [c for c in calls if c[0] == "/api/templates" and c[1]]   # POST(带 body); GET 列表刷新 body 为 null
    assert saves and saves[-1][1]["name"] == "tpl-browser" \
        and isinstance(saves[-1][1]["config"], dict) \
        and "services" in saves[-1][1]["config"], "保存应携带整套配置: %s" % saves
    # 载入: 取回模板全文 -> applyConfig 回填 -> 抽屉关闭
    pg.locator("#tplBody .tload").first.click()
    pg.wait_for_timeout(400)
    assert pg.locator("#project").input_value() == "portal-prod", "载入后配置应回填(项目名)"
    assert pg.locator("#dw-tpl").evaluate("el => el.classList.contains('hidden')")
    # 重新打开验证删除两段式(与历史删除同口径)
    pg.locator("#btnTpl").click()
    pg.wait_for_timeout(300)
    pg.locator("#tplBody .tdel").first.click()
    pg.wait_for_timeout(250)
    assert "确认删除" in pg.locator("#tplBody .tdel").first.inner_text()
    pg.locator("#tplBody .tdel").first.click()
    pg.wait_for_timeout(300)
    calls = pg.evaluate("() => window.__calls")
    dels = [c for c in calls if c[0] == "/api/templates/delete"]
    assert dels and dels[-1][1] == {"id": 5}, \
        "确认后应以 {id} POST /api/templates/delete: %s" % calls
    assert not errors, "页面存在 JS 错误: %s" % errors[:5]


def test_ui_pack_detail_drawer(page):
    """打包详情抽屉: 详情按钮拉 /api/history/get, 渲染脱敏配置快照 + 物料清单;
    旧记录无快照时按「未存/无物料」空态展示, 全程无 JS 错误 (stub api, 不碰真实库)"""
    pg, errors, ctx = page
    pg.evaluate("""() => {
      window.__calls = [];
      window.api = (path, body) => {
        window.__calls.push([path, body === undefined ? null : body]);
        if (path.startsWith('/api/history/get'))
          return Promise.resolve({id: 1, name: 'demo-x86-offline', project: 'demo',
            arch: 'amd64', status: 'success', created_at: '2026-11-29 10:00:00',
            config: {project: 'demo', arch: 'amd64',
                     secrets: {MYSQL_ROOT_PASSWORD: '******'},
                     servers: [{ip: '10.0.0.1', password: '******'}]},
            materials: [
              {service: 'nginx', ref: 'nginx:1.31.5',
               file: 'warehouse/images/nginx/1.31.5/amd64.tar', size_mb: 165.7},
              {service: 'cluster', ref: 'cluster/kk',
               file: 'warehouse/cluster/kk-amd64', size_mb: 120.5}]});
        if (path.startsWith('/api/history'))
          return Promise.resolve({total: 1, records: [
            {id: 1, name: 'demo-x86-offline', project: 'demo', arch: 'amd64',
             services: '["nginx"]', cluster: 0, size_mb: 363, sha256: 'aa', images: 3,
             warn_count: 0, status: 'success', error: '', duration_s: 34.3,
             created_at: '2026-11-29 10:00:00', finished_at: '', file_exists: true,
             source: 'db'}]});
        return Promise.resolve({ok: true});
      };
    }""")
    pg.locator("#btnOut").click()
    pg.wait_for_timeout(400)
    pg.locator("#outBody .hdet").first.click()
    pg.wait_for_timeout(400)
    assert not pg.locator("#dw-detail").evaluate("el => el.classList.contains('hidden')"), "详情抽屉应打开"
    assert "demo-x86-offline" in pg.locator("#detMeta").inner_text()
    cfg_text = pg.locator("#detCfg").inner_text()
    assert "******" in cfg_text and '"project"' in cfg_text, "配置快照应渲染(脱敏): %s" % cfg_text
    assert pg.locator("#detBody tr").count() == 2
    mat_text = pg.locator("#detBody").inner_text()
    assert "nginx:1.31.5" in mat_text and "cluster/kk" in mat_text and "165.7 MB" in mat_text
    # 下钻层叠: 详情压在历史抽屉之上, 列表保持打开; Esc 只关详情回到列表而非主页面
    assert not pg.locator("#dw-out").evaluate("el => el.classList.contains('hidden')"), \
        "详情打开时历史抽屉应保持在下层"
    pg.keyboard.press("Escape")
    pg.wait_for_timeout(400)
    assert pg.locator("#dw-detail").evaluate("el => el.classList.contains('hidden')"), "Esc 应只关详情层"
    assert not pg.locator("#dw-out").evaluate("el => el.classList.contains('hidden')"), \
        "关闭详情后应返回历史列表而非主页面"
    # 「返回列表」按钮同口径
    pg.locator("#outBody .hdet").first.click()
    pg.wait_for_timeout(400)
    pg.locator("#dw-detail [data-dwclose].mini").click()
    pg.wait_for_timeout(400)
    assert pg.locator("#dw-detail").evaluate("el => el.classList.contains('hidden')"), "返回列表应关闭详情层"
    assert not pg.locator("#dw-out").evaluate("el => el.classList.contains('hidden')"), "返回列表后应见历史抽屉"
    # 旧记录(无快照/无物料): 空态展示
    pg.evaluate("""() => {
      window.api = (path) => {
        if (path.startsWith('/api/history/get'))
          return Promise.resolve({id: 2, name: 'old-x86', project: '', arch: 'amd64',
                                  status: 'success', created_at: '', config: null,
                                  materials: []});
        return Promise.resolve({total: 1, records: [
          {id: 2, name: 'old-x86', project: '', arch: 'amd64', services: '[]', cluster: 0,
           size_mb: 5, sha256: '', images: 0, warn_count: 0, status: 'success', error: '',
           duration_s: 0, created_at: '', finished_at: '', file_exists: false,
           source: 'db'}]});
      };
    }""")
    pg.keyboard.press("Escape")
    pg.wait_for_timeout(300)
    pg.locator("#btnOut").click()
    pg.wait_for_timeout(400)
    pg.locator("#outBody .hdet").first.click()
    pg.wait_for_timeout(300)
    assert "未存" in pg.locator("#detCfg").inner_text(), "无快照应显示未存提示"
    assert "无物料快照" in pg.locator("#detBody").inner_text()
    assert not errors, "页面存在 JS 错误: %s" % errors[:5]
