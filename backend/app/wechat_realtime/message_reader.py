"""微信 4.x 解密数据库增量消息读取器（参考 WeChatDataAnalysis chat_helpers.py）。"""
from __future__ import annotations

import base64
import html
import re
import sqlite3
from pathlib import Path
from typing import Any, Optional

try:
    import zstandard as zstd  # type: ignore
except Exception:
    zstd = None


def _decode_bytes(val: Any) -> str:
    if val is None:
        return ""
    if isinstance(val, bytes):
        return val.decode("utf-8", errors="ignore")
    return str(val)


def decode_message_content(compress_value: Any, message_value: Any) -> str:
    """解码纯文本或 zstd/hex/base64 压缩的消息体。"""
    zstd_magic = b"\x28\xb5\x2f\xfd"

    if isinstance(compress_value, (bytes, bytearray)) and bytes(compress_value).startswith(zstd_magic):
        if zstd is not None:
            try:
                return zstd.decompress(bytes(compress_value)).decode("utf-8", errors="ignore").strip()
            except Exception:
                pass

    raw_text = _decode_bytes(message_value).strip()
    if not raw_text:
        raw_text = _decode_bytes(compress_value).strip()
    if not raw_text:
        return ""

    if len(raw_text) >= 16 and len(raw_text) % 2 == 0 and re.fullmatch(r"[0-9a-fA-F]+", raw_text):
        try:
            raw = bytes.fromhex(raw_text)
            if zstd is not None and raw.startswith(zstd_magic):
                return html.unescape(zstd.decompress(raw).decode("utf-8", errors="ignore").strip())
        except Exception:
            pass

    if len(raw_text) >= 24 and len(raw_text) % 4 == 0 and re.fullmatch(r"[A-Za-z0-9+/=]+", raw_text):
        try:
            raw = base64.b64decode(raw_text)
            if zstd is not None and raw.startswith(zstd_magic):
                return html.unescape(zstd.decompress(raw).decode("utf-8", errors="ignore").strip())
        except Exception:
            pass

    return html.unescape(raw_text)


def load_contact_display_map(decrypted_dir: Path) -> dict[str, str]:
    """从 contact.db 读取 username -> remark / nick_name / alias 映射。"""
    contact_db = decrypted_dir / "contact.db"
    if not contact_db.is_file():
        contact_db = decrypted_dir / "contact" / "contact.db"
    if not contact_db.is_file():
        return {}

    mapping: dict[str, str] = {}
    conn = sqlite3.connect(str(contact_db))
    conn.text_factory = bytes
    try:
        for table in ("contact", "stranger"):
            try:
                exists = conn.execute(
                    "SELECT 1 FROM sqlite_master WHERE type='table' AND name=? LIMIT 1",
                    (table,),
                ).fetchone()
                if not exists:
                    continue
                rows = conn.execute(
                    f"SELECT username, remark, nick_name, alias FROM {table}"
                ).fetchall()
                for row in rows:
                    u = _decode_bytes(row[0]).strip()
                    if not u or u in mapping:
                        continue
                    name = (
                        _decode_bytes(row[1]).strip()
                        or _decode_bytes(row[2]).strip()
                        or _decode_bytes(row[3]).strip()
                        or u
                    )
                    mapping[u] = name
            except Exception:
                continue
    finally:
        conn.close()
    return mapping


def iter_message_db_paths(decrypted_dir: Path) -> list[Path]:
    """查找已解密目录中的 message_*.db。"""
    candidates: list[Path] = []
    for search_dir in (decrypted_dir, decrypted_dir / "message"):
        if not search_dir.is_dir():
            continue
        for p in search_dir.glob("*.db"):
            ln = p.name.lower()
            if ln in {"session.db", "contact.db", "head_image.db", "message_resource.db", "message_fts.db"}:
                continue
            if re.match(r"^(biz_)?message(_\d+)?\.db$", ln) or "message" in ln:
                candidates.append(p)
    return sorted(set(candidates), key=lambda x: x.name)


def read_incremental_messages(
    decrypted_dir: Path,
    cursors: dict[str, int],
    *,
    init_tail_only: bool = True,
    limit_per_table: int = 100,
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """从已解密目录增量读取新收到的消息（支持 Msg_<md5> 与 Name2Id）。

    cursors 键格式为 ``"{db_name}:{table_name}" -> max_local_id``。
    当 init_tail_only=True 且某个表首次出现时，仅把游标对齐到当前最新 local_id，避免历史全量灌入。
    """
    contact_map = load_contact_display_map(decrypted_dir)
    new_messages: list[dict[str, Any]] = []
    next_cursors = dict(cursors)

    for db_path in iter_message_db_paths(decrypted_dir):
        conn = sqlite3.connect(str(db_path))
        conn.text_factory = bytes
        try:
            tables = [
                _decode_bytes(r[0])
                for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
                if r and r[0]
            ]
            has_name2id = any(t.lower() == "name2id" for t in tables)
            msg_tables = [
                t for t in tables
                if re.match(r"^(msg|chat)_[0-9a-fA-F]+$", t, flags=re.IGNORECASE) or t.lower() == "message"
            ]
            for tn in msg_tables:
                cursor_key = f"{db_path.name}:{tn}"
                prev_id = next_cursors.get(cursor_key)
                if prev_id is None and init_tail_only:
                    try:
                        r_max = conn.execute(f'SELECT COALESCE(MAX(local_id), 0) FROM "{tn}"').fetchone()
                        next_cursors[cursor_key] = int(r_max[0] or 0) if r_max else 0
                    except Exception:
                        next_cursors[cursor_key] = 0
                    continue

                since_id = int(prev_id or 0)
                if has_name2id:
                    sql = (
                        f'SELECT m.local_id, m.local_type, m.message_content, m.compress_content, '
                        f'm.create_time, n.user_name '
                        f'FROM "{tn}" m LEFT JOIN Name2Id n ON m.real_sender_id = n.rowid '
                        f'WHERE m.local_id > ? ORDER BY m.local_id ASC LIMIT ?'
                    )
                else:
                    sql = (
                        f'SELECT local_id, local_type, message_content, compress_content, '
                        f'create_time, "" '
                        f'FROM "{tn}" WHERE local_id > ? ORDER BY local_id ASC LIMIT ?'
                    )
                try:
                    rows = conn.execute(sql, (since_id, limit_per_table)).fetchall()
                except Exception:
                    continue

                for r in rows:
                    local_id = int(r[0] or 0)
                    local_type = int(r[1] or 1)
                    text = decode_message_content(r[3], r[2])
                    sender_id = _decode_bytes(r[5]).strip()
                    create_ts = int(r[4] or 0)
                    if local_id > next_cursors.get(cursor_key, 0):
                        next_cursors[cursor_key] = local_id

                    # 群聊消息常见前缀 "wxid_xxx:\n实际内容"
                    if ":\n" in text and not text.startswith("<"):
                        prefix, rest = text.split(":\n", 1)
                        if prefix.strip() and len(prefix.strip()) < 64:
                            sender_id = sender_id or prefix.strip()
                            text = rest.strip()

                    if not text or local_type not in (1, 49, 0):
                        # 只读取有可读文本的消息（文本/引用/应用文本）
                        if not text:
                            continue

                    display_sender = contact_map.get(sender_id, sender_id or "微信联系人")
                    new_messages.append(
                        {
                            "external_key": f"wx:{db_path.name}:{tn}:{local_id}",
                            "conversation": tn,
                            "sender": display_sender,
                            "sender_id": sender_id,
                            "channel": "微信",
                            "content": text,
                            "create_time": create_ts,
                            "source": f"微信实时库 · {db_path.name}",
                        }
                    )
        finally:
            conn.close()

    return new_messages, next_cursors
