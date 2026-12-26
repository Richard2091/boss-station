from __future__ import annotations

import http.client
import datetime as dt
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from tools.build_macos import files

ROOT = Path(__file__).resolve().parents[1]
WEB_FILES = {destination.removeprefix("web/"): source for source, destination in files().items()
             if destination.startswith("web/")}
WEB_MIME = {".html": "text/html", ".js": "application/javascript", ".css": "text/css",
            ".svg": "image/svg+xml", ".png": "image/png"}


class LocalServer(unittest.TestCase):
    def test_loopback_bind_without_name_resolution(self):
        with patch.dict(os.environ, BOSS_STATION_LOCAL="1"):
            from core.desktop import DesktopServer, Handler

        with patch("socket.getfqdn", side_effect=AssertionError("本机服务不应等待主机名解析")):
            with DesktopServer(("127.0.0.1", 0), Handler) as server:
                self.assertGreater(server.server_port, 0)
                self.assertEqual((server.server_name, server.server_port), server.socket.getsockname())

    def test_checkout_web_routes_for_both_modes(self):
        with patch.dict(os.environ, BOSS_STATION_LOCAL="1"):
            from core import api

        handler = object.__new__(api.Handler)
        handler._send = Mock()
        for local in (True, False):
            with patch.object(api, "LOCAL_ONLY", local), self.subTest(local=local):
                for name, source in {"": "web/index.html", **WEB_FILES}.items():
                    with self.subTest(asset=name or "/"):
                        handler._file("/" + name)
                        if not local and name.startswith("details."):
                            handler._send.assert_called_once_with(404, {"error": "not found"})
                        else:
                            args, kwargs = handler._send.call_args
                            self.assertEqual(args, (200, (ROOT / source).read_bytes()))
                            self.assertEqual(kwargs["ctype"].split(";")[0], WEB_MIME[Path(source).suffix])
                            handler._send.assert_called_once()
                        handler._send.reset_mock()

    def test_bare_install(self):
        with tempfile.TemporaryDirectory(prefix="验收 目录 ") as folder:
            base = Path(folder)
            shutil.copytree(ROOT / "core", base / "core", ignore=shutil.ignore_patterns("wx", "__pycache__", "config.py", "main.py", "legacy*.py", "triage.py"))
            web = base / "web"
            web.mkdir()
            for name, source in WEB_FILES.items():
                shutil.copyfile(ROOT / source, web / name)
            (web / "private.js").write_text("临时夹具，白名单之外", encoding="utf-8")
            env = dict(os.environ, BOSS_STATION_DATA=str(base / "data"), WORKBUDDY_CONFIG_DIR=str(base / "workbuddy"))
            control = base / "data/logs/service.json"
            p = subprocess.Popen([sys.executable, "-I", "-B", "core/desktop.py", "--port", "49753"], cwd=base, env=env)
            try:
                for _ in range(100):
                    if control.exists() or p.poll() is not None:
                        break
                    time.sleep(.05)
                self.assertTrue(control.exists())
                info = json.loads(control.read_text(encoding="utf-8"))

                def call(path, method="GET", status=200, headers=None, mime=None):
                    con = http.client.HTTPConnection("127.0.0.1", info["port"], timeout=5)
                    try:
                        con.request(method, path, headers=headers or {})
                        r = con.getresponse()
                        self.assertEqual(status, r.status, path)
                        self.assertEqual(r.getheader("Cache-Control"), "no-store")
                        if mime:
                            self.assertEqual(r.headers.get_content_type(), mime, path)
                        raw = r.read()
                        return json.loads(raw) if "json" in r.getheader("Content-Type") else raw
                    finally:
                        con.close()
                health = call("/health")
                self.assertTrue(health["local_only"])
                self.assertEqual(health["app"], "boss-station")
                self.assertEqual(health["instance"], info["instance"])
                for name, source in WEB_FILES.items():
                    with self.subTest(asset=name):
                        path = ROOT / source
                        raw = call("/" + name, mime=WEB_MIME[path.suffix])
                        self.assertTrue(raw)
                        self.assertEqual(raw, path.read_bytes())
                self.assertEqual(call("/"), call("/index.html"))
                self.assertNotEqual(call("/"), call("/details.html"))
                for path in ("/private.js", "/desktop/index.html", "/desktop/globe.js", "/%2e%2e/core/api.js"):
                    call(path, status=404)
                for route in ["/api/brief", "/api/team", "/api/intel", "/api/agenda",
                              "/api/metrics", "/api/audit", "/api/proactive", "/api/snapshot", "/api/drafts"]:
                    self.assertTrue(call(route))
                self.assertGreaterEqual(call("/api/overview")["knowledge"]["builtin"], 7)
                self.assertTrue(call("/api/knowledge")["documents"][0]["content"])
                self.assertEqual(call("/api/agenda?date=2026-11-30")["date"], "2026-11-30")
                call("/api/agenda?date=2026-02-30", status=400)
                self.assertEqual(len(call("/api/knowledge?offset=1&limit=2")["documents"]), 2)
                call("/api/knowledge?offset=abc", status=400)
                self.assertEqual(call("/api/drafts?status=all")["drafts"], [])
                self.assertEqual(call("/api/feed"), {"items": []})
                call("/api/feed", "POST", 405)
                active = {"id": "f-0001", "source": "模拟", "title": "接待", "summary": "核对会场",
                          "priority": "normal", "created_at": "2026-01-02 09:00:00"}
                newer = {**active, "id": "f-0002", "created_at": "2026-01-03 09:00:00"}
                sample = {"feed": [{**newer, "status": "active", "extra": "不得返回"},
                                   {**active, "status": "active"},
                                   {**active, "id": "f-0003", "status": "archived"}]}
                (base / "data/state.json").write_text(json.dumps(sample), encoding="utf8")
                self.assertEqual(call("/api/feed"), {"items": [newer, active]})
                self.assertNotIn("wechat", call("/api/overview"))
                call("/api/wechat/status", status=404)
                call("/api/overview", "POST", 405)
                call("/data/state.json", status=404)
                call("/api/overview", headers={"Host": "invalid.example"}, status=403)
                # 故意把唯一的重要待办及最后一天的日程放在旧列表上限之外。
                start = dt.date.today()
                end = start + dt.timedelta(days=6)
                schedule = [{"id": f"s-{n:04d}", "date": str(start if n <= 60 else end),
                             "title": f"安排{n}", "status": "planned"} for n in range(1, 62)]
                todos = [{"id": f"t-{n:04d}", "due": str(start if n <= 20 else end),
                          "title": f"待办{n}", "priority": "high" if n == 21 else "normal"} for n in range(1, 22)]
                source = base / "data/agenda.json"
                raw = json.dumps({"schedule": schedule, "todos": todos})
                source.write_text(raw, encoding="utf-8")
                small = call("/api/overview")["agenda"]
                self.assertEqual((len(small["todos"]), len(small["week"])), (20, 60))
                self.assertEqual(small["week_by_day"][str(end)], 1)
                for url in ("/api/agenda", f"/api/agenda?date={end}&start={start}"):
                    detail = call(url)
                    self.assertEqual(detail["todos_open"], len(detail["todos"]))
                    self.assertEqual(detail["todos"][-1]["priority"], "high")
                    self.assertEqual(detail["week_count"], len(detail["week"]))
                    self.assertEqual(detail["week"], schedule)
                    self.assertEqual(detail["week_start"], str(start))
                self.assertEqual(detail["today"], [schedule[-1]])
                call(f"/api/agenda?date={start}&start={end}", status=400)
                call(f"/api/agenda?date={start}&start={start - dt.timedelta(days=7)}", status=400)
                call("/api/agenda?date=9999-12-31", status=400)
                self.assertEqual(source.read_text(encoding="utf-8"), raw)
                control.unlink()
                self.assertEqual(p.wait(timeout=6), 0)
            finally:
                if p.poll() is None:
                    p.terminate()
                    p.wait(timeout=5)
