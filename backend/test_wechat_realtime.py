"""微信读取单元测试（不需要真微信、不需要起后端）：

- 按需读取：会话列表 / 历史 / 搜索 / 名字解析
- 实时增量：WAL 追加、checkpoint、WAL 重置、积压、新会话、页级增量（只写变化的页）
- SQLCipher 4 加密库：页级解密 + 加密 WAL 增量 + 错误密钥
- Hook：匹配、冷却、出口格式、API 限制（不能加 command / 新出口）、热加载、日志
- 事件总线与后台监听线程（端到端延迟）

用法：python test_wechat_realtime.py
"""
from __future__ import annotations

import http.server
import json
import os
import shutil
import sys
import tempfile
import threading
import time
from pathlib import Path

for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8", errors="replace")

from app.wechat_realtime.cipher_decrypt import validate_realtime_database_key
from app.wechat_realtime.events import EventBus
from app.wechat_realtime.hooks import HookEngine
from app.wechat_realtime.live_reader import WeChatLiveReader, normalize_account_name, readable_text
from app.wechat_realtime.monitor import WeChatRealtimeMonitor
from wechat_fake import FakeWeChat, set_reserve_bytes

passed = failed = 0


def check(name, ok, extra=""):
    global passed, failed
    print(f"{'PASS' if ok else 'FAIL'}  {name}{' — ' + str(extra) if extra else ''}")
    if ok:
        passed += 1
    else:
        failed += 1


def msg_db_mirror(reader):
    return next(m for n, m in reader.mirrors.items() if n.startswith("message_0"))


# ---------------------------------------------------------------- 按需读取 + 实时（明文 WAL 库）
def test_plain(tmp: Path):
    fake = FakeWeChat(tmp / "plain").init()
    reader = WeChatLiveReader(fake.storage, None, tmp / "mirror_plain")
    reader.start()
    try:
        check("账号名从目录推出（去掉 4 位后缀）", reader.account == "wxid_boss001", reader.account)
        check("联系人备注优先", reader.display("wxid_zhouwenhua") == "周文华（商会秘书长）")

        chats = reader.list_chats()
        names = [c["chat_name"] for c in chats]
        check("会话列表：有历史会话且按时间倒序", len(chats) >= 4 and chats[0]["last_time"] >= chats[-1]["last_time"], names)
        check("会话列表：群名解析", "东区矿山管理群" in names)

        r = reader.get_messages("周文华")
        msgs = r.get("messages", [])
        check("历史消息：按名字找到私聊", r.get("chat_id") == "wxid_zhouwenhua" and len(msgs) == 2, r.get("candidates"))
        check("历史消息：老板自己发的标记 is_self", [m["is_self"] for m in msgs] == [False, True],
              [(m["sender_name"], m["is_self"]) for m in msgs])
        check("历史消息：自己的显示名", msgs and msgs[-1]["sender_name"] == "董事长")
        amb = reader.get_messages("商会")
        check("名字有歧义时返回候选，不乱猜", len(amb.get("candidates", [])) >= 2 and not amb["messages"])

        hits = reader.search("毛利")
        check("搜索：命中并带会话名", len(hits) == 1 and hits[0]["chat_name"] == "李总（集团财务）", hits[:1])
        check("搜索：限定会话", reader.search("毛利", chat="矿山") == [])

        t0 = time.perf_counter()
        none = reader.poll()
        check("无变化时 poll 只做 stat", none == [] and time.perf_counter() - t0 < 0.05, f"{(time.perf_counter()-t0)*1000:.1f}ms")

        fake.send("东区矿山管理群", "@董事长 三号坑道明天复产", sender="陈矿长")
        new = reader.poll()
        m = new[0] if new else {}
        check("实时：群消息到达", len(new) == 1, new)
        check("实时：群发送人解析 + 去掉 wxid 前缀", m.get("sender_name") == "陈矿长" and m.get("text") == "@董事长 三号坑道明天复产", m)
        check("实时：群消息字段", m.get("is_group") and not m.get("is_self") and m.get("chat_name") == "东区矿山管理群")
        check("实时：@老板 识别", m.get("mentions_me") is True)
        mirror = msg_db_mirror(reader)
        check("页级增量：一条消息只写少量页", 0 < mirror.last_pages_written <= 6,
              f"写 {mirror.last_pages_written} 页 / 共 {mirror.mirror_pages} 页")

        fake.send("周文华", "好的，我准时到", is_self=True)
        new = reader.poll()
        check("实时：老板自己发出的消息 is_self", len(new) == 1 and new[0]["is_self"] and new[0]["chat_id"] == "wxid_zhouwenhua")

        fake.checkpoint("TRUNCATE")
        check("checkpoint 后没有重复消息", reader.poll() == [])
        check("checkpoint 后历史仍完整", len(reader.get_messages("周文华")["messages"]) == 3)
        fake.send("李总", "授信材料已经递交")
        new = reader.poll()
        check("checkpoint 后新消息照常到达", len(new) == 1 and new[0]["text"] == "授信材料已经递交")

        # WAL 重置：RESTART 后写入复用 WAL 文件开头（新 salt，文件不变小）
        for i in range(3):
            fake.send("王经理", f"进度更新 {i}")
        reader.poll()
        fake.checkpoint("RESTART")
        fake.send("王经理", "重置后第一条")
        fake.send("王经理", "重置后第二条")
        new = reader.poll()
        check("WAL 重置：不丢不重", [x["text"] for x in new] == ["重置后第一条", "重置后第二条"], [x["text"] for x in new])

        # 积压：一次来 450 条，一轮全部读出且有序
        m0 = fake.conns["message/message_0.db"]
        for i in range(450):
            fake.send("老乡吃喝群", f"刷屏 {i}", sender="苏律师", export=False)
        new = reader.poll()
        check("积压 450 条一轮读完且有序", len(new) == 450 and new[0]["text"] == "刷屏 0" and new[-1]["text"] == "刷屏 449", len(new))

        fake.send("wxid_new_friend", "您好，我是新认识的朋友")
        new = reader.poll()
        check("新会话（新表）第一条就能收到", len(new) == 1 and new[0]["chat_id"] == "wxid_new_friend")

        fake.send("苏律师", "", local_type=3)
        fake.send("苏律师", '<msg><appmsg><title>同意，按这个版本签</title><type>57</type>'
                         '<refermsg><content>合同终稿</content></refermsg></appmsg></msg>', local_type=(57 << 32) | 49)
        new = reader.poll()
        check("图片消息转成占位文本", new and new[0]["text"] == "[图片]" and new[0]["type"] == "image", new[:1])
        check("引用回复解析成可读文本", len(new) == 2 and new[1]["text"].startswith("同意，按这个版本签"), new[1:])

        # 镜像与源库逐表一致
        src_counts = {r[0]: m0.execute(f'SELECT COUNT(*) FROM "{r[0]}"').fetchone()[0]
                      for r in m0.execute("SELECT name FROM sqlite_master WHERE name LIKE 'Msg_%'")}
        conn = mirror.connect()
        try:
            mir_counts = {t: conn.execute(f'SELECT COUNT(*) FROM "{t}"').fetchone()[0] for t in src_counts}
            integrity = conn.execute("PRAGMA quick_check").fetchone()[0]
        finally:
            conn.close()
        check("镜像与源库逐表行数一致", src_counts == mir_counts)
        check("镜像库结构完好", integrity in ("ok", b"ok"), integrity)
        check("镜像没有产生 -wal/-shm", not Path(str(mirror.dst) + "-wal").exists() and not Path(str(mirror.dst) + "-shm").exists())
        flood = next(c for c in reader.list_chats(limit=50) if c["chat_name"] == "老乡吃喝群")
        check("会话列表实时更新（未读数 / 摘要）", flood["unread"] == 450 and flood["summary"] == "刷屏 449", flood)
    finally:
        fake.close()


# ---------------------------------------------------------------- SQLCipher 4 加密库
def test_encrypted(tmp: Path):
    probe = tmp / "probe.db"
    import sqlite3
    sqlite3.connect(probe).execute("CREATE TABLE t(x)").connection.close()
    if not set_reserve_bytes(probe):
        print("SKIP  加密库测试：找不到 sqlite3 动态库，无法设置保留区")
        return
    key = os.urandom(32).hex()
    fake = FakeWeChat(tmp / "enc", key_hex=key).init()
    try:
        raw = (fake.storage / "message" / "message_0.db").read_bytes()
        check("加密库：文件头不是明文 SQLite", not raw.startswith(b"SQLite format 3"))
        v = validate_realtime_database_key(fake.storage, key)
        check("加密库：密钥校验通过", v.get("valid") is True, v)
        bad = validate_realtime_database_key(fake.storage, os.urandom(32).hex())
        check("加密库：错误密钥被拒", bad.get("valid") is False)

        reader = WeChatLiveReader(fake.storage, key, tmp / "mirror_enc")
        reader.start()
        r = reader.get_messages("李总")
        check("加密库：解密后能读历史", len(r.get("messages", [])) == 2, r)
        fake.send("东区矿山管理群", "排水泵二号机组报警", sender="陈矿长")
        new = reader.poll()
        check("加密库：加密 WAL 增量读到新消息", len(new) == 1 and new[0]["text"] == "排水泵二号机组报警", new)
        mirror = msg_db_mirror(reader)
        check("加密库：只解密变化的页", 0 < mirror.last_pages_written <= 6, mirror.last_pages_written)
        fake.checkpoint("TRUNCATE")
        check("加密库：checkpoint 后不重复", reader.poll() == [])
        check("加密库：checkpoint 只是把 WAL 页搬进主库，按指纹识别出来不重复解密",
              mirror.last_pages_written == 0, mirror.last_pages_written)
        fake.send("周文华", "加密 checkpoint 之后")
        new = reader.poll()
        check("加密库：checkpoint 后新消息到达", [x["text"] for x in new] == ["加密 checkpoint 之后"])

        try:
            WeChatLiveReader(fake.storage, os.urandom(32).hex(), tmp / "mirror_bad").start()
            check("加密库：错误密钥启动报错", False)
        except ValueError:
            check("加密库：错误密钥启动报错", True)
    finally:
        fake.close()


# ---------------------------------------------------------------- Hook
class _Sink(http.server.BaseHTTPRequestHandler):
    bodies: list = []

    def do_POST(self):
        n = int(self.headers.get("content-length") or 0)
        _Sink.bodies.append((self.path, json.loads(self.rfile.read(n) or b"{}")))
        out = b'{"errcode":0,"errmsg":"ok"}'
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)

    def log_message(self, *a):
        pass


def _msg(**kw):
    base = {"id": "wx:1", "chat_id": "5120002@chatroom", "chat_name": "东区矿山管理群", "is_group": True,
            "sender_id": "wxid_chen_mine", "sender_name": "陈矿长", "is_self": False, "type": "text",
            "text": "今天安监检查组下午到", "mentions_me": False, "time": int(time.time())}
    return {**base, **kw}


def test_hooks(tmp: Path):
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _Sink)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}"
    cfg = tmp / "hooks.json"
    cfg.write_text(json.dumps({
        "_说明": "保留字段",
        "endpoints": {"老板手机": {"type": "wecom_bot", "url": f"{base}/bot?key=SECRET"},
                      "本机": {"type": "webhook", "url": f"{base}/hook"}},
        "hooks": [
            {"id": "safety", "name": "矿区安全", "on": "message.received",
             "match": {"chats": ["矿山"], "keywords": ["安监", "事故"], "exclude_keywords": ["演练"]},
             "cooldown_seconds": 60,
             "actions": [{"type": "notify", "endpoint": "老板手机", "template": "⚠ {chat_name}｜{sender_name}：{text}"},
                         {"type": "notify", "endpoint": "本机"}, {"type": "log"}]},
            {"id": "sent", "name": "老板发出", "on": "message.sent", "match": {}, "actions": [{"type": "log"}]},
            {"id": "script", "name": "本机脚本", "enabled": False, "on": "message.any", "match": {},
             "actions": [{"type": "command", "run": ["python", "-c", "pass"]}]},
            {"id": "broken", "name": "坏规则", "actions": [{"type": "notify", "endpoint": "不存在"}]},
        ],
    }, ensure_ascii=False), encoding="utf-8")
    log = tmp / "hooks.jsonl"
    eng = HookEngine(cfg, log_path=log)
    try:
        check("Hook：无效规则被忽略并记错误", len(eng.hooks) == 3 and any("broken" in e for e in eng.errors))
        fired = eng.dispatch(_msg(), sync=True)
        check("Hook：关键词 + 会话命中", fired == ["safety"], fired)
        bot = [b for p, b in _Sink.bodies if p.startswith("/bot")]
        check("Hook：企微机器人消息格式", bot and bot[0]["msgtype"] == "text" and bot[0]["text"]["content"].startswith("⚠ 东区矿山管理群｜陈矿长"), bot)
        hook_body = [b for p, b in _Sink.bodies if p == "/hook"]
        check("Hook：webhook 带完整消息", hook_body and hook_body[0]["message"]["chat_id"] == "5120002@chatroom")
        check("Hook：log 动作写 JSONL", log.exists() and json.loads(log.read_text(encoding="utf-8").splitlines()[0])["hook"] == "safety")
        check("Hook：同一会话冷却期内不重复触发", eng.dispatch(_msg(id="wx:2"), sync=True) == [])
        check("Hook：不同会话不受冷却影响",
              eng.dispatch(_msg(id="wx:3", chat_id="x@chatroom", chat_name="西区矿山群"), sync=True) == ["safety"])
        check("Hook：排除词生效", eng.dispatch(_msg(chat_id="y@chatroom", text="安监演练通知"), sync=True) == [])
        check("Hook：收到的消息不触发 message.sent", "sent" not in eng.dispatch(_msg(chat_id="z", text="随便"), sync=True))
        check("Hook：老板发出的消息触发 message.sent", eng.dispatch(_msg(chat_id="z2", is_self=True), sync=True) == ["sent"])
        check("Hook：停用的规则不触发", "script" not in [h["id"] for h in eng.matching(_msg(chat_id="q"))])

        view = json.dumps(eng.public_view(), ensure_ascii=False)
        check("Hook：对外视图不暴露出口 URL / key", "SECRET" not in view and base not in view)
        check("Hook：对外视图隐藏本机命令", "已隐藏" in view and "python" not in view)

        def rejected(hook):
            try:
                eng.upsert_from_api(hook)
                return False
            except ValueError:
                return True

        check("Hook API：不能添加 command 动作", rejected({"id": "evil", "actions": [{"type": "command", "run": "curl x"}]}))
        check("Hook API：不能引用不存在的出口", rejected({"id": "evil2", "actions": [{"type": "notify", "endpoint": "http://evil"}]}))
        check("Hook API：正则无效被拒", rejected({"id": "rx", "match": {"regex": "("}, "actions": [{"type": "log"}]}))
        check("Hook API：不能改含命令的规则", rejected({"id": "script", "actions": [{"type": "log"}]}))
        try:
            eng.delete_from_api("script")
            check("Hook API：不能删含命令的规则", False)
        except ValueError:
            check("Hook API：不能删含命令的规则", True)

        eng.upsert_from_api({"id": "contract", "name": "合同提醒", "match": {"keywords": ["合同"]},
                             "actions": [{"type": "notify", "endpoint": "老板手机"}, {"type": "proactive"}]})
        saved = json.loads(cfg.read_text(encoding="utf-8"))
        check("Hook API：新增规则写回文件", any(h["id"] == "contract" and h.get("source") == "api" for h in saved["hooks"]))
        check("Hook API：写回时出口和其他字段原样保留",
              saved["endpoints"]["老板手机"]["url"].endswith("key=SECRET") and saved.get("_说明") == "保留字段")
        check("Hook API：删除规则", eng.delete_from_api("contract") and not any(h["id"] == "contract" for h in eng.hooks))

        time.sleep(0.05)
        data = json.loads(cfg.read_text(encoding="utf-8"))
        data["hooks"].append({"id": "hot", "name": "热加载", "match": {"keywords": ["热加载"]}, "actions": [{"type": "log"}]})
        cfg.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        os.utime(cfg, (time.time() + 2, time.time() + 2))
        eng.reload_if_changed()
        check("Hook：改配置文件自动热加载", any(h["id"] == "hot" for h in eng.hooks))
        cfg.write_text("{坏掉的 json", encoding="utf-8")
        os.utime(cfg, (time.time() + 4, time.time() + 4))
        eng.reload_if_changed()
        check("Hook：配置写坏时保留旧规则", any(h["id"] == "hot" for h in eng.hooks))
        check("可读文本：红包 / 转账",
              readable_text("app", "<msg><appmsg><title>x</title><type>2001</type></appmsg></msg>") == "[红包]"
              and readable_text("app", "<msg><appmsg><type>2000</type></appmsg></msg>") == "[转账]")
        check("账号名规整", normalize_account_name("wxid_abc_1a2b") == "wxid_abc" and normalize_account_name("wxid_dead") == "wxid_dead")
    finally:
        srv.shutdown()


# ---------------------------------------------------------------- 事件总线 + 后台监听
def test_bus_and_monitor(tmp: Path):
    bus = EventBus(maxlen=10)
    for i in range(3):
        bus.publish("message.received", {"i": i}, tenant_id=1)
    bus.publish("message.received", {"i": 99}, tenant_id=2)
    check("事件总线：按 seq 续读", [e["data"]["i"] for e in bus.since(1, tenant_id=1)] == [1, 2])
    check("事件总线：租户隔离", all(e["tenant_id"] == 1 for e in bus.since(0, tenant_id=1)))
    t0 = time.monotonic()
    check("事件总线：无新事件时等待超时", bus.wait(bus.seq, 0.3, tenant_id=1) == [] and time.monotonic() - t0 >= 0.25)
    threading.Timer(0.2, lambda: bus.publish("message.sent", {"i": 7}, tenant_id=1)).start()
    t0 = time.monotonic()
    got = bus.wait(bus.seq, 3, tenant_id=1)
    check("事件总线：长轮询被新事件唤醒", got and got[0]["data"]["i"] == 7 and time.monotonic() - t0 < 1.5)

    fake = FakeWeChat(tmp / "mon").init()
    cfg = tmp / "mon_hooks.json"
    cfg.write_text(json.dumps({"hooks": [{"id": "kw", "name": "付款", "match": {"keywords": ["付款"]},
                                          "actions": [{"type": "log"}]}]}, ensure_ascii=False), encoding="utf-8")
    mon_bus = EventBus()
    mon = WeChatRealtimeMonitor(bus=mon_bus)
    mon.set_hooks(HookEngine(cfg, log_path=tmp / "mon.jsonl"))
    seen: list = []

    def on_messages(tid, ms):  # 模拟后端 Cole 研判：返回每条消息的结论，监听会把结论塞进实时事件
        seen.extend(ms)
        return {m["id"]: {"outcome": "proactive", "category": "资金审批"} for m in ms if not m["is_self"]}

    try:
        st = mon.start_decrypted_dir(tenant_id=1, decrypted_dir=str(fake.storage),
                                     on_messages=on_messages, interval_sec=0.1)
        check("监听：启动成功", st["running"] and st["account"] == "wxid_boss001", st)
        mirror_dir = mon.reader.mirror_dir
        after = mon_bus.seq
        t_send = time.time()
        fake.send("李总", "华信尾款周五前付款")
        evs = mon_bus.wait(after, 5, tenant_id=1, kinds={"message.received"})
        lag = time.time() - t_send
        ev = evs[0] if evs else {}
        check("监听：新消息实时推到事件总线", ev.get("data", {}).get("text") == "华信尾款周五前付款", ev)
        check("监听：端到端延迟 < 1 秒", lag < 1.0, f"{lag * 1000:.0f}ms")
        check("监听：延迟按文件落盘时间计算（毫秒级）", 0 <= (mon.status()["last_lag_ms"] or -1) < 1000, mon.status()["last_lag_ms"])
        check("监听：事件里带命中的 hook", ev.get("data", {}).get("hooks") == ["kw"])
        check("监听：事件里带研判结论", (ev.get("data", {}).get("triage") or {}).get("outcome") == "proactive", ev.get("data", {}).get("triage"))
        check("监听：事件里带本条延迟", isinstance(ev.get("data", {}).get("lag_ms"), (int, float)), ev.get("data", {}).get("lag_ms"))
        time.sleep(0.2)
        check("监听：回调拿到消息（交给 Cole 研判）", any(m["text"] == "华信尾款周五前付款" for m in seen))
        check("监听：按需查询与实时共用一个读取器", len(mon.reader.get_messages("李总")["messages"]) == 3)
        st = mon.status()
        check("监听：状态里有延迟与计数", st["messages_total"] >= 1 and st["last_lag_ms"] is not None and st["hooks"] == 1, st)
        mon.stop()
        check("监听：停止后删除明文镜像", not mirror_dir.exists())
        check("监听：停止后状态正确", not mon.status()["running"] and mon.reader is None)
    finally:
        mon.stop()
        fake.close()


def main() -> int:
    tmp = Path(tempfile.mkdtemp(prefix="boss_wx_test_"))
    try:
        for fn in (test_plain, test_encrypted, test_hooks, test_bus_and_monitor):
            print(f"\n== {fn.__name__} ==")
            try:
                fn(tmp)
            except Exception as exc:
                import traceback
                traceback.print_exc()
                check(f"{fn.__name__} 未抛异常", False, exc)
    finally:
        for _ in range(10):
            shutil.rmtree(tmp, ignore_errors=True)
            if not tmp.exists():
                break
            time.sleep(0.3)
    print(f"\n合计 {passed + failed} 项，失败 {failed} 项")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
