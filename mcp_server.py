#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
中间件离线包 MCP 服务端 (stdio)

用法:
  python mcp_server.py                    # MCP stdio 服务, 供 Agent 客户端(数字员工)以子进程拉起
  python mcp_server.py --log-file mcp.log # 附加日志文件(日志走 stderr, 不污染协议通道)

协议: Model Context Protocol, JSON-RPC 2.0 over stdio(每行一条 UTF-8 JSON 消息),
纯 Python 3.9+ 标准库。客户端(mcpServers)配置示例:
  {"mcpServers": {"middleware-packer": {"command": "python",
                                        "args": ["<仓库路径>/mcp_server.py"]}}}

工具链路: list_services -> get_example_config -> preview_pack -> start_pack
          -> get_pack_status 轮询 -> list_bundles; 实现见 packerlib/mcp.py
"""
import sys

try:
    from packerlib.mcp import main
except ImportError as _exc:
    # 导入阶段就失败时给一句能看懂的话，别甩一串裸 traceback。
    import os
    _en = (os.environ.get("DEPLOY_LANG") or os.environ.get("LANG") or "").lower().startswith("en")
    _name = _exc.name or str(_exc)

    def _say(zh, en):
        sys.stderr.write((en if _en else zh) + "\n")

    _say("MCP 服务没起来：缺 %s。本项目只要 Python 3.9+ 标准库，完整副本还报这个错就提个 issue。" % _name,
         "MCP server failed to start: missing %s. Only Python 3.9+ stdlib is needed; "
         "please open an issue if your checkout is complete." % _name)
    _say("如果用 start-mcp.bat 也没起来，多半是 python 指向了 Microsoft Store 的别名占位符。",
         "If start-mcp.bat fails too, python is probably the Microsoft Store alias stub.")
    sys.exit(1)

if __name__ == "__main__":
    sys.exit(main())
