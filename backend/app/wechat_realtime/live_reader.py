"""微信 4.x 消息读取器：既能按需查（会话列表 / 历史 / 搜索），也能实时推新消息。

在 IncrementalMirror 之上做四件事：
- 按需读取：会话列表、某个会话的历史消息、按关键词搜索，直接查已同步的镜像；
- 找到 db_storage 下的 contact / session / message_*.db，各维护一份增量镜像；
- 只对「这一轮有变化的消息库」按会话表游标读新消息（local_id 主键二分查找，很便宜）；
- 把原始行整理成 Agent 好用的字段：会话名、发送人、是否群聊、是不是老板自己发的、消息类型、可读文本。

只读：不调用微信任何接口，不发送消息。
"""
from __future__ import annotations

import hashlib
import html
import re
import threading
import time
from pathlib import Path
from typing import Any

from .incremental import IncrementalMirror, TornReadError
from .message_reader import _decode_bytes, decode_message_content

_SKIP_DB = {"session.db", "contact.db", "head_image.db", "message_resource.db", "message_fts.db", "media_0.db"}
_MSG_DB_RE = re.compile(r"^(biz_)?message(_\d+)?\.db$", re.IGNORECASE)
_MSG_TABLE_RE = re.compile(r"^(msg|chat)_[0-9a-f]{32}$", re.IGNORECASE)

TYPE_NAMES = {
    1: "text", 3: "image", 34: "voice", 42: "card", 43: "video", 47: "emoji",
    48: "location", 49: "app", 50: "call", 62: "video", 10000: "system", 10002: "system",
}
_PLACEHOLDER = {
    "image": "[图片]", "voice": "[语音]", "card": "[名片]", "video": "[视频]",
    "emoji": "[表情]", "location": "[位置]", "call": "[音视频通话]",
}
_APP_SUBTYPE = {"5": "链接", "6": "文件", "8": "表情", "19": "聊天记录", "33": "小程序", "36": "小程序",
                "51": "视频号", "57": "引用", "62": "拍一拍", "2000": "转账", "2001": "红包"}


def normalize_account_name(dir_name: str) -> str:
    """db_storage 上一级目录名形如 ``wxid_abc_1a2b``：去掉末尾 4 位十六进制后缀得到 wxid。
    ``wxid_dead`` 这种本身就是 wxid 的不动（wxid_ 后面至少还要有一段）。"""
    name = str(dir_name or "").strip()
    pattern = r"^(wxid_.+)_([0-9a-fA-F]{4})$" if name.lower().startswith("wxid_") else r"^(.+)_([0-9a-fA-F]{4})$"
    m = re.match(pattern, name, flags=re.IGNORECASE)
    return m.group(1) if m else name


def _xml_tag(text: str, tag: str) -> str:
    m = re.search(rf"<{tag}>(.*?)</{tag}>", text, flags=re.S)
    if not m:
        return ""
    val = m.group(1).strip()
    if val.startswith("<![CDATA[") and val.endswith("]]>"):
        val = val[9:-3]
    return html.unescape(val).strip()


def readable_text(type_name: str, text: str) -> str:
    """把各类消息转成一行可读文本（Agent 和关键词 hook 用）。"""
    if type_name == "text":
        return text
    if type_name in _PLACEHOLDER:
        return _PLACEHOLDER[type_name]
    if type_name == "app":
        title = _xml_tag(text, "title")
        sub = _xml_tag(text, "type")
        label = _APP_SUBTYPE.get(sub, "")
        if sub == "57":  # 引用回复：title 就是回复内容
            refer = _xml_tag(text, "content")
            refer = refer if refer and not refer.startswith("<") else ""
            return f"{title}（引用：{refer[:60]}）" if refer else title
        if sub == "2000":
            return "[转账]"
        if sub == "2001":
            return "[红包]"
        return f"[{label or '分享'}] {title}".strip()
    if type_name == "system":
        plain = re.sub(r"<[^>]+>", "", text)
        return html.unescape(plain).strip() or "[系统消息]"
    return text if text and not text.lstrip().startswith("<") else "[消息]"


class WeChatLiveReader:
    """单账号实时读取器。线程不安全：由一个监听线程独占调用。"""

    def __init__(self, db_storage: str | Path, key_hex: str | None, mirror_dir: str | Path,
                 *, account: str | None = None):
        self.root = Path(db_storage).expanduser().resolve()
        if not self.root.is_dir():
            raise ValueError(f"目录不存在：{self.root}")
        self.key_hex = (key_hex or "").strip() or None
        self.mirror_dir = Path(mirror_dir)
        self.mirror_dir.mkdir(parents=True, exist_ok=True)
        self.account = (account or "").strip() or normalize_account_name(self.root.parent.name)
        self._self_candidates = [c for c in {self.account, self.root.parent.name} if c]
        self.mirrors: dict[str, IncrementalMirror] = {}
        self.contact: IncrementalMirror | None = None
        self.session: IncrementalMirror | None = None
        self.lock = threading.RLock()  # 同步（写镜像）与查询（读镜像）互斥
        self.contact_names: dict[str, str] = {}
        self.self_name = ""
        self.cursors: dict[str, int] = {}
        self._db_meta: dict[str, dict[str, Any]] = {}
        self._last_discover = 0.0
        self.last_sync_ms = 0.0
        self.last_change_at = 0.0
        self.last_error = ""
        self.started = False

    # ---------- 文件发现 ----------
    def _find(self, *candidates: str) -> Path | None:
        for rel in candidates:
            p = self.root / rel
            if p.is_file():
                return p
        return None

    def discover(self) -> None:
        if self.contact is None:
            src = self._find("contact/contact.db", "contact.db")
            if src:
                self.contact = IncrementalMirror(src, self.mirror_dir / "contact.db", self.key_hex)
        if self.session is None:
            src = self._find("session/session.db", "session.db")
            if src:
                self.session = IncrementalMirror(src, self.mirror_dir / "session.db", self.key_hex)
        for folder in (self.root / "message", self.root):
            if not folder.is_dir():
                continue
            for p in folder.glob("*.db"):
                name = p.name.lower()
                if name in _SKIP_DB or not _MSG_DB_RE.match(name):
                    continue
                if p.name not in self.mirrors:
                    self.mirrors[p.name] = IncrementalMirror(p, self.mirror_dir / p.name, self.key_hex)
        self._last_discover = time.monotonic()

    # ---------- 元数据 ----------
    def _load_contacts(self) -> None:
        if self.contact is None or not self.contact.ready:
            return
        names: dict[str, str] = {}
        conn = self.contact.connect()
        try:
            for table in ("contact", "stranger"):
                try:
                    rows = conn.execute(f"SELECT username, remark, nick_name, alias FROM {table}").fetchall()
                except Exception:
                    continue
                for r in rows:
                    u = _decode_bytes(r[0]).strip()
                    if not u or u in names:
                        continue
                    names[u] = (_decode_bytes(r[1]).strip() or _decode_bytes(r[2]).strip()
                                or _decode_bytes(r[3]).strip() or u)
        finally:
            conn.close()
        self.contact_names = names
        for c in self._self_candidates:
            if c in names:
                self.self_name = names[c]
                break

    def _refresh_db_meta(self, name: str, conn) -> dict[str, Any]:
        meta = self._db_meta.setdefault(name, {"md5": {}, "self_rowid": None, "has_name2id": False, "tables": []})
        tables = [_decode_bytes(r[0]) for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")]
        meta["has_name2id"] = any(t.lower() == "name2id" for t in tables)
        meta["tables"] = [t for t in tables if _MSG_TABLE_RE.match(t)]
        unknown = [t for t in meta["tables"] if t.split("_", 1)[1].lower() not in meta["md5"]]
        if meta["has_name2id"] and (unknown or meta["self_rowid"] is None):
            for rowid, user in conn.execute("SELECT rowid, user_name FROM Name2Id"):
                u = _decode_bytes(user).strip()
                if not u:
                    continue
                meta["md5"][hashlib.md5(u.encode("utf-8")).hexdigest()] = u
                if meta["self_rowid"] is None and u in self._self_candidates:
                    meta["self_rowid"] = int(rowid)
        return meta

    def display(self, username: str) -> str:
        return self.contact_names.get(username, username)

    # ---------- 主流程 ----------
    def start(self) -> None:
        """建立全部镜像并把游标对齐到当前末尾（实时只推之后的新消息；历史用查询接口读）。"""
        with self.lock:
            self.discover()
            for extra in (self.contact, self.session):
                if extra is not None:
                    extra.sync()
            self._load_contacts()
            for name, mirror in self.mirrors.items():
                mirror.sync()
                self._read_db(name, mirror, tail_only=True)
            self.started = True

    def poll(self) -> list[dict[str, Any]]:
        """检查一次变化，返回新消息（按时间排序）。无变化时只做几次 stat。"""
        t0 = time.perf_counter()
        out: list[dict[str, Any]] = []
        with self.lock:
            if time.monotonic() - self._last_discover > 5:
                known = set(self.mirrors)
                self.discover()
                for name in set(self.mirrors) - known:  # 新分片：里面的消息都是新的
                    try:
                        self.mirrors[name].sync()
                        out.extend(self._read_db(name, self.mirrors[name], tail_only=False))
                    except TornReadError as exc:
                        self.last_error = str(exc)
            for extra, after in ((self.contact, self._load_contacts), (self.session, None)):
                if extra is not None and extra.has_changed():
                    try:
                        if extra.sync() and after:
                            after()
                    except TornReadError:
                        pass
            for name, mirror in self.mirrors.items():
                if not mirror.has_changed():
                    continue
                try:
                    if mirror.sync():
                        out.extend(self._read_db(name, mirror, tail_only=False))
                except TornReadError as exc:
                    self.last_error = str(exc)
        out.sort(key=lambda m: (m["time"], m["local_id"]))
        self.last_sync_ms = round((time.perf_counter() - t0) * 1000, 2)
        if out:
            self.last_change_at = max(m.last_change_at for m in self.mirrors.values())
        return out

    # ---------- 按需读取（Agent / 工作台查询用） ----------
    def _sessions(self) -> list[dict[str, Any]]:
        if self.session is None or not self.session.ready:
            return []
        conn = self.session.connect()
        try:
            cols = {(_decode_bytes(r[1])) for r in conn.execute("PRAGMA table_info(SessionTable)")}
            if "username" not in cols:
                return []
            pick = [c for c in ("summary", "unread_count", "last_timestamp", "sort_timestamp", "is_hidden") if c in cols]
            rows = conn.execute(f"SELECT username, {', '.join(pick) or 'NULL'} FROM SessionTable").fetchall()
        finally:
            conn.close()
        out = []
        for r in rows:
            d = dict(zip(["username", *pick], r))
            u = _decode_bytes(d["username"]).strip()
            if not u or d.get("is_hidden"):
                continue
            ts = int(d.get("sort_timestamp") or d.get("last_timestamp") or 0)
            if ts > 10**12:  # 毫秒时间戳
                ts //= 1000
            out.append({
                "chat_id": u,
                "chat_name": self.display(u),
                "is_group": u.endswith("@chatroom"),
                "last_time": ts,
                "last_time_iso": time.strftime("%Y-%m-%d %H:%M", time.localtime(ts)) if ts else "",
                "unread": int(d.get("unread_count") or 0),
                "summary": readable_text("text", decode_message_content(None, d.get("summary")))[:80],
            })
        out.sort(key=lambda x: x["last_time"], reverse=True)
        return out

    def list_chats(self, limit: int = 30, keyword: str | None = None) -> list[dict[str, Any]]:
        """最近会话列表（按最后消息时间倒序）。keyword 过滤会话名。"""
        with self.lock:
            chats = self._sessions()
            if not chats:  # 没有 session.db 时，用消息表 + 联系人兜底
                seen: set[str] = set()
                for meta in self._db_meta.values():
                    for tn in meta["tables"]:
                        u = meta["md5"].get(tn.split("_", 1)[1].lower())
                        if u and u not in seen:
                            seen.add(u)
                            chats.append({"chat_id": u, "chat_name": self.display(u),
                                          "is_group": u.endswith("@chatroom"), "last_time": 0,
                                          "last_time_iso": "", "unread": 0, "summary": ""})
        if keyword:
            k = keyword.lower()
            chats = [c for c in chats if k in c["chat_name"].lower() or k in c["chat_id"].lower()]
        return chats[: max(1, int(limit))]

    def resolve_chat(self, chat: str) -> list[str]:
        """会话 id 或名字（可部分匹配）→ 候选 username，精确匹配优先。"""
        chat = (chat or "").strip()
        if not chat:
            return []
        with self.lock:
            known = {c["chat_id"]: c["chat_name"] for c in self._sessions()}
            for u, n in self.contact_names.items():
                known.setdefault(u, n)
        if chat in known:
            return [chat]
        exact = [u for u, n in known.items() if n == chat]
        if exact:
            return exact[:3]
        low = chat.lower()
        return [u for u, n in known.items() if low in n.lower()][:5]

    def _select(self, meta: dict, tn: str, where: str, order: str, limit: int) -> str:
        if meta["has_name2id"]:
            return (f'SELECT m.local_id, m.local_type, m.real_sender_id, m.create_time, '
                    f'm.message_content, m.compress_content, n.user_name '
                    f'FROM "{tn}" m LEFT JOIN Name2Id n ON m.real_sender_id = n.rowid '
                    f'WHERE {where.replace("$", "m.")} ORDER BY {order.replace("$", "m.")} LIMIT {int(limit)}')
        return (f'SELECT local_id, local_type, 0, create_time, message_content, compress_content, NULL '
                f'FROM "{tn}" WHERE {where.replace("$", "")} ORDER BY {order.replace("$", "")} LIMIT {int(limit)}')

    def get_messages(self, chat: str, *, limit: int = 30, before: int | None = None,
                     after: int | None = None) -> dict[str, Any]:
        """读某个会话的历史消息（时间正序返回最近 limit 条）。before / after 为秒级时间戳。"""
        ids = self.resolve_chat(chat)
        if not ids:
            return {"chat": chat, "candidates": [], "messages": []}
        if len(ids) > 1:
            return {"chat": chat, "candidates": [{"chat_id": u, "chat_name": self.display(u)} for u in ids],
                    "messages": [], "note": "名字匹配到多个会话，请用 chat_id 指定"}
        chat_id = ids[0]
        md5 = hashlib.md5(chat_id.encode("utf-8")).hexdigest()
        limit = max(1, min(int(limit), 500))
        conds, params = ["1=1"], []
        if before:
            conds.append("$create_time < ?"); params.append(int(before))
        if after:
            conds.append("$create_time > ?"); params.append(int(after))
        msgs: list[dict[str, Any]] = []
        with self.lock:
            for name, mirror in self.mirrors.items():
                meta = self._db_meta.get(name)
                if not meta or not mirror.ready:
                    continue
                tables = [t for t in meta["tables"] if t.split("_", 1)[1].lower() == md5]
                if not tables:
                    continue
                conn = mirror.connect()
                try:
                    for tn in tables:
                        sql = self._select(meta, tn, " AND ".join(conds), "$create_time DESC, $local_id DESC", limit)
                        for row in conn.execute(sql, params).fetchall():
                            m = self._normalize(name, tn, chat_id, meta, row)
                            if m:
                                msgs.append(m)
                finally:
                    conn.close()
        msgs.sort(key=lambda m: (m["time"], m["local_id"]))
        return {"chat_id": chat_id, "chat_name": self.display(chat_id), "is_group": chat_id.endswith("@chatroom"),
                "messages": msgs[-limit:]}

    def search(self, keyword: str, *, chat: str | None = None, days: int = 7,
               limit: int = 50) -> list[dict[str, Any]]:
        """在最近 days 天的消息里搜关键词（压缩消息会先解压再匹配），按时间倒序。"""
        k = (keyword or "").strip().lower()
        if not k:
            return []
        since = int(time.time()) - max(1, int(days)) * 86400
        md5s = None
        if chat:
            md5s = {hashlib.md5(u.encode("utf-8")).hexdigest() for u in self.resolve_chat(chat)}
            if not md5s:
                return []
        hits: list[dict[str, Any]] = []
        with self.lock:
            for name, mirror in self.mirrors.items():
                meta = self._db_meta.get(name)
                if not meta or not mirror.ready:
                    continue
                conn = mirror.connect()
                try:
                    for tn in meta["tables"]:
                        h = tn.split("_", 1)[1].lower()
                        if md5s is not None and h not in md5s:
                            continue
                        chat_id = meta["md5"].get(h, "")
                        sql = self._select(meta, tn, "$create_time >= ?", "$create_time DESC", 5000)
                        try:
                            rows = conn.execute(sql, (since,)).fetchall()
                        except Exception:
                            continue
                        for row in rows:
                            m = self._normalize(name, tn, chat_id, meta, row)
                            if m and k in m["text"].lower():
                                hits.append(m)
                finally:
                    conn.close()
        hits.sort(key=lambda m: (m["time"], m["local_id"]), reverse=True)
        return hits[: max(1, int(limit))]

    def _read_db(self, name: str, mirror: IncrementalMirror, *, tail_only: bool, limit: int = 200) -> list[dict[str, Any]]:
        conn = mirror.connect()
        msgs: list[dict[str, Any]] = []
        try:
            meta = self._refresh_db_meta(name, conn)
            for tn in meta["tables"]:
                key = f"{name}:{tn}"
                cur = self.cursors.get(key)
                if cur is None and tail_only:
                    r = conn.execute(f'SELECT COALESCE(MAX(local_id), 0) FROM "{tn}"').fetchone()
                    self.cursors[key] = int(r[0] or 0)
                    continue
                since = int(cur or 0)
                sql = self._select(meta, tn, "$local_id > ?", "$local_id", limit)
                chat_id = meta["md5"].get(tn.split("_", 1)[1].lower(), "")
                while True:  # 积压超过一页时一次读完，不等下一次写入
                    try:
                        rows = conn.execute(sql, (since,)).fetchall()
                    except Exception:
                        break
                    for row in rows:
                        since = max(since, int(row[0] or 0))
                        m = self._normalize(name, tn, chat_id, meta, row)
                        if m:
                            msgs.append(m)
                    self.cursors[key] = since
                    if len(rows) < limit:
                        break
        finally:
            conn.close()
        return msgs

    def _normalize(self, db_name: str, table: str, chat_id: str, meta: dict, row) -> dict[str, Any] | None:
        local_id, local_type, real_sender_id, create_time, content, compressed, sender_user = row
        local_type = int(local_type or 0)
        base_type = local_type & 0xFFFFFFFF
        type_name = TYPE_NAMES.get(base_type, "other")
        raw = decode_message_content(compressed, content)
        sender_id = _decode_bytes(sender_user).strip()
        is_group = chat_id.endswith("@chatroom")

        if is_group and ":\n" in raw and not raw.startswith("<"):
            prefix, rest = raw.split(":\n", 1)
            if prefix.strip() and len(prefix.strip()) < 64:
                sender_id = sender_id or prefix.strip()
                raw = rest.strip()

        self_rowid = meta.get("self_rowid")
        if self_rowid is not None and int(real_sender_id or 0) > 0:
            is_self = int(real_sender_id) == int(self_rowid)
        elif sender_id:
            is_self = sender_id in self._self_candidates or (not is_group and chat_id and sender_id != chat_id)
        else:
            is_self = False
        if is_self:
            sender_id = sender_id or self.account

        text = readable_text(type_name, raw)
        if not text:
            return None
        chat_name = self.display(chat_id) if chat_id else table
        sender_name = (self.self_name or "我") if is_self else self.display(sender_id or chat_id)
        mentions_me = bool(self.self_name and f"@{self.self_name}" in text) or "@所有人" in text
        ts = int(create_time or 0)
        ext_key = f"wx:{db_name}:{table}:{int(local_id)}"
        return {
            # Agent 友好字段
            "id": ext_key,
            "chat_id": chat_id or table,
            "chat_name": chat_name,
            "is_group": is_group,
            "sender_id": sender_id or chat_id,
            "sender_name": sender_name,
            "is_self": bool(is_self),
            "type": type_name,
            "text": text,
            "mentions_me": mentions_me,
            "time": ts,
            "time_iso": time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(ts)) if ts else "",
            "local_id": int(local_id),
            # 兼容 Cole 主动过滤（triage_incoming_message）的字段
            "external_key": ext_key,
            "conversation": chat_id or table,
            "sender": sender_name if not is_group else f"{sender_name}（{chat_name}）",
            "channel": "微信",
            "content": text,
            "create_time": ts,
            "source": f"微信实时 · {chat_name}",
        }

    def stats(self) -> dict[str, Any]:
        mirrors = [m.stats() for m in self.mirrors.values()]
        return {
            "account": self.account,
            "message_dbs": len(self.mirrors),
            "tracked_chats": len(self.cursors),
            "contacts": len(self.contact_names),
            "last_sync_ms": self.last_sync_ms,
            "mirrors": mirrors,
        }
