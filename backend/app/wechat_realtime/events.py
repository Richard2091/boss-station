"""进程内实时事件总线：监听线程发布，SSE / 长轮询 / MCP 消费。

每条事件带递增 seq；消费者记住最后一个 seq，用 ``wait(after=seq)`` 等新事件，
断线重连时不丢也不重（缓冲区内）。
"""
from __future__ import annotations

import threading
import time
from collections import deque
from typing import Any


class EventBus:
    def __init__(self, maxlen: int = 1000):
        self._buf: deque[dict[str, Any]] = deque(maxlen=maxlen)
        self._cond = threading.Condition()
        self.seq = 0

    def publish(self, kind: str, data: dict[str, Any], *, tenant_id: int | None = None) -> dict[str, Any]:
        with self._cond:
            self.seq += 1
            ev = {"seq": self.seq, "kind": kind, "tenant_id": tenant_id, "at": time.time(), "data": data}
            self._buf.append(ev)
            self._cond.notify_all()
            return ev

    def since(self, after: int = 0, *, tenant_id: int | None = None, limit: int = 100,
              kinds: set[str] | None = None) -> list[dict[str, Any]]:
        with self._cond:
            items = [e for e in self._buf if e["seq"] > after]
        if tenant_id is not None:
            items = [e for e in items if e["tenant_id"] in (None, tenant_id)]
        if kinds:
            items = [e for e in items if e["kind"] in kinds]
        return items[:limit]

    def wait(self, after: int, timeout: float, *, tenant_id: int | None = None, limit: int = 100,
             kinds: set[str] | None = None) -> list[dict[str, Any]]:
        """阻塞到有比 after 更新的事件或超时（长轮询 / SSE 用，放在线程里调用）。"""
        deadline = time.monotonic() + max(0.0, timeout)
        seen = after
        while True:
            items = self.since(after, tenant_id=tenant_id, limit=limit, kinds=kinds)
            if items:
                return items
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                return []
            with self._cond:
                if self.seq <= seen:  # 没有任何新事件才睡；有新事件但被过滤掉时不空转
                    self._cond.wait(timeout=min(remaining, 5.0))
                seen = self.seq

    def recent(self, n: int = 50, *, tenant_id: int | None = None, kinds: set[str] | None = None):
        items = self.since(0, tenant_id=tenant_id, limit=10**9, kinds=kinds)
        return items[-n:]


EVENT_BUS = EventBus()
