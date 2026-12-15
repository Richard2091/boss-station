"""微信 4.x 后台只读监听服务：增量镜像 + 实时事件 + Hook。

一个后台线程每 0.3 秒 stat 一次源库；有变化时只解密变化的页、只读新消息，然后：
1. 发布到事件总线（SSE / 长轮询 / MCP 实时拿到）；
2. 跑 Hook 规则（关键词、会话、自己发出的消息……→ 推手机 / 研判 / 草稿 / 记日志 / 本机脚本）；
3. 回调 on_messages（后端用它把收到的消息交给 Cole 主动过滤）。

同一个读取器也提供按需查询（会话列表 / 历史 / 搜索），见 ``reader``。
"""
from __future__ import annotations

import shutil
import tempfile
import threading
import time
from pathlib import Path
from typing import Any, Callable

from .cipher_decrypt import validate_realtime_database_key
from .events import EVENT_BUS, EventBus
from .hooks import HookEngine
from .live_reader import WeChatLiveReader

OnMessages = Callable[[int, list[dict[str, Any]]], None]


class WeChatRealtimeMonitor:
    def __init__(self, bus: EventBus | None = None):
        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        self.bus = bus or EVENT_BUS
        self.hooks: HookEngine | None = None
        self.reader: WeChatLiveReader | None = None
        self.running = False
        self.mode = "idle"  # idle | encrypted_db_storage | decrypted_dir
        self.tenant_id: int | None = None
        self.source_dir = ""
        self.interval_sec = 0.3
        self.last_error = ""
        self.last_poll_at: float | None = None
        self.started_at: float | None = None
        self.messages_total = 0
        self.messages_self = 0
        self.last_message_at: float | None = None
        self.last_lag_ms: float | None = None
        self._on_messages: OnMessages | None = None

    def set_hooks(self, engine: HookEngine | None) -> None:
        self.hooks = engine

    def status(self) -> dict[str, Any]:
        with self._lock:
            reader = self.reader
            st = {
                "running": self.running,
                "mode": self.mode,
                "tenant_id": self.tenant_id,
                "source_dir": self.source_dir,
                "interval_ms": int(self.interval_sec * 1000),
                "last_error": self.last_error,
                "last_poll_at": self.last_poll_at,
                "started_at": self.started_at,
                "messages_total": self.messages_total,
                "messages_self": self.messages_self,
                "last_message_at": self.last_message_at,
                "last_lag_ms": self.last_lag_ms,
                "event_seq": self.bus.seq,
                "hooks": len(self.hooks.hooks) if self.hooks else 0,
                "hooks_fired": self.hooks.fired if self.hooks else 0,
            }
        if reader is not None:
            r = reader.stats()
            st.update({
                "account": r["account"],
                "tracked_chats": r["tracked_chats"],
                "tracked_tables": r["tracked_chats"],
                "contacts": r["contacts"],
                "last_sync_ms": r["last_sync_ms"],
                "message_dbs": r["message_dbs"],
            })
        return st

    # ---------- 启停 ----------
    def start_encrypted(self, *, tenant_id: int, db_storage_path: str, key_hex: str,
                        on_messages: OnMessages | None = None, interval_sec: float = 0.3) -> dict[str, Any]:
        check = validate_realtime_database_key(db_storage_path, key_hex)
        if not check.get("valid"):
            raise ValueError(f"密钥校验失败（{check.get('reason', 'unknown')}）")
        return self._start("encrypted_db_storage", tenant_id, db_storage_path, key_hex.strip(), on_messages, interval_sec)

    def start_decrypted_dir(self, *, tenant_id: int, decrypted_dir: str, on_messages: OnMessages | None = None,
                            interval_sec: float = 0.3, init_tail_only: bool = True) -> dict[str, Any]:
        root = Path(decrypted_dir).expanduser().resolve()
        if not root.is_dir():
            raise ValueError("已解密目录不存在")
        del init_tail_only  # 新版始终只推启动之后的新消息；历史用查询接口读
        return self._start("decrypted_dir", tenant_id, str(root), None, on_messages, interval_sec)

    def _start(self, mode, tenant_id, path, key_hex, on_messages, interval_sec) -> dict[str, Any]:
        self.stop()
        mirror = Path(tempfile.mkdtemp(prefix="boss_wx_mirror_"))
        try:
            reader = WeChatLiveReader(path, key_hex, mirror)
            reader.start()  # 首次建镜像（整库解密一次），之后都是增量
        except Exception:
            shutil.rmtree(mirror, ignore_errors=True)
            raise
        with self._lock:
            self.reader = reader
            self.running = True
            self.mode = mode
            self.tenant_id = tenant_id
            self.source_dir = str(Path(path).resolve())
            self.interval_sec = max(0.1, float(interval_sec or 0.3))
            self.last_error = ""
            self.started_at = time.time()
            self.messages_total = self.messages_self = 0
            self._on_messages = on_messages
            self._stop_event.clear()
        self.bus.publish("monitor.started", {"account": reader.account, "mode": mode}, tenant_id=tenant_id)
        self._thread = threading.Thread(target=self._loop, daemon=True, name="wechat-realtime-monitor")
        self._thread.start()
        return self.status()

    def stop(self) -> dict[str, Any]:
        self._stop_event.set()
        t = self._thread
        if t and t.is_alive():
            t.join(timeout=3)
        was_running = self.running
        with self._lock:
            self.running = False
            self.mode = "idle"
            self._thread = None
            reader, self.reader = self.reader, None
        if reader is not None:  # 明文镜像是解密后的聊天记录，停了就删，不留在临时目录
            with reader.lock:
                shutil.rmtree(reader.mirror_dir, ignore_errors=True)
        if was_running:
            self.bus.publish("monitor.stopped", {}, tenant_id=self.tenant_id)
        return self.status()

    # ---------- 循环 ----------
    def _loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                self.poll_once()
            except Exception as exc:  # 单轮失败不退出，下一轮重试
                with self._lock:
                    self.last_error = str(exc)
            self._stop_event.wait(self.interval_sec)

    def poll_once(self) -> list[dict[str, Any]]:
        reader = self.reader
        if reader is None:
            return []
        if self.hooks:
            self.hooks.reload_if_changed()
        msgs = reader.poll()
        now = time.time()
        lag_ms = None
        with self._lock:
            self.last_poll_at = now
            if reader.last_error:
                self.last_error, reader.last_error = reader.last_error, ""
            if msgs:
                self.messages_total += len(msgs)
                self.messages_self += sum(1 for m in msgs if m["is_self"])
                self.last_message_at = now
                # 微信写盘 → 我们解析出消息的耗时（文件 mtime 精确到纳秒；消息自带时间只到秒，不能用）
                changed_at = reader.last_change_at
                self.last_lag_ms = round(max(0.0, now - changed_at) * 1000, 1) if changed_at else None
                lag_ms = self.last_lag_ms
            tenant_id, cb = self.tenant_id, self._on_messages
        # 先交给 Cole 研判落库（同步、毫秒级），再跑 hook：hook 的 proactive 动作能看到已有事项，不会重复建
        verdicts: dict[str, Any] = {}
        if msgs and cb and tenant_id is not None:
            try:
                res = cb(tenant_id, msgs)
                if isinstance(res, dict):
                    verdicts = res
            except Exception as exc:
                with self._lock:
                    self.last_error = f"研判回调失败：{exc}"
        for m in msgs:
            kind = "message.sent" if m["is_self"] else "message.received"
            fired = self.hooks.dispatch(m) if self.hooks else []
            self.bus.publish(kind, {**m, "hooks": fired, "triage": verdicts.get(m["id"]), "lag_ms": lag_ms},
                             tenant_id=tenant_id)
        return msgs


WECHAT_MONITOR = WeChatRealtimeMonitor()
