#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
packer.html 构建脚本: 由 webui/ 源文件(template.html + style.css + app.js)拼装单文件 UI。

为什么单文件: packer.html 需要离线双击/本地 HTTP 直接打开, 单文件是交付形态;
为什么拆源文件: UI 已 2500+ 行, 样式/脚本/结构分文件便于维护与 diff。
源文件里两行占位标记(/*__INLINE:style.css__*/ 与 //__INLINE:app.js__)
在构建时被替换为对应源文件内容。

用法:
  python build_webui.py            # 构建, 覆盖 packer.html 与 docs/packer.html
  python build_webui.py --check    # 只校验 webui/ 源与 packer.html 是否同步(不写文件)

改 UI 的流程: 改 webui/ 下源文件 -> python build_webui.py -> 提交(测试会拦截忘记构建)。
"""
import json
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parent
WEBUI = BASE / "webui"
MARKERS = {
    "/*__INLINE:style.css__*/": WEBUI / "style.css",
    "//__INLINE:app.js__": WEBUI / "app.js",
}
TARGETS = [BASE / "packer.html", BASE / "docs" / "packer.html"]
VERSIONS_JS_TARGETS = [BASE / "versions.js", BASE / "docs" / "versions.js"]
# logos.js 是 packer.html 的外链脚本(file:// 双击直开时无法走 /logos.js 路由),
# 源在 packer_logos.js, 构建时同步到两个发布位置, 缺失会导致静态模式下全部卡片退化为字母头像
LOGOS_JS_SRC = BASE / "packer_logos.js"
LOGOS_JS_TARGETS = [BASE / "logos.js", BASE / "docs" / "logos.js"]


def build_html():
    """拼装 packer.html 字节串; 标记行必须独占一行且与源文件一一对应"""
    tpl = (WEBUI / "template.html").read_bytes()
    out, hit = [], set()
    for line in tpl.splitlines(keepends=True):
        key = line.rstrip(b"\r\n").decode("utf-8")
        if key in MARKERS:
            out.append(MARKERS[key].read_bytes())
            hit.add(key)
        else:
            out.append(line)
    missed = set(MARKERS) - hit
    if missed:
        raise SystemExit("template.html 缺少占位标记: %s" % ", ".join(sorted(missed)))
    return b"".join(out)


def build_versions_js():
    """生成 versions.js: file:// 双击直开时 fetch 被浏览器拦截, 由 <script> 加载静态目录。
    数据源取 docs/versions.json(--dump-catalog 的插件合并产物, 测试校验其与插件同步)。"""
    src = BASE / "docs" / "versions.json"
    if not src.is_file():
        raise SystemExit("缺少 docs/versions.json, 无法生成 versions.js; "
                         "请先运行: python packer.py --dump-catalog docs/versions.json")
    data = json.loads(src.read_text(encoding="utf-8"))
    body = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    return ("/* 由 build_webui.py 自动生成 — 静态演示目录(file:// 双击兜底); "
            "改目录请跑 --dump-catalog 后重新构建 */\nwindow.PACKER_VERSIONS=" + body + ";\n").encode("utf-8")


def build_logos_js():
    """读取 logo 源文件。packer_logos.js 是 logo 的唯一源, 曾经的教训: 源被误删后这里
    静默回退成空占位 const LOGOS={} 覆盖了发布文件, 下一次"从发布文件恢复源"就把空内容
    固化回了源 —— 全部品牌 logo 丢失且无人察觉。现在缺失/过小直接拒绝构建, 并给出恢复途径。"""
    if not LOGOS_JS_SRC.is_file() or len(LOGOS_JS_SRC.read_bytes()) < 1024:
        raise SystemExit(
            "packer_logos.js 缺失或为空占位(<1KB), 它是各中间件品牌 logo 的唯一源文件, "
            "拒绝用空内容覆盖 logos.js / docs/logos.js。"
            "误删可从在线演示站拉回: "
            "https://raw.githubusercontent.com/litianyanaa-pixel/middleware-offline-deploy/main/docs/logos.js")
    return LOGOS_JS_SRC.read_bytes()


def main():
    check_only = "--check" in sys.argv[1:]
    html = build_html()
    vjs = build_versions_js()
    logos = build_logos_js()
    stale = [str(t.relative_to(BASE)) for t in TARGETS if t.read_bytes() != html]
    stale += [str(t.relative_to(BASE)) for t in VERSIONS_JS_TARGETS
              if not t.exists() or t.read_bytes() != vjs]
    stale += [str(t.relative_to(BASE)) for t in LOGOS_JS_TARGETS
              if not t.exists() or t.read_bytes() != logos]
    if check_only:
        if stale:
            print("不同步: %s (请运行 python build_webui.py)" % ", ".join(stale))
            return 1
        print("packer.html / versions.js / logos.js 与源文件同步")
        return 0
    for t in TARGETS:
        t.write_bytes(html)
        print("已写入 %s" % t.relative_to(BASE))
    for t in VERSIONS_JS_TARGETS:
        t.write_bytes(vjs)
        print("已写入 %s" % t.relative_to(BASE))
    for t in LOGOS_JS_TARGETS:
        t.write_bytes(logos)
        print("已写入 %s" % t.relative_to(BASE))
    return 0


if __name__ == "__main__":
    sys.exit(main())
