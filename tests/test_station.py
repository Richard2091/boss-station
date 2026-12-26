"""只在独立临时目录中测试，禁止接触本机业务文件。"""
import concurrent.futures
import datetime as dt
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class Workbench(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="本机 验收 ")
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.data = self.root / "独立的数据"
        self.env = {**os.environ, "BOSS_STATION_DATA": str(self.data), "PYTHONUTF8": "1",
                    "WORKBUDDY_CONFIG_DIR": str(self.root / "工作助手")}
        shutil.copytree(ROOT / "core", self.root / "core", ignore=shutil.ignore_patterns("wx", "__pycache__", "config.py", "main.py", "legacy*.py", "triage.py"))

    def run_cli(self, *args, ok=True):
        p = subprocess.run([sys.executable, "-I", "core/cli.py", *args], cwd=self.root, env=self.env,
                           text=True, encoding="utf-8", capture_output=True, timeout=30)
        if ok is not None:
            self.assertEqual(p.returncode == 0, ok, (args, p.stdout, p.stderr))
        return json.loads(p.stdout)

    def test_feed_lifecycle(self):
        self.assertEqual(self.run_cli("feed", "list"), {"items": []})
        args = ("feed", "add", "--source", "虚构来源", "--title", "接待安排", "--summary")
        self.run_cli(*args, "  ", ok=False)
        one = self.run_cli(*args, " 核对会场 ")["item"]
        two = self.run_cli(*args, "核对行程", "--priority", "high")["item"]
        self.assertEqual((one["id"], one["priority"], one["summary"]), ("f-0001", "normal", "核对会场"))
        self.assertEqual(two["priority"], "high")
        self.assertEqual([r["id"] for r in self.run_cli("feed", "list")["items"]], [two["id"], one["id"]])
        self.run_cli("feed", "archive", "--id", two["id"])
        self.run_cli("feed", "archive", "--id", two["id"], ok=False)
        self.run_cli("feed", "archive", "--id", "f-9999", ok=False)
        self.assertEqual([r["id"] for r in self.run_cli("feed", "list")["items"]], [one["id"]])
        audit = self.run_cli("audit")["audit"]
        self.assertEqual([(r["action"], r["detail"]) for r in audit],
                         [("归档消息摘要", two["id"]), ("收录消息摘要", two["id"]), ("收录消息摘要", one["id"])])
        self.assertEqual(self.run_cli(*args, "核对餐饮")["item"]["id"], "f-0003")

    def test_parallel_feed(self):
        def add(n):
            return self.run_cli("feed", "add", "--source", "模拟", "--title", "测试", "--summary", str(n))

        with concurrent.futures.ThreadPoolExecutor(4) as pool:
            ids = {reply["item"]["id"] for reply in pool.map(add, range(8))}
        self.assertEqual(len(ids), 8)
        self.assertEqual(ids, {r["id"] for r in self.run_cli("feed", "list")["items"]})
        self.assertEqual(ids, {r["detail"] for r in self.run_cli("audit")["audit"]})

    def test_parallel_drafts(self):
        with concurrent.futures.ThreadPoolExecutor(8) as pool:
            rows = list(pool.map(lambda i: self.run_cli("draft", "create", "--target", "测试", "--text", f"保密样本{i}"), range(24)))
            self.assertEqual(len({r["draft"]["id"] for r in rows}), 24)
            decisions = list(pool.map(lambda a: self.run_cli("draft", a, "d-0001", ok=None), ["confirm", "reject"]))
        self.assertEqual(sum(r["ok"] for r in decisions), 1)
        self.assertEqual(len(self.run_cli("draft", "list", "--status", "all")["drafts"]), 24)
        audit = self.run_cli("audit", "--limit", "100")["audit"]
        self.assertEqual(len(audit), 25)
        self.assertNotIn("保密样本", str(audit))

    def test_do_not_overwrite_corrupt_files(self):
        self.data.mkdir()
        path = self.data / "state.json"
        for original in ['{"drafts":', '[]', '{"drafts":123}', '{"schema":999}']:
            path.write_text(original, encoding="utf-8")
            self.run_cli("draft", "create", "--target", "测试", "--text", "样本", ok=False)
            self.assertEqual(original, path.read_text(encoding="utf-8"))

    def test_schedule(self):
        action = self.run_cli("schedule", "add", "--date", "明天", "--time", "9点半", "--end", "10:30", "--title", "商会例会")
        sid = action["item"]["id"]
        second = self.run_cli("schedule", "add", "--date", "明天", "--time", "10:00", "--title", "测试")
        self.assertEqual([sid], second["conflicts_with"])
        for arg in ("--title", "--time"):
            self.run_cli("schedule", "update", sid, arg, "", ok=False)
        self.assertEqual(self.run_cli("brief", "--kind", "evening")["agenda"]["schedule"][0]["title"], "商会例会")
        self.assertEqual(self.run_cli("chamber", "weekly")["upcoming_events"][0]["id"], sid)
        self.run_cli("schedule", "cancel", sid)
        self.assertFalse(self.run_cli("schedule", "list", "--date", "明天")["conflicts"])

    def test_brief_conflicts_match_its_dates(self):
        pairs = []
        for day in ("明天", "今天"):
            first = self.run_cli("schedule", "add", "--title", "例会", "--date", day, "--time", "9:00", "--end", "10:30")
            second = self.run_cli("schedule", "add", "--title", "汇报", "--date", day, "--time", "10:00")
            pairs.append([first["item"]["id"], second["item"]["id"]])
            morning = self.run_cli("brief", "--kind", "morning")["agenda"]
            self.assertEqual(morning["conflicts"], pairs[1:])
            evening = self.run_cli("brief", "--kind", "evening")["agenda"]
            self.assertEqual(evening["conflicts"], pairs[:1])
        self.assertCountEqual(self.run_cli("brief", "--kind", "weekly")["agenda"]["conflicts"], pairs)
        self.run_cli("schedule", "cancel", pairs[1][0])
        self.assertEqual(self.run_cli("brief", "--kind", "morning")["agenda"]["conflicts"], [])

    def test_long_week_and_priority_after_summary_limit(self):
        self.data.mkdir()
        day = dt.date.today()
        later = day + dt.timedelta(days=6)
        schedule = [{"date": str(day), "title": f"会议{n}", "id": f"s-{n:04d}", "status": "planned"}
                    for n in range(1, 61)]
        schedule += [{"date": str(later), "id": f"s-{n}", "time": when, "status": "planned"}
                     for n, when in enumerate(("11:00", "11:30"), 61)]
        todos = [{"id": f"t-{n}", "due": str(day + dt.timedelta(days=1))} for n in range(1, 22)]
        todos.append({"id": "t-22", "priority": "high", "due": str(later)})
        (self.data / "agenda.json").write_text(json.dumps({"schedule": schedule, "todos": todos}), encoding="utf-8")
        weekly = self.run_cli("brief", "--kind", "weekly")["agenda"]
        self.assertEqual(len(weekly["schedule"]), 62)
        self.assertEqual(weekly["conflicts"], [["s-61", "s-62"]])
        self.assertEqual(weekly["todos_open"], 22)
        self.assertEqual(weekly["todos_high"], 1)
        self.assertIn("t-22", [x["id"] for x in weekly["todos"]])
        self.assertIn("t-22", [x["id"] for x in self.run_cli("brief")["agenda"]["todos"]])

    def test_exact_draft_and_todo_lookup(self):
        closed = self.run_cli("draft", "create", "--target", "甲", "--text", "旧稿")["draft"]["id"]
        self.run_cli("draft", "confirm", closed)
        pending = self.run_cli("draft", "create", "--target", "乙", "--text", "新稿")["draft"]["id"]
        done = self.run_cli("todo", "add", "--title", "已处理")["item"]["id"]
        self.run_cli("todo", "done", done)
        todo = self.run_cli("todo", "add", "--title", "待处理")["item"]["id"]
        for command, option, key, old, new, status in (
            ("draft", "--draft-id", "drafts", closed, pending, "pending"),
            ("todo", "--id", "todos", done, todo, "open"),
        ):
            with self.subTest(command=command):
                def ids(*args):
                    return [row["id"] for row in self.run_cli(command, "list", *args)[key]]

                self.assertEqual(ids(), [new])
                self.assertEqual(ids(option, old), [old])
                self.assertEqual(ids(option, old, "--status", status), [])
                self.assertEqual(ids(option, new, "--status", "all"), [new])
                self.assertEqual(ids(old), [old])
                self.assertEqual(ids(option, "不存在"), [])
                self.run_cli(command, "list", option, "", ok=False)
                self.run_cli(command, "list", new, option, old, ok=False)

    def test_exact_schedule_lookup(self):
        today = self.run_cli("schedule", "add", "--date", "今天", "--title", "今日例会")["item"]
        later = (dt.date.today() + dt.timedelta(days=10)).isoformat()
        sid = self.run_cli("schedule", "add", "--date", later, "--title", "下次例会")["item"]["id"]
        self.assertEqual(self.run_cli("schedule", "list")["schedule"], [today])
        self.assertEqual(self.run_cli("schedule", "list", "--id", sid)["schedule"][0]["date"], later)
        self.run_cli("schedule", "cancel", sid)
        for args in [("--id", sid), (sid,), ("--id", sid, "--date", later)]:
            result = self.run_cli("schedule", "list", *args)
            self.assertEqual(result["count"], 1)
            self.assertEqual(result["schedule"][0]["status"], "cancelled")
            self.assertEqual(result["schedule"][0]["id"], sid)
        for args in [("--id", sid, "--date", "今天"), ("--id", sid, "--days", "7"),
                     ("--id", "不存在"), ("--date", later)]:
            self.assertEqual(self.run_cli("schedule", "list", *args)["schedule"], [])
        self.run_cli("schedule", "list", "--id", " ", ok=False)

    def test_evening_brief_completed_today(self):
        today = dt.date.today()
        yesterday = (today - dt.timedelta(days=1)).isoformat()
        tomorrow = (today + dt.timedelta(days=1)).isoformat()
        self.data.mkdir()
        path = self.data / "agenda.json"
        original = json.dumps({
            "schedule": [
                {"id": "s1", "title": "复盘", "date": today.isoformat(), "status": "done", "time": "09:00"},
                {"id": "s2", "title": "取消", "date": today.isoformat(), "status": "cancelled"},
                {"id": "s3", "title": "昨会", "date": yesterday, "status": "done"},
                {"id": "s4", "title": "明会", "date": tomorrow, "status": "planned"},
            ],
            "todos": [
                {"id": "t1", "title": "补交", "due": yesterday, "status": "done", "closed_at": f"{today} 09:00:00"},
                {"id": "t2", "title": "提前", "due": today.isoformat(), "status": "done", "closed_at": f"{yesterday} 18:00:00"},
                {"id": "t3", "title": "放弃", "status": "dropped", "closed_at": f"{today} 10:00:00"},
                {"id": "t4", "title": "未办", "status": "open"},
            ],
        })
        path.write_text(original, encoding="utf-8")
        brief = self.run_cli("brief", "--kind", "evening")["agenda"]
        self.assertEqual([row["id"] for row in brief["schedule"]], ["s4"])
        self.assertEqual([row["id"] for row in brief["todos"]], ["t4"])
        self.assertEqual([row["id"] for row in brief["completed_schedule_today"]], ["s1"])
        self.assertEqual([row["id"] for row in brief["completed_todos_today"]], ["t1"])
        self.assertEqual(brief["completed_todos_today"][0]["closed_at"], f"{today} 09:00:00")
        self.assertEqual(path.read_text(encoding="utf-8"), original)

    def test_knowledge(self):
        self.run_cli("init-templates")
        self.assertTrue((self.data / "knowledge.json").is_file())
        seed = self.run_cli("knowledge")["count"]
        self.assertGreaterEqual(seed, 4)
        args = ("knowledge", "add", "--title", "项目代号", "--text", "蓝鲸项目负责人为小明", "--source", "会议纪要")
        for _ in range(2):
            self.run_cli(*args)
            self.run_cli("init-templates")
        self.assertEqual(self.run_cli("knowledge")["count"], seed + 1)
        self.assertIn("小明", self.run_cli("ask", "--question", "蓝鲸项目负责人是谁？")["answer"])
        self.assertIn("会议纪要", self.run_cli("ask", "--question", "项目代号")["sources"])
        self.run_cli("knowledge", "add", "--title", "空白", "--text", "", ok=False)

    def test_record_knowledge_empty_id(self):
        self.run_cli("init-templates")
        doc = self.run_cli("knowledge", "add", "--title", "授权资料", "--text", "虚构保密正文", "--source", "会议")
        self.assertGreater(self.run_cli("knowledge", "list")["count"], 1)
        self.assertEqual(self.run_cli("knowledge", "list", "--id", doc["id"])["count"], 1)
        self.assertEqual(self.run_cli("knowledge", "list", "--id", "k-9999")["documents"], [])
        for value in ("", "  "):
            with self.subTest(value=value):
                error = self.run_cli("knowledge", "list", "--id", value, ok=False)
                self.assertNotIn("虚构保密正文", str(error))
                self.assertNotIn("documents", error)

    def test_record_knowledge_changes_only(self):
        self.run_cli("init-templates")
        add = ("knowledge", "add", "--title", "敏感样本标题", "--text", "敏感样本正文",
               "--category", "敏感样本分类", "--source", "敏感样本来源")
        self.assertTrue(self.run_cli(*add, "--preview")["preview"])
        self.assertEqual(self.run_cli("audit")["audit"], [])
        ident = self.run_cli(*add)["id"]
        self.assertTrue(self.run_cli(*add)["duplicate"])
        update = ("knowledge", "update", "--id", ident, "--text", "敏感样本修订")
        self.assertTrue(self.run_cli(*update, "--preview")["preview"])
        self.run_cli(*update, "--apply")
        path = self.data / "knowledge.json"
        saved = path.read_bytes()
        self.assertTrue(self.run_cli(*update, "--apply")["unchanged"])
        remove = ("knowledge", "remove", "--id", ident)
        self.assertTrue(self.run_cli(*remove)["preview"])
        self.assertTrue(self.run_cli(*remove, "--preview", "--apply")["preview"])
        self.assertEqual(path.read_bytes(), saved)
        self.run_cli(*remove, "--apply")
        self.run_cli(*remove, "--apply", ok=False)
        audit = self.run_cli("audit")["audit"]
        self.assertEqual([(e["action"], e["detail"]) for e in reversed(audit)],
                         [(action, ident) for action in ("新增公司资料", "更新公司资料", "移除公司资料")])
        self.assertNotIn("敏感样本", str(audit))

    def test_record_intel_and_topics(self):
        batch = self.root / "敏感样本.json"
        rows = [{"title": "敏感样本" + name, "source": "敏感样本来源", "summary": "敏感样本摘要",
                 "why": "敏感样本影响", "url": "https://example.invalid/敏感样本" + name} for name in ("甲", "乙", "甲")]
        batch.write_text(json.dumps(rows), encoding="utf-8")
        command = ("intel", "add", "--file", str(batch), "--kind", "news")
        self.assertEqual(self.run_cli(*command)["added"], 2)
        self.assertEqual(self.run_cli(*command)["added"], 0)
        self.run_cli("intel", "add", "--kind", "news", "--title", "敏感样本未核实", ok=False)
        for _ in range(2):
            self.run_cli("intel", "topics", "--add", "敏感样本关注")
        audit = self.run_cli("audit")["audit"]
        self.assertEqual([e["action"] for e in reversed(audit)], ["录入情报", "调整情报关注清单"])
        self.assertIn("2 条", audit[1]["detail"])
        self.assertNotIn("敏感样本", str(audit))

    def intel_snapshot(self, *, full=False):
        script = ("import json, os, sys; sys.path.insert(0, os.getcwd()); from core import intel; "
                  "print(json.dumps(intel.snapshot(full=True) if sys.argv[1] == 'full' else intel.snapshot()))")
        raw = subprocess.check_output([sys.executable, "-I", "-B", "-X", "utf8", "-c", script,
                                       "full" if full else "compact"], cwd=self.root, env=self.env, timeout=30)
        return json.loads(raw)

    def test_intel_snapshot_full_retains_other_categories(self):
        self.data.mkdir()
        today = dt.date.today()
        older = (today - dt.timedelta(days=8)).isoformat()
        rows = [{"id": f"i-{i:04d}", "kind": "news", "sector": "global", "impact": "mid",
                 "brief_date": str(today), "created_at": f"{today} 09:{i:02d}:00"} for i in range(1, 16)]
        rows.append({"id": "i-0016", "kind": "industry", "sector": "mining", "impact": "low",
                     "brief_date": str(today), "created_at": f"{today} 11:00:00"})
        rows.append({"id": "i-0017", "kind": "industry", "sector": "mining", "impact": "high",
                     "brief_date": older, "created_at": f"{older} 09:00:00", "internal": "不展示"})
        path = self.data / "intel.json"
        path.write_text(json.dumps({"items": rows}), encoding="utf-8")
        before = path.read_bytes()
        compact = self.intel_snapshot()
        self.assertEqual(len(compact["recent"]), 14)
        full = self.intel_snapshot(full=True)
        self.assertEqual(full["total"], 17)
        self.assertEqual([x["id"] for x in full["recent"]],
                         [f"i-{i:04d}" for i in range(15, 0, -1)] + ["i-0016", "i-0017"])
        self.assertEqual([x["id"] for x in full["recent"] if x["kind"] == "industry"], ["i-0016", "i-0017"])
        self.assertNotIn("internal", full["recent"][-1])
        self.assertEqual(full["today_count"], 16)
        self.assertEqual(full["today_by_kind"], {"news": 15, "industry": 1})
        self.assertEqual(full["by_sector_7d"], {"global": 15, "mining": 1})
        self.assertEqual(compact, {**full, "recent": full["recent"][:14]})
        self.assertEqual(path.read_bytes(), before)

    def test_intel_snapshot_uses_all_of_todays_brief(self):
        self.data.mkdir()
        today = dt.date.today()
        old = today - dt.timedelta(days=10)
        rows = [{"id": f"i-{i}", "kind": "industry", "impact": impact, "brief_date": str(today),
                 "created_at": f"{old} 10:0{i}:00"} for i, impact in enumerate(("mid", "high", "low", "high", "mid"))]
        rows.append({"id": "旧日", "kind": "news", "impact": "high", "brief_date": str(old),
                     "created_at": f"{old} 16:00:00"})
        (self.data / "intel.json").write_text(json.dumps({"items": rows}), encoding="utf-8")
        compact = self.intel_snapshot()
        self.assertEqual(compact["today_count"], 5)
        self.assertEqual(compact["today_high"], 2)
        self.assertEqual([x["id"] for x in compact["recent"]], ["i-3", "i-1", "i-4", "i-0", "i-2"])
        self.assertEqual(compact["today_top"], compact["recent"][:4])
        self.assertEqual(self.intel_snapshot(full=True)["today_top"], compact["today_top"])

    def test_intel_snapshot_today_top_not_limited_by_recent(self):
        self.data.mkdir()
        today = dt.date.today()
        tomorrow = today + dt.timedelta(days=1)
        rows = [{"id": f"i-{i}", "kind": "news", "brief_date": str(tomorrow),
                 "created_at": f"{today} 10:{i:02d}:00"} for i in range(15)]
        rows.append({"id": "今日", "title": "今日事件", "kind": "news", "brief_date": str(today), "created_at": f"{today} 09:00:00"})
        (self.data / "intel.json").write_text(json.dumps({"items": rows}), encoding="utf-8")
        compact = self.intel_snapshot()
        self.assertNotIn("今日", [x["id"] for x in compact["recent"]])
        self.assertEqual([x["id"] for x in compact["today_top"]], ["今日"])
        self.assertEqual([x["title"] for x in self.run_cli("brief")["intel"]["top"]], ["今日事件"])

    def test_record_quote_changes_only(self):
        args = ("intel", "quote", "--name", "敏感样本名称", "--source", "敏感样本机构", "--unit", "敏感样本单位",
                "--asof", "2026-01-01", "--url", "https://example.invalid/敏感样本")
        self.run_cli(*args, "--value", "123456.78")
        self.run_cli(*args, "--value", "876543.21")
        path = self.data / "intel.json"
        saved = path.read_bytes()
        self.assertTrue(self.run_cli(*args, "--value", "876543.210")["unchanged"])
        self.assertEqual(path.read_bytes(), saved)
        audit = self.run_cli("audit")["audit"]
        self.assertEqual([e["action"] for e in reversed(audit)], ["新增行情", "更新行情"])
        for private in ("敏感样本", "123456.78", "876543.21"):
            self.assertNotIn(private, str(audit))

    def test_record_quote_retention_boundary(self):
        self.data.mkdir()
        start = dt.date(2025, 1, 1)
        history = [{"date": (start + dt.timedelta(days=i)).isoformat(), "value": 10} for i in range(180)]
        path = self.data / "intel.json"
        path.write_text(json.dumps({"quotes": {"样本": {"unit": "元", "history": history}}}), encoding="utf-8")
        args = ("intel", "quote", "--name", "样本", "--unit", "元", "--source", "公开资料", "--value", "11")
        self.run_cli(*args, "--asof", "2024-12-31", ok=False)
        self.assertEqual(self.run_cli("audit")["audit"], [])
        result = self.run_cli(*args, "--asof", "2026-01-01")
        self.assertEqual(result["points"], 180)
        self.assertTrue(self.run_cli(*args, "--asof", "2026-01-01")["unchanged"])
        self.assertEqual(len(self.run_cli("audit")["audit"]), 1)

    def record_price(self, day, value, pct=None):
        args = ("intel", "quote", "--name", "样本", "--unit", "元", "--source", "公开资料",
                "--asof", f"2026-01-{day:02d}", "--value", str(value))
        if pct is not None:
            args += ("--change-pct", str(pct))
        return self.run_cli(*args)

    def test_quote_backfill_and_price_correction(self):
        self.record_price(1, 100)
        self.assertEqual(self.record_price(5, 120)["point"]["change_pct"], 20)
        self.assertEqual(self.record_price(3, 80)["point"]["change_pct"], -20)
        self.assertEqual(self.run_cli("intel", "quotes")["quotes"][0]["change_pct"], 50)
        self.record_price(3, 90)
        latest = self.run_cli("brief")["intel"]["quotes"][0]
        self.assertEqual(latest["change_pct"], 33.33)
        self.assertEqual(self.run_cli("intel", "quotes")["quotes"][0]["change_pct_source"], "auto")
        self.assertTrue(self.record_price(3, 90)["unchanged"])
        self.assertTrue(self.record_price(5, 120)["unchanged"])
        self.assertEqual(len(self.run_cli("audit")["audit"]), 4)

    def test_quote_recalculates_only_next_price(self):
        self.record_price(1, 40)
        self.record_price(2, 80)
        last = self.record_price(3, 100)["point"]
        self.record_price(1, 50)
        history = json.loads((self.data / "intel.json").read_bytes())["quotes"]["样本"]["history"]
        self.assertEqual([p["change_pct"] for p in history], [None, 60, 25])
        self.assertEqual(history[-1], last)
        self.assertEqual(len(self.run_cli("audit")["audit"]), 4)

    def test_quote_zero_base_and_first_price(self):
        self.assertIsNone(self.record_price(4, 50)["point"]["change_pct"])
        self.record_price(1, 25)
        self.assertEqual(self.run_cli("intel", "quotes")["quotes"][0]["change_pct"], 100)
        self.record_price(1, 0)
        self.assertIsNone(self.run_cli("intel", "quotes")["quotes"][0]["change_pct"])
        self.assertTrue(self.record_price(1, 0)["unchanged"])
        self.assertTrue(self.record_price(4, 50)["unchanged"])
        self.record_price(1, 100)
        self.assertEqual(self.run_cli("intel", "quotes")["quotes"][0]["change_pct"], -50)
        self.assertEqual(len(self.run_cli("audit")["audit"]), 4)

    def test_quote_manual_changes_survive_backfill(self):
        self.record_price(1, 100)
        self.record_price(4, 120)
        # 手工值恰好与自动值相同时，也需要保留用户指定的来源。
        self.record_price(4, 120, 20)
        self.record_price(3, 0)
        self.record_price(4, 130)
        latest = self.run_cli("intel", "quotes")["quotes"][0]
        self.assertEqual(latest["change_pct"], 20)
        self.assertEqual(latest["change_pct_source"], "manual")
        self.assertTrue(self.record_price(4, 130)["unchanged"])
        self.record_price(4, 130, 0)
        self.record_price(3, 90)
        self.assertEqual(self.run_cli("intel", "quotes")["quotes"][0]["change_pct"], 0)
        self.assertTrue(self.record_price(4, 130, 0)["unchanged"])
        self.assertEqual(len(self.run_cli("audit")["audit"]), 7)

    def test_quote_legacy_percent_is_not_inferred(self):
        self.data.mkdir()
        path = self.data / "intel.json"
        history = [{"date": "2026-01-01", "value": 100, "source": "公开资料", "change_pct": None},
                   {"date": "2026-01-04", "value": 110, "source": "公开资料", "change_pct": 10}]
        path.write_text(json.dumps({"quotes": {"样本": {"unit": "元", "history": history}}}), encoding="utf-8")
        saved = path.read_bytes()
        self.assertTrue(self.record_price(4, 110)["unchanged"])
        self.assertEqual(saved, path.read_bytes())
        self.record_price(2, 80)
        latest = self.run_cli("intel", "quotes")["quotes"][0]
        self.assertEqual(latest["change_pct"], 10)
        self.assertEqual(latest["change_pct_source"], "legacy")
        self.assertEqual(self.record_price(4, 112)["point"]["change_pct"], 10)
        self.assertEqual(self.record_price(4, 112, 12)["point"]["change_pct_source"], "manual")
        self.assertEqual(len(self.run_cli("audit")["audit"]), 3)

    def test_record_knowledge_custom_id(self):
        self.data.mkdir()
        ident = "敏感样本旧文件名"
        path = self.data / "knowledge.json"
        path.write_text(json.dumps({"documents": [{"id": ident, "title": "旧资料"}]}), encoding="utf-8")
        self.run_cli("knowledge", "remove", "--id", ident, "--apply")
        audit = self.run_cli("audit")["audit"]
        self.assertEqual(audit[0]["detail"], "1 份")
        self.assertNotIn(ident, str(audit))

    def test_record_corrupt_audit_blocks_writes(self):
        self.run_cli("init-templates")
        (self.data / "state.json").write_text('{"audit": 0}', encoding="utf-8")
        original = {f: f.read_bytes() for f in self.data.glob("*.json")}
        for args in [("knowledge", "add", "--title", "甲", "--text", "内容", "--source", "样本"),
                     ("intel", "add", "--kind", "news", "--title", "乙", "--source", "样本"),
                     ("intel", "quote", "--name", "丙", "--value", "5", "--unit", "元", "--asof", "2026-01-01", "--source", "样本"),
                     ("intel", "topics", "--add", "丁")]:
            with self.subTest(args=args):
                self.run_cli(*args, ok=False)
                self.assertEqual(original, {f: f.read_bytes() for f in self.data.glob("*.json")})

    def test_report(self):
        path = self.root / "模拟报表.csv"
        rows = "指标,数值,单位,期间,口径,来源\n回款,0,万元,2026-11,到账,测试报表\n回款,80,万元,2026-12,到账,测试报表\n"
        path.write_text(rows, encoding="utf-8-sig")
        args = ("metrics", "import", "--file", str(path))
        self.run_cli(*args)
        self.assertTrue(self.run_cli("metrics")["empty"])
        for _ in range(2):
            self.run_cli(*args, "--apply")
        current = self.run_cli("metrics")
        self.assertEqual(len(current["kpis"]), 1)
        self.assertIn("80", self.run_cli("ask", "--question", "回款是多少")["answer"])
        self.assertIn("0万元", self.run_cli("ask", "--question", "2026-11回款")["answer"])
        self.assertEqual(len(current["data_sources"]), 1)
        path.write_text(rows.replace("80", "NaN"), encoding="utf-8")
        self.run_cli(*args, "--apply", ok=False)
        self.assertEqual(current, self.run_cli("metrics"))

    def test_intel(self):
        args = ("intel", "quote", "--name", "测试品", "--source", "样本", "--asof", "2026-01-01")
        self.run_cli(*args, "--value", "nan", "--unit", "元", ok=False)
        self.run_cli(*args, "--value", "1", ok=False)
        self.run_cli(*args, "--value", "1", "--unit", "元")
        self.run_cli(*args, "--value", "2", "--unit", "美元", ok=False)
        self.assertEqual(self.run_cli("intel", "quotes")["quotes"][0]["value"], 1)


if __name__ == "__main__":
    unittest.main()
