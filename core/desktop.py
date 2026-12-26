"""客户版看板服务，独立运行，不加载外部消息通道。"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
from socketserver import TCPServer
import sys
import time
import uuid
from http.server import ThreadingHTTPServer

os.environ["BOSS_STATION_LOCAL"] = "1"
if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    __package__ = "core"

from . import DATA, store
from .api import Handler
from .library import initialize


class DesktopServer(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 32

    def server_bind(self) -> None:
        # 只监听数字回环地址，避免在发布实际端口前等待反向域名解析。
        TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]

    def get_request(self):
        client, address = super().get_request()
        client.settimeout(10)
        return client, address


def main() -> None:
    parser = argparse.ArgumentParser(description="启动本机工作台")
    parser.add_argument("--port", type=int)
    parser.add_argument("--strict-port", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    initialize()
    cfg = store.load_config()
    requested = args.port if args.port is not None else int(cfg["port"])
    if not 1024 <= requested <= 65535:
        raise SystemExit("端口须在 1024 到 65535 之间")
    instance = os.environ.get("BOSS_STATION_INSTANCE") or uuid.uuid4().hex
    os.environ["BOSS_STATION_INSTANCE"] = instance
    control = DATA / "logs" / "service.json"
    with store.transaction():
        try:
            httpd = DesktopServer(("127.0.0.1", requested), Handler)
        except OSError:
            if args.strict_port:
                raise
            httpd = DesktopServer(("127.0.0.1", 0), Handler)
        port = httpd.server_port
        cfg = store.load_config()
        if cfg.get("port") != port:
            cfg["port"] = port
            store.save_config(cfg)
        store._write_atomic(control, {"port": port, "instance": instance, "started_at": time.time()})

    def is_current() -> bool:
        try:
            return json.loads(control.read_text("utf-8")).get("instance") == instance
        except (OSError, ValueError):
            return False

    try:
        httpd.timeout = 0.5
        while is_current():
            httpd.handle_request()
    finally:
        httpd.server_close()
        with store.transaction():
            if is_current():
                control.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
