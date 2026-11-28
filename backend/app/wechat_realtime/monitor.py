"""微信 4.x 后台只读实时监听服务（整合 db_detector + cipher_decrypt + message_reader）。"""
from __future__ import annotations

import tempfile
import threading
import time
from pathlib import Path
from typing import Any, Callable

from .cipher_decrypt import decrypt_file_with_wal, validate_realtime_database_key
from .db_detector import scan_db_storage_mtime_ns
from .message_reader import iter_message_db_paths, read_incremental_messages


class WeChatRealtimeMonitor:
    """单进程后台守护监听：检测源库变化 → 增量 WAL+AES 解密到隔离镜像 → 增量读取新消息。"""

    def __init__(self):
        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        self.running = False
        self.mode = "idle"  # idle | encrypted_db_storage | decrypted_dir
        self.tenant_id: int | None = None
        self.source_dir: str = ""
        self.last_error: str = ""
        self.last_poll_at: float | None = None
        self.last_mtime_ns: int = 0
        self._cursors: dict[str, int] = {}
        self._mirror_dir: Path | None = None
        self._key_hex: str = ""
        self._on_messages: Callable[[int, list[dict[str, Any]]], None] | None = None

    def status(self) -> dict[str, Any]:
        with self._lock:
            return {
                "running": self.running,
                "mode": self.mode,
                "tenant_id": self.tenant_id,
                "source_dir": self.source_dir,
                "last_error": self.last_error,
                "last_poll_at": self.last_poll_at,
                "tracked_tables": len(self._cursors),
            }

    def start_encrypted(
        self,
        *,
        tenant_id: int,
        db_storage_path: str,
        key_hex: str,
        on_messages: Callable[[int, list[dict[str, Any]]], None],
        interval_sec: float = 2.0,
    ) -> dict[str, Any]:
        check = validate_realtime_database_key(db_storage_path, key_hex)
        if not check.get("valid"):
            raise ValueError(f"密钥校验失败（{check.get('reason', 'unknown')}）")

        self.stop()
        mirror = Path(tempfile.mkdtemp(prefix="boss_wx_mirror_"))
        with self._lock:
            self.running = True
            self.mode = "encrypted_db_storage"
            self.tenant_id = tenant_id
            self.source_dir = str(Path(db_storage_path).resolve())
            self._key_hex = key_hex.strip()
            self._mirror_dir = mirror
            self._cursors = {}
            self.last_mtime_ns = 0
            self.last_error = ""
            self._on_messages = on_messages
            self._stop_event.clear()

        # 启动时先同步基线游标（只记录当前末尾，不刷历史消息）
        self._sync_once(init_tail_only=True)
        self._launch_loop(interval_sec)
        return self.status()

    def start_decrypted_dir(
        self,
        *,
        tenant_id: int,
        decrypted_dir: str,
        on_messages: Callable[[int, list[dict[str, Any]]], None],
        interval_sec: float = 2.0,
        init_tail_only: bool = True,
    ) -> dict[str, Any]:
        root = Path(decrypted_dir).expanduser().resolve()
        if not root.is_dir():
            raise ValueError("已解密目录不存在")

        self.stop()
        with self._lock:
            self.running = True
            self.mode = "decrypted_dir"
            self.tenant_id = tenant_id
            self.source_dir = str(root)
            self._key_hex = ""
            self._mirror_dir = root
            self._cursors = {}
            self.last_mtime_ns = 0
            self.last_error = ""
            self._on_messages = on_messages
            self._stop_event.clear()

        self._sync_once(init_tail_only=init_tail_only)
        self._launch_loop(interval_sec)
        return self.status()

    def stop(self) -> dict[str, Any]:
        self._stop_event.set()
        t = self._thread
        if t and t.is_alive():
            t.join(timeout=2.5)
        with self._lock:
            self.running = False
            self.mode = "idle"
            self._thread = None
        return self.status()

    def _launch_loop(self, interval_sec: float):
        def _loop():
            while not self._stop_event.is_set():
                try:
                    self._sync_once(init_tail_only=False)
                except Exception as exc:
                    with self._lock:
                        self.last_error = str(exc)
                self._stop_event.wait(max(0.5, float(interval_sec)))

        self._thread = threading.Thread(target=_loop, daemon=True, name="wechat-realtime-monitor")
        self._thread.start()

    def _sync_once(self, *, init_tail_only: bool):
        with self._lock:
            if not self.running or self.tenant_id is None or self._mirror_dir is None:
                return
            mode = self.mode
            src = Path(self.source_dir)
            mirror = self._mirror_dir
            key_hex = self._key_hex
            tenant_id = self.tenant_id
            cursors = dict(self._cursors)
            cb = self._on_messages
            last_mtime = self.last_mtime_ns

        if mode == "encrypted_db_storage":
            cur_mtime = scan_db_storage_mtime_ns(src)
            if not init_tail_only and cur_mtime and cur_mtime == last_mtime:
                with self._lock:
                    self.last_poll_at = time.time()
                return
            # 仅解密 contact.db 与 message_*.db 到隔离目录
            for sub in (src / "contact" / "contact.db", src / "contact.db"):
                if sub.is_file():
                    decrypt_file_with_wal(sub, mirror / "contact.db", key_hex)
                    break
            for msg_db in iter_message_db_paths(src):
                decrypt_file_with_wal(msg_db, mirror / msg_db.name, key_hex)
            with self._lock:
                self.last_mtime_ns = cur_mtime

        msgs, next_cursors = read_incremental_messages(mirror, cursors, init_tail_only=init_tail_only)
        with self._lock:
            self._cursors = next_cursors
            self.last_poll_at = time.time()
            self.last_error = ""

        if msgs and cb and not init_tail_only:
            cb(tenant_id, msgs)


WECHAT_MONITOR = WeChatRealtimeMonitor()
