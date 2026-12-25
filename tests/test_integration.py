"""客户版技能与专家登记。所有写入仅在项目内临时测试目录。"""
import importlib.util
import json
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "packaging" / "macos"
SPEC = importlib.util.spec_from_file_location("macos_integration", SOURCE / "integration.py")
wb = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(wb)


class IntegrationTest(unittest.TestCase):
    def setUp(self):
        checks = ROOT / ".local-check"
        checks.mkdir(exist_ok=True)
        temp = tempfile.TemporaryDirectory(prefix="工作助手 测试 ", dir=checks)
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.home = self.root / "独立 工作助手"
        self.cli = self.root / "董事长's 应用 $本机" / "工作台"
        self.cli.parent.mkdir()
        self.cli.write_text("", encoding="utf-8")
        self.market = self.home / wb.MANIFEST
        self.expert = self.home / wb.EXPERT_DIR
        self.addCleanup(wb._last.pop, self.home, None)

    def prepare_market(self):
        self.market.parent.mkdir(parents=True, exist_ok=True)
        data = {"name": "my-experts", "plugins": [{"name": "其他", "source": "source", "extra": True}],
                "preferences": {"语言": "中文"}}
        self.market.write_text(json.dumps(data), encoding="utf-8-sig")
        return data

    def read_market(self):
        return json.loads(self.market.read_bytes())

    def install(self):
        return wb.install(SOURCE, self.home, self.cli)

    def check(self):
        return wb.verify(SOURCE, self.home, self.cli)

    def test_fresh_install_and_reinstall(self):
        old = self.prepare_market()
        installed = self.install()
        self.assertTrue(installed["ok"], installed)
        self.assertTrue(installed["changed"])
        self.assertTrue(installed["expert"])
        self.assertFalse(installed["warnings"])
        self.assertCountEqual(wb.SKILLS, installed["skills"])
        self.assertEqual(len(list(self.home.glob("skills/*/SKILL.md"))), 9)
        self.assertEqual(len(list(self.expert.glob("avatars/*.png"))), 12)
        self.assertEqual(len(list(self.expert.glob("agents/*.md"))), 11)
        for file in self.home.rglob("*.md"):
            content = file.read_text(encoding="utf-8")
            self.assertTrue(content.startswith("---\nname: "))
            self.assertIn(shlex.quote(str(self.cli)), content)
            self.assertNotIn(b"\r", file.read_bytes())
            for word in ("__BOSS_", "cd /d", "python core/", "微信", "SendMessage", "TeamCreate"):
                self.assertNotIn(word, content)
        manifest = json.loads((self.expert / wb.PLUGIN).read_bytes())
        self.assertEqual({m["id"] for m in manifest["members"]}, set(wb.MEMBERS))
        for rel in manifest["agents"] + [m["avatar"] for m in manifest["members"]]:
            self.assertTrue((self.expert / rel).is_file())
        self.assertEqual(self.read_market()["plugins"][1]["name"], wb.EXPERT)
        self.assertEqual(self.read_market()["plugins"][1]["version"], manifest["version"])
        self.assertFalse(self.check()["warnings"])
        original = self.market.read_bytes()
        self.assertFalse(self.install()["changed"])
        self.assertEqual(self.market.read_bytes(), original)
        self.assertTrue(wb.uninstall(self.home)["ok"])
        self.assertFalse(self.expert.exists())
        self.assertEqual(self.read_market(), old)
        self.assertEqual(list(self.home.glob("skills/*")), [])
        self.assertFalse(wb.uninstall(self.home)["changed"])

    def test_empty_home_and_first_install_rollback(self):
        self.assertFalse(self.check()["ok"])
        self.assertFalse(self.home.exists())
        self.assertTrue(self.install()["changed"])
        self.assertTrue(self.check()["ok"])
        self.assertTrue(wb.rollback(self.home)["ok"])
        self.assertFalse(self.market.exists())
        self.assertFalse(self.expert.exists())
        self.assertEqual(list(self.home.glob("skills/*")), [])
        self.assertFalse(wb.rollback(self.home)["changed"])

    def test_expert_card_matches_workbuddy_and_dashboard(self):
        """工作助手按 name 读成员名，工作台现有看板仍使用 displayName。"""
        self.assertTrue(self.install()["expert"])
        meta = json.loads((self.expert / wb.PLUGIN).read_bytes())
        self.assertEqual(meta["expertType"], "team")
        self.assertEqual(meta["plugin"], meta["name"])
        self.assertEqual(meta["profession"], meta["displayName"])
        self.assertTrue(40 <= len(meta["displayDescription"]["zh"]) <= 50)
        self.assertEqual(len(meta["tags"]), 3)
        self.assertEqual(len(meta["quickPrompts"]), 3)
        self.assertEqual(meta["quickPrompts"][0], meta["defaultInitPrompt"])
        self.assertEqual(meta["teamInfo"]["leadAgent"], meta["agentName"])
        self.assertEqual(meta["teamInfo"]["memberAgents"], list(wb.MEMBERS[1:]))
        self.assertEqual(meta["agents"], [f"./agents/{name}.md" for name in wb.MEMBERS])
        for member in meta["members"]:
            with self.subTest(member=member["id"]):
                self.assertEqual(member["name"], member["displayName"])
                self.assertEqual(member["role"], "lead" if member["id"] == meta["agentName"] else "member")
                profile = (self.expert / "agents" / (member["id"] + ".md")).read_text("utf-8")
                self.assertIn(f'# {member["name"]["zh"]} · {member["profession"]["zh"]}', profile)
                for lang in ("zh", "en"):
                    self.assertTrue(member["name"][lang].strip())
                    self.assertTrue(member["profession"][lang].strip())
        for avatar in [meta["avatar"], *(member["avatar"] for member in meta["members"])]:
            with self.subTest(avatar=avatar):
                png = (self.expert / avatar).read_bytes()
                self.assertEqual(png[:8], b"\x89PNG\r\n\x1a\n")
                self.assertEqual([int.from_bytes(png[i:i + 4], "big") for i in (16, 20)], [512, 512])
                self.assertLessEqual(len(png), 500_000)

    def test_install_guide_first_session_without_loaded_skills(self):
        """从随包说明提取首轮查询，在隔离资料中用真实命令行验证，不依赖已加载技能。"""
        guide = (SOURCE / "发给WorkBuddy安装.md").read_text("utf-8")
        self.assertIn('/bin/bash ./安装老板工作台.command --yes', guide)
        self.assertIn('station="$HOME/Library/Application Support/老板工作台/工作台"', guide)
        queries = [shlex.split(line)[1:] for line in guide.splitlines() if line.startswith('"$station" ')]
        self.assertEqual(queries, [["knowledge", "list", "--category", "使用指南"], ["brief", "--kind", "morning"]])
        data = self.root / "首次使用"
        env = dict(os.environ, BOSS_STATION_LOCAL="1", BOSS_STATION_DATA=str(data),
                   WORKBUDDY_CONFIG_DIR=str(self.home))

        def invoke(args):
            raw = subprocess.check_output([sys.executable, "-I", "-B", "-X", "utf8", str(ROOT / "core/cli.py"), *args],
                                          env=env, timeout=30)
            return json.loads(raw)

        initialized = invoke(["init-templates"])
        original = {path: path.read_bytes() for path in data.glob("*.json")}
        guides, brief = [invoke(args) for args in queries]
        self.assertEqual(guides["count"], initialized["guides"])
        self.assertTrue(any(doc["id"] == "guide-start" and doc["builtin"] for doc in guides["documents"]))
        self.assertEqual(brief["kind"], "morning")
        self.assertFalse(brief["data_ready"])
        self.assertFalse(brief["agenda"]["schedule"])
        self.assertFalse(brief["pending_drafts"])
        self.assertEqual(original, {path: path.read_bytes() for path in data.glob("*.json")})
        self.assertFalse(self.home.exists())

    def test_all_documented_commands_use_the_local_parser(self):
        """从真实模板读命令，验证路径引用和参数契约。只解析，不执行文档中的写操作。"""
        payload = wb._source(SOURCE, self.cli)
        commands = []
        for files in payload.values():
            for filename, data in files.items():
                if not filename.endswith(".md"):
                    continue
                for line in data.decode().splitlines():
                    if not line.startswith(shlex.quote(str(self.cli))):
                        continue
                    command, *args = shlex.split(line)
                    self.assertEqual(command, str(self.cli))
                    commands.append([{"{实际天数}": "7", "{数值}": "1.25"}.get(k, k) for k in args])
        self.assertGreaterEqual(len(commands), 75)
        env = dict(os.environ, BOSS_STATION_LOCAL="1", BOSS_STATION_DATA=str(self.root / "临时资料"))
        parser = ("import sys, json; sys.path.insert(0, sys.argv[1]); from core.cli import build_parser; "
                  "p = build_parser(); assert all(p.parse_args(cmd).fn for cmd in json.load(sys.stdin))")
        check = subprocess.run([sys.executable, "-I", "-B", "-X", "utf8", "-c", parser, str(ROOT)],
                               env=env, text=True, encoding="utf-8", input=json.dumps(commands),
                               capture_output=True, timeout=30)
        self.assertEqual(check.returncode, 0, check.stderr)

    def test_team_view_checks_templates_and_registration(self):
        self.assertTrue(self.install()["ok"])
        env = dict(os.environ, BOSS_STATION_LOCAL="1", BOSS_STATION_DATA=str(self.cli.parent / "data"),
                   WORKBUDDY_CONFIG_DIR=str(self.home))

        def team():
            query = "import json, sys; sys.path.insert(0, sys.argv[1]); from core.api import _team; print(json.dumps(_team()))"
            return json.loads(subprocess.check_output([sys.executable, "-I", "-B", "-X", "utf8", "-c", query, str(ROOT)], env=env))

        before = team()
        self.assertTrue(before["installed"])
        self.assertEqual(sum(s["installed"] for s in before["skills"]), len(wb.SKILLS))
        (self.home / "skills/boss-schedule/SKILL.md").write_text("本机另行编辑", encoding="utf-8")
        (self.home / "skills/boss-station" / wb.MARKER).unlink()
        self.market.write_text('{"plugins":[]}', encoding="utf-8")
        after = team()
        self.assertFalse(after["installed"])
        self.assertEqual({s["name"] for s in after["skills"] if not s["installed"]}, {"boss-schedule", "boss-station"})

    def test_keep_unrelated_and_changed_files(self):
        self.prepare_market()
        collision = self.home / "skills" / "boss-morning-brief" / "SKILL.md"
        collision.parent.mkdir(parents=True)
        collision.write_text("已有技能", encoding="utf-8")
        self.expert.parent.mkdir(parents=True)
        self.expert.write_text("同名文件", encoding="utf-8")
        first = self.install()
        self.assertTrue(first["ok"], first)
        self.assertEqual(len(first["warnings"]), 2)
        self.assertNotIn(collision.parent.name, first["skills"])
        self.assertFalse(first["expert"])
        self.assertEqual(self.check()["skills"], first["skills"])
        modified = self.home / "skills" / "boss-schedule" / "SKILL.md"
        added = self.home / "skills" / "boss-station" / "个人说明.md"
        modified.write_text("改过的技能", encoding="utf-8")
        added.write_text("自己的内容", encoding="utf-8")
        result = self.install()
        self.assertEqual(len(result["skills"]), 6)
        self.assertEqual(len(result["warnings"]), 4)
        self.assertTrue(wb.uninstall(self.home)["ok"])
        for file, contents in ((collision, "已有技能"), (self.expert, "同名文件"),
                               (modified, "改过的技能"), (added, "自己的内容")):
            self.assertEqual(file.read_text(encoding="utf-8"), contents)

    def test_upgrade_and_rollback(self):
        self.prepare_market()
        self.assertTrue(self.install()["ok"])
        old = self.market.read_bytes()
        upgrade = self.root / "升级包"
        shutil.copytree(SOURCE / "workbuddy", upgrade / "workbuddy")
        plugin = upgrade / "workbuddy" / "experts" / wb.EXPERT / wb.PLUGIN
        data = json.loads(plugin.read_bytes())
        data["version"] = "9.9.9"
        plugin.write_text(json.dumps(data), encoding="utf-8")
        result = wb.install(upgrade, self.home, self.cli.with_name("另一个入口"))
        self.assertTrue(result["changed"], result)
        self.assertEqual(self.read_market()["plugins"][1]["version"], "9.9.9")
        self.assertFalse(self.check()["ok"])
        self.assertTrue(wb.rollback(self.home)["ok"])
        self.assertEqual(self.market.read_bytes(), old)
        self.assertFalse(self.check()["warnings"])

    def test_registration_failure_rolls_back_all_changes(self):
        self.prepare_market()
        old = self.market.read_bytes()
        apply = wb._apply
        def fail_on_manifest(home, change):
            if change.name == "market":
                raise OSError("测试写入失败")
            return apply(home, change)
        with mock.patch.object(wb, "_apply", side_effect=fail_on_manifest):
            result = self.install()
        self.assertFalse(result["ok"])
        self.assertTrue(result["can_fallback"])
        self.assertFalse(result["changed"])
        self.assertIn("测试写入失败", str(result["warnings"]))
        self.assertEqual(self.market.read_bytes(), old)
        self.assertFalse(self.expert.exists())
        self.assertEqual(list(self.home.glob("skills/*")), [])

    def test_fallback_requires_unchanged_or_fully_restored_files(self):
        apply = wb._apply

        def interrupted(home, change):
            if change.name == wb.SKILLS[1] or change.after is None:
                raise PermissionError("模拟写入和撤销失败")
            apply(home, change)

        with mock.patch.object(wb, "_apply", side_effect=interrupted):
            result = self.install()
        self.assertFalse(result["ok"])
        self.assertFalse(result["can_fallback"])
        self.assertIn("无法回退", str(result["warnings"]))
        self.assertTrue((self.home / "skills" / wb.SKILLS[0]).is_dir())

        def late_failure(home, change):
            apply(home, change)
            raise PermissionError("模拟已写入后清理失败")

        with mock.patch.object(wb, "_apply", side_effect=late_failure):
            result = self.install()
        self.assertFalse(result["ok"])
        self.assertFalse(result["can_fallback"])
        self.assertIn("无法确认", str(result["warnings"]))
        self.assertTrue((self.home / "skills" / wb.SKILLS[1]).is_dir())

    def test_unwritable_configuration_only_allows_install_fallback(self):
        with mock.patch.object(wb, "_apply", side_effect=PermissionError("模拟只读目录")):
            result = self.install()
        self.assertFalse(result["ok"])
        self.assertTrue(result["can_fallback"])
        self.assertFalse(self.home.exists())
        with mock.patch.object(wb, "_apply", side_effect=ValueError("模拟异常")):
            self.assertFalse(self.install()["can_fallback"])
        self.assertTrue(self.install()["ok"])
        with mock.patch.object(wb, "_apply", side_effect=PermissionError("模拟只读目录")):
            result = wb.uninstall(self.home)
        self.assertFalse(result["ok"])
        self.assertFalse(result["can_fallback"])
        self.assertTrue(self.check()["ok"])

    def test_invalid_or_foreign_registration(self):
        self.prepare_market()
        for invalid in (b"{bad-json", b'{"plugins":42}', b'{"plugins":[{"name":"chairman-office"}]}'):
            self.market.write_bytes(invalid)
            result = self.install()
            self.assertTrue(result["ok"], result)
            self.assertFalse(result["expert"])
            self.assertTrue(result["warnings"])
            self.assertFalse(self.expert.exists())
            wb.uninstall(self.home)
            self.assertEqual(self.market.read_bytes(), invalid)

    def test_no_skills_available_does_not_register(self):
        for skill in wb.SKILLS:
            (self.home / "skills" / skill).mkdir(parents=True)
        result = self.install()
        self.assertFalse(result["ok"])
        self.assertTrue(result["can_fallback"])
        self.assertFalse(self.check()["can_fallback"])
        self.assertFalse(wb.install(self.root, self.home, self.cli)["can_fallback"])
        self.assertFalse(self.market.exists())
        self.assertFalse(self.expert.exists())

    def test_symlink_is_not_followed(self):
        self.home.mkdir()
        other = self.root / "其他目录"
        other.mkdir()
        try:
            (self.home / "skills").symlink_to(other, target_is_directory=True)
        except OSError:
            self.skipTest("此系统不支持创建测试链接")
        result = self.install()
        self.assertFalse(result["ok"])
        self.assertTrue(result["can_fallback"])
        self.assertEqual(list(other.iterdir()), [])
        self.assertTrue((self.home / "skills").is_symlink())

    def test_modified_market_is_not_overwritten(self):
        self.assertTrue(self.install()["ok"])
        content = self.read_market()
        content["plugins"][0]["source"] = "./用户另一个同名目录"
        self.market.write_text(json.dumps(content), encoding="utf-8")
        self.assertFalse(self.check()["expert"])
        self.assertFalse(self.install()["expert"])
        self.assertTrue(wb.uninstall(self.home)["warnings"])
        self.assertTrue(self.expert.is_dir())
        self.assertEqual(self.read_market(), content)


if __name__ == "__main__":
    unittest.main()
