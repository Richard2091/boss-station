"""命令行：不启动后端也能读微信、实时监听、试跑 hook。在 backend/ 目录下运行：

    python -m app.wechat_realtime detect                          # 找本机微信数据目录
    python -m app.wechat_realtime chats    [--keyword 商会]        # 最近会话
    python -m app.wechat_realtime messages --chat 周文华 [--limit 30]
    python -m app.wechat_realtime search   --q 合同 [--days 7] [--chat 矿区]
    python -m app.wechat_realtime watch    [--hooks wechat_hooks.json]   # 实时：每条新消息一行 JSON
    python -m app.wechat_realtime hooks-test --text "下周付款" [--chat-name 华信] [--group]

数据目录和密钥默认读 backend/.env 的 WECHAT_DB_STORAGE / WECHAT_DB_KEY（也可用 --db / --key 覆盖）。
密钥不建议写在命令行里（会进命令历史），放 .env 或环境变量更安全。

全部只读；watch 模式下 hook 的 notify / log / command 可用，proactive / draft 需要后端。
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
import tempfile
import time
from pathlib import Path

from ..config import settings
from .db_detector import detect_wechat_db_storage
from .hooks import HookEngine
from .live_reader import WeChatLiveReader


def _out(obj) -> None:
    print(json.dumps(obj, ensure_ascii=False, indent=2))


def _open_reader(args) -> tuple[WeChatLiveReader, Path]:
    db = args.db or settings.wechat_db_storage or os.environ.get("WECHAT_DB_STORAGE", "")
    key = args.key or settings.wechat_db_key or os.environ.get("WECHAT_DB_KEY", "")
    if not db:
        sys.exit("缺少数据目录：用 --db 指定，或在 backend/.env 设置 WECHAT_DB_STORAGE（先跑 detect 找路径）")
    mirror = Path(tempfile.mkdtemp(prefix="boss_wx_cli_"))
    try:
        reader = WeChatLiveReader(db, key or None, mirror)
        reader.start()
    except Exception:
        shutil.rmtree(mirror, ignore_errors=True)
        raise
    return reader, mirror


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8")
        except Exception:
            pass

    p = argparse.ArgumentParser(prog="python -m app.wechat_realtime", description="微信 4.x 只读读取 / 实时监听 / hook")
    p.add_argument("--db", help="db_storage 目录（或已解密目录）")
    p.add_argument("--key", help="64 位十六进制数据库密钥；已解密目录不需要")
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("detect", help="自动查找本机微信 db_storage 目录")
    c = sub.add_parser("chats", help="最近会话")
    c.add_argument("--keyword")
    c.add_argument("--limit", type=int, default=30)
    m = sub.add_parser("messages", help="某个会话的历史消息")
    m.add_argument("--chat", required=True, help="会话名（备注/昵称/群名，可部分匹配）或 wxid / xxx@chatroom")
    m.add_argument("--limit", type=int, default=30)
    s = sub.add_parser("search", help="按关键词搜最近消息")
    s.add_argument("--q", required=True)
    s.add_argument("--chat")
    s.add_argument("--days", type=int, default=7)
    s.add_argument("--limit", type=int, default=50)
    w = sub.add_parser("watch", help="实时监听：每条新消息输出一行 JSON，并执行 hook")
    w.add_argument("--hooks", default=settings.wechat_hooks_file)
    w.add_argument("--interval", type=float, default=settings.wechat_interval)
    t = sub.add_parser("hooks-test", help="用一条假消息试跑 hook 规则（只看命中，不执行动作）")
    t.add_argument("--hooks", default=settings.wechat_hooks_file)
    t.add_argument("--text", required=True)
    t.add_argument("--chat-name", default="测试会话")
    t.add_argument("--sender", default="测试联系人")
    t.add_argument("--group", action="store_true")
    t.add_argument("--self", dest="is_self", action="store_true", help="当作老板自己发出的消息")
    t.add_argument("--at-me", action="store_true")
    args = p.parse_args(argv)

    if args.cmd == "detect":
        _out(detect_wechat_db_storage())
        return 0

    if args.cmd == "hooks-test":
        engine = HookEngine(args.hooks)
        msg = {"id": "test", "chat_id": "test", "chat_name": args.chat_name, "is_group": args.group,
               "sender_id": "tester", "sender_name": args.sender, "is_self": args.is_self, "type": "text",
               "text": args.text, "mentions_me": args.at_me, "time": int(time.time())}
        hits = engine.matching(msg)
        _out({"config": str(Path(args.hooks).resolve()), "hooks_loaded": len(engine.hooks),
              "matched": [{"id": h["id"], "name": h["name"], "actions": [a["type"] for a in h["actions"]]} for h in hits],
              "errors": engine.errors})
        return 0

    reader, mirror = _open_reader(args)
    try:
        if args.cmd == "chats":
            _out(reader.list_chats(limit=args.limit, keyword=args.keyword))
        elif args.cmd == "messages":
            _out(reader.get_messages(args.chat, limit=args.limit))
        elif args.cmd == "search":
            _out(reader.search(args.q, chat=args.chat, days=args.days, limit=args.limit))
        elif args.cmd == "watch":
            engine = HookEngine(args.hooks, log_path=settings.wechat_events_log)
            print(f"# 正在监听 {reader.account}（{len(reader.mirrors)} 个消息库，{len(engine.hooks)} 条 hook），Ctrl+C 退出",
                  file=sys.stderr, flush=True)
            seq = 0
            while True:
                engine.reload_if_changed()
                for msg in reader.poll():
                    seq += 1
                    fired = engine.dispatch(msg)
                    print(json.dumps({"seq": seq, "kind": "message.sent" if msg["is_self"] else "message.received",
                                      **msg, "hooks": fired}, ensure_ascii=False), flush=True)
                if reader.last_error:
                    print(f"# {reader.last_error}", file=sys.stderr, flush=True)
                    reader.last_error = ""
                time.sleep(max(0.1, args.interval))
    except KeyboardInterrupt:
        pass
    finally:
        shutil.rmtree(mirror, ignore_errors=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
