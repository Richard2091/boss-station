"""假微信 4.x 数据目录：测试实时读取 / 给工作台做演示用，不需要真微信。

目录结构和表结构按微信 4.x 布局（db_storage/contact|session|message），消息库用真实 SQLite WAL 模式写入，
所以增量读取要处理的情况（WAL 追加、checkpoint、WAL 重置、积压）都是真的。
加 ``--key`` 时还会把每个库按 SQLCipher 4 的页格式（AES-256-CBC + HMAC-SHA512，保留区 80 字节）
加密后再放进 db_storage，用来测解密路径。

    python wechat_fake.py init  D:/tmp/wx                 # 建库 + 一些历史消息
    python wechat_fake.py demo  D:/tmp/wx --every 4       # 每 4 秒随机来一条（董事长场景）
    python wechat_fake.py send  D:/tmp/wx --chat 周文华 --text "明天几点到？"

然后后端 /api/realtime/start 用 mode=decrypted_dir、path=<打印出来的 db_storage> 就能读。
"""
from __future__ import annotations

import argparse
import ctypes
import ctypes.util
import hashlib
import hmac
import os
import random
import sqlite3
import struct
import sys
import time
from pathlib import Path

PAGE = 4096
RESERVE = 80

CONTACTS = {
    "wxid_zhouwenhua": ("周文华（商会秘书长）", "周文华"),
    "wxid_li_cfo": ("李总（集团财务）", "李明"),
    "wxid_wang_pm": ("王经理（雅加达项目）", "王建国"),
    "wxid_chen_mine": ("陈矿长", "陈志强"),
    "wxid_lawyer_su": ("苏律师", "苏晴"),
    "wxid_wife": ("老婆", "林"),
    "5120001@chatroom": ("", "印尼中华总商会理事群"),
    "5120002@chatroom": ("", "东区矿山管理群"),
    "5120003@chatroom": ("", "雅加达湾地产项目群"),
    "5120004@chatroom": ("", "老乡吃喝群"),
}

DEMO_SCRIPT = [
    ("5120002@chatroom", "wxid_chen_mine", "今天安监检查组下午两点到东区，三号坑道已经停产整改，请董事长知悉。"),
    ("wxid_li_cfo", "wxid_li_cfo", "华信那笔 1200 万尾款对方说周五前付款，合同里的违约条款要不要再提醒一次？"),
    ("5120001@chatroom", "wxid_zhouwenhua", "@董事长 下周三福建考察团来访，想请您在晚宴上致辞，大约 5 分钟。"),
    ("5120004@chatroom", "wxid_lawyer_su", "哈哈哈周末去哪喝茶"),
    ("wxid_wang_pm", "wxid_wang_pm", "雅加达湾二期的施工许可批下来了，下周一可以开工，监理合同明天签。"),
    ("5120003@chatroom", "wxid_wang_pm", "本周认购 46 套，回款 380 亿印尼盾（折合约 1700 万元），比上周多 12%。"),
    ("wxid_lawyer_su", "wxid_lawyer_su", "矿权延期的材料补齐了，部里说两周内出结果。"),
    ("5120004@chatroom", "wxid_zhouwenhua", "[表情]"),
    ("wxid_wife", "wxid_wife", "晚上回家吃饭吗"),
    ("5120002@chatroom", "wxid_chen_mine", "镍矿本月出货 3.2 万吨，品位 1.8%，船期排到 28 号。"),
    ("5120001@chatroom", "wxid_zhouwenhua", "商会年会场地定在香格里拉，请各位理事确认出席。"),
    ("wxid_li_cfo", "wxid_li_cfo", "银行授信续期需要您周四前签字，电子版已发邮箱。"),
]

HISTORY = [
    ("wxid_zhouwenhua", "wxid_zhouwenhua", "董事长好，下月商会换届的议程初稿发您邮箱了。", 3),
    ("wxid_zhouwenhua", "SELF", "收到，我周末看。", 3),
    ("5120002@chatroom", "wxid_chen_mine", "雨季来了，排水泵全部检修完毕。", 2),
    ("5120003@chatroom", "wxid_wang_pm", "样板间周六开放，媒体已邀约。", 2),
    ("wxid_li_cfo", "wxid_li_cfo", "上月集团合并报表出来了，地产板块毛利 31%。", 1),
    ("wxid_li_cfo", "SELF", "好，矿业板块单独给我一份。", 1),
    ("5120001@chatroom", "wxid_zhouwenhua", "感谢各位理事支持，本次赈灾捐款合计 86 万。", 1),
]


def _sqlite_dll():
    cands = [os.path.join(sys.base_prefix, "DLLs", "sqlite3.dll"), ctypes.util.find_library("sqlite3")]
    for c in cands:
        if c and (os.path.exists(c) or not c.endswith(".dll")):
            try:
                return ctypes.CDLL(c)
            except OSError:
                continue
    return None


def set_reserve_bytes(path: Path, n: int = RESERVE) -> bool:
    """给库设保留区（SQLCipher 每页末尾 80 字节放 IV+HMAC）。Python 自带 sqlite3 没这个接口，走 C API。"""
    dll = _sqlite_dll()
    if dll is None:
        return False
    db = ctypes.c_void_p()
    if dll.sqlite3_open(str(path).encode("utf-8"), ctypes.byref(db)) != 0:
        return False
    try:
        val = ctypes.c_int(n)
        dll.sqlite3_file_control(db, b"main", 38, ctypes.byref(val))  # SQLITE_FCNTL_RESERVE_BYTES
        dll.sqlite3_exec(db, b"VACUUM", None, None, None)
    finally:
        dll.sqlite3_close(db)
    return Path(path).read_bytes()[20] == n


# ---------- SQLCipher 4 页加密（测试用，确定性 IV 让未变的页密文不变） ----------
def _aes_cbc(key: bytes, iv: bytes, data: bytes) -> bytes:
    from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
    enc = Cipher(algorithms.AES(key), modes.CBC(iv)).encryptor()
    return enc.update(data) + enc.finalize()


def encrypt_page(plain: bytes, pgno: int, enc_key: bytes, mac_key: bytes, salt: bytes) -> bytes:
    off = 16 if pgno == 1 else 0
    iv = hashlib.sha256(enc_key + pgno.to_bytes(4, "little") + plain).digest()[:16]
    body = (salt if pgno == 1 else b"") + _aes_cbc(enc_key, iv, plain[off : PAGE - RESERVE]) + iv
    mac = hmac.new(mac_key, body[off:] + pgno.to_bytes(4, "little"), hashlib.sha512).digest()
    return body + mac


def _wal_checksum(data: bytes, endian: str, state=(0, 0)):
    a, b = state
    for x, y in struct.iter_unpack(endian + "II", data):
        a = (a + x + b) & 0xFFFFFFFF
        b = (b + y + a) & 0xFFFFFFFF
    return a, b


class FakeWeChat:
    def __init__(self, root: str | Path, *, account: str = "wxid_boss001", key_hex: str | None = None):
        self.root = Path(root)
        self.account = account
        self.storage = self.root / f"{account}_a1b2" / "db_storage"
        self.key = bytes.fromhex(key_hex) if key_hex else None
        self.plain_root = self.root / "_plain" if self.key else self.storage
        self.conns: dict[str, sqlite3.Connection] = {}
        self.salts: dict[str, bytes] = {}
        self.self_name = "董事长"

    # ---------- 建库 ----------
    def _open(self, rel: str, schema: str) -> sqlite3.Connection:
        path = self.plain_root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        fresh = not path.exists()
        if fresh:
            c = sqlite3.connect(path)
            c.execute("PRAGMA page_size=4096")
            c.executescript(schema)
            c.commit()
            c.close()
            if self.key and not set_reserve_bytes(path):
                raise RuntimeError("无法设置保留区（找不到 sqlite3 动态库），加密模式不可用")
        conn = sqlite3.connect(path, isolation_level=None, check_same_thread=False)
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA wal_autocheckpoint=0")  # 像微信一样攒在 WAL 里，checkpoint 由我们控制
        self.conns[rel] = conn
        if self.key:
            self.salts[rel] = hashlib.sha256(self.key + rel.encode()).digest()[:16]
        return conn

    def init(self, history: bool = True) -> "FakeWeChat":
        c = self._open("contact/contact.db", """
            CREATE TABLE contact(id INTEGER PRIMARY KEY, username TEXT UNIQUE, local_type INTEGER, alias TEXT,
                                 remark TEXT, nick_name TEXT, big_head_url TEXT);
            CREATE TABLE stranger(id INTEGER PRIMARY KEY, username TEXT UNIQUE, local_type INTEGER, alias TEXT,
                                  remark TEXT, nick_name TEXT, big_head_url TEXT);""")
        if not c.execute("SELECT 1 FROM contact LIMIT 1").fetchone():
            c.execute("INSERT INTO contact(username, remark, nick_name, alias) VALUES(?,?,?,?)",
                      (self.account, "", self.self_name, ""))
            for u, (remark, nick) in CONTACTS.items():
                c.execute("INSERT INTO contact(username, remark, nick_name, alias) VALUES(?,?,?,?)", (u, remark, nick, ""))
        self._open("session/session.db", """
            CREATE TABLE SessionTable(username TEXT PRIMARY KEY, type INTEGER, unread_count INTEGER, summary TEXT,
                                      last_timestamp INTEGER, sort_timestamp INTEGER, last_msg_sender TEXT,
                                      is_hidden INTEGER DEFAULT 0);""")
        m = self._open("message/message_0.db", """
            CREATE TABLE Name2Id(user_name TEXT PRIMARY KEY, is_session INTEGER);
            CREATE TABLE TimeStamp(timestamp INTEGER);""")
        m.execute("INSERT OR IGNORE INTO Name2Id(user_name, is_session) VALUES(?, 0)", (self.account,))
        if history and not m.execute("SELECT name FROM sqlite_master WHERE name LIKE 'Msg_%'").fetchone():
            now = int(time.time())
            for chat, sender, text, days in HISTORY:
                self.send(chat, text, sender=None if sender == "SELF" else sender,
                          is_self=sender == "SELF", ts=now - days * 86400)
        self.export()
        return self

    # ---------- 写消息 ----------
    def _rowid(self, m: sqlite3.Connection, user: str) -> int:
        m.execute("INSERT OR IGNORE INTO Name2Id(user_name, is_session) VALUES(?, 1)", (user,))
        return m.execute("SELECT rowid FROM Name2Id WHERE user_name=?", (user,)).fetchone()[0]

    def send(self, chat: str, text: str, *, sender: str | None = None, is_self: bool = False,
             local_type: int = 1, ts: int | None = None, export: bool = True, db: str = "message/message_0.db") -> int:
        """模拟一条消息落库。chat 可以是 username 或备注/群名。返回 local_id。"""
        chat = self.resolve(chat)
        m = self.conns[db]
        table = "Msg_" + hashlib.md5(chat.encode()).hexdigest()
        m.execute(f"""CREATE TABLE IF NOT EXISTS {table}(local_id INTEGER PRIMARY KEY AUTOINCREMENT, server_id INTEGER,
                      local_type INTEGER, sort_seq INTEGER, real_sender_id INTEGER, create_time INTEGER, status INTEGER,
                      message_content TEXT, compress_content BLOB, packed_info_data BLOB)""")
        ts = int(ts or time.time())
        who = self.account if is_self else (self.resolve(sender) if sender else chat)
        content = text
        if chat.endswith("@chatroom") and not is_self:
            content = f"{who}:\n{text}"
        m.execute("BEGIN")
        sid = self._rowid(m, who)
        self._rowid(m, chat)
        cur = m.execute(f"INSERT INTO {table}(server_id, local_type, sort_seq, real_sender_id, create_time, status, "
                        f"message_content) VALUES(?,?,?,?,?,?,?)",
                        (random.getrandbits(48), local_type, ts * 1000, sid, ts, 2, content))
        m.execute("COMMIT")
        s = self.conns["session/session.db"]
        s.execute("INSERT INTO SessionTable(username, type, unread_count, summary, last_timestamp, sort_timestamp, "
                  "last_msg_sender) VALUES(?,?,?,?,?,?,?) ON CONFLICT(username) DO UPDATE SET "
                  "unread_count = CASE WHEN ? THEN 0 ELSE unread_count + 1 END, summary=excluded.summary, "
                  "last_timestamp=excluded.last_timestamp, sort_timestamp=excluded.sort_timestamp",
                  (chat, 0, 0 if is_self else 1, text[:60], ts, ts, who, 1 if is_self else 0))
        if export:
            self.export()
        return int(cur.lastrowid)

    def resolve(self, name: str) -> str:
        if name in CONTACTS or name == self.account:
            return name
        for u, (remark, nick) in CONTACTS.items():
            if name in (remark, nick) or (remark and name in remark) or name in nick:
                return u
        return name

    def checkpoint(self, mode: str = "TRUNCATE", db: str = "message/message_0.db") -> None:
        self.conns[db].execute(f"PRAGMA wal_checkpoint({mode})")
        self.export()

    def close(self) -> None:
        for c in self.conns.values():
            c.close()
        self.conns.clear()
        self.export()

    # ---------- 加密导出 ----------
    def export(self) -> None:
        """加密模式：把明文库（主文件 + WAL）按 SQLCipher 4 页格式加密到 db_storage。"""
        if not self.key:
            return
        for rel, salt in self.salts.items():
            src = self.plain_root / rel
            dst = self.storage / rel
            dst.parent.mkdir(parents=True, exist_ok=True)
            mac_key = hashlib.pbkdf2_hmac("sha512", self.key, bytes(b ^ 0x3A for b in salt), 2, dklen=32)
            if src.exists():
                data = src.read_bytes()
                pages = [encrypt_page(data[i:i + PAGE], i // PAGE + 1, self.key, mac_key, salt)
                         for i in range(0, len(data) - len(data) % PAGE, PAGE)]
                _write_if_changed(dst, b"".join(pages))
            wal_src = Path(str(src) + "-wal")
            wal_dst = Path(str(dst) + "-wal")
            if not wal_src.exists():
                if wal_dst.exists():
                    wal_dst.unlink()
                continue
            wal = wal_src.read_bytes()
            if len(wal) < 32:
                _write_if_changed(wal_dst, wal)
                continue
            out = bytearray(wal[:32])
            endian = "<" if struct.unpack(">I", wal[:4])[0] == 0x377F0682 else ">"
            orig = enc = _wal_checksum(wal[:24], endian)
            valid = True
            pos = 32
            while pos + 24 + PAGE <= len(wal):
                hdr, page = wal[pos:pos + 24], wal[pos + 24:pos + 24 + PAGE]
                pgno = struct.unpack(">I", hdr[:4])[0]
                epage = encrypt_page(page, pgno, self.key, mac_key, salt)
                if valid and hdr[8:16] == wal[16:24]:
                    orig = _wal_checksum(page, endian, _wal_checksum(hdr[:8], endian, orig))
                    if orig == struct.unpack(">II", hdr[16:24]):
                        enc = _wal_checksum(epage, endian, _wal_checksum(hdr[:8], endian, enc))
                        hdr = hdr[:16] + struct.pack(">II", *enc)
                    else:
                        valid = False
                else:
                    valid = False
                out += hdr + epage
                pos += 24 + PAGE
            _write_if_changed(wal_dst, bytes(out))


def _write_if_changed(path: Path, data: bytes) -> None:
    if path.exists() and path.stat().st_size == len(data) and path.read_bytes() == data:
        return
    with open(path, "wb") as f:
        f.write(data)


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8")
        except Exception:
            pass
    p = argparse.ArgumentParser(description="假微信 4.x 数据目录（测试 / 演示）")
    p.add_argument("cmd", choices=["init", "demo", "send"])
    p.add_argument("root")
    p.add_argument("--key", help="64 位十六进制：按 SQLCipher 4 加密（测试解密路径）")
    p.add_argument("--every", type=float, default=5.0, help="demo：平均每几秒一条")
    p.add_argument("--chat")
    p.add_argument("--sender")
    p.add_argument("--text")
    p.add_argument("--self", dest="is_self", action="store_true")
    a = p.parse_args()

    fake = FakeWeChat(a.root, key_hex=a.key).init(history=a.cmd == "init" or not (Path(a.root)).exists())
    print(f"db_storage = {fake.storage.resolve()}", flush=True)
    try:
        if a.cmd == "send":
            if not (a.chat and a.text):
                sys.exit("send 需要 --chat 和 --text")
            lid = fake.send(a.chat, a.text, sender=a.sender, is_self=a.is_self)
            print(f"已写入 local_id={lid}")
        elif a.cmd == "demo":
            print("演示消息流已开始，Ctrl+C 结束", flush=True)
            i = 0
            while True:
                time.sleep(max(0.5, random.uniform(0.5, 1.5) * a.every))
                chat, sender, text = DEMO_SCRIPT[i % len(DEMO_SCRIPT)]
                if i % 5 == 4:  # 时不时老板自己回一句
                    fake.send(chat, random.choice(["收到", "好的，按这个办", "晚点电话聊", "我看一下"]), is_self=True)
                else:
                    fake.send(chat, text, sender=sender)
                print(f"{time.strftime('%H:%M:%S')}  {CONTACTS[chat][0] or CONTACTS[chat][1]}：{text[:30]}", flush=True)
                i += 1
    except KeyboardInterrupt:
        pass
    finally:
        fake.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
