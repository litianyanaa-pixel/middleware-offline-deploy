# -*- coding: utf-8 -*-
"""直接驱动 packerlib.mcp：preview -> start -> 轮询状态。

用法：python run_pack.py <config.json> [out_dir]
"""
import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from packerlib.mcp import MCPServer  # noqa: E402


def main():
    cfg_path = Path(sys.argv[1]).resolve()
    out_dir = sys.argv[2] if len(sys.argv) > 2 else None
    cfg = json.loads(cfg_path.read_text(encoding='utf-8'))
    srv = MCPServer()
    args = {'config': cfg}
    if out_dir:
        args['out_dir'] = out_dir

    print('==== preview ====')
    pv = srv.tool_preview_pack({'config': cfg})
    print(json.dumps(pv, ensure_ascii=False, indent=1)[:3000])

    print('==== start ====')
    st = srv.tool_start_pack(args)
    print(json.dumps(st, ensure_ascii=False, indent=1))

    print('==== poll ====')
    while True:
        s = srv.tool_get_pack_status({})
        running = s.get('running')
        print('[%s] running=%s progress=%s %s' % (
            time.strftime('%H:%M:%S'), running, s.get('progress'),
            (s.get('stage') or s.get('message') or '')[:100]), flush=True)
        if not running:
            print(json.dumps(s, ensure_ascii=False, indent=1)[:4000])
            break
        time.sleep(20)


if __name__ == '__main__':
    main()
