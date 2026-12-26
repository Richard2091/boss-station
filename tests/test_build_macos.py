"""客户包构建回归。只用内存中的版本库快照和隔离的虚构运行环境，不联网。"""
from __future__ import annotations

import hashlib
import io
import json
from pathlib import Path
import stat
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch
import zipfile

from tools import build_macos as build


def sha(data):
    return hashlib.sha256(data).hexdigest()


def git_archive(entries):
    """生成与版本库归档相同的普通文件或符号链接，不读实际工作树。"""
    stream = io.BytesIO()
    with tarfile.open(fileobj=stream, mode="w") as out:
        for source, content in entries.items():
            info = tarfile.TarInfo(source)
            if content is None:
                info.type = tarfile.SYMTYPE
                info.linkname = "../data/state.json"
                out.addfile(info)
            else:
                info.size = len(content)
                out.addfile(info, io.BytesIO(content))
    return stream.getvalue()


class MacBuild(unittest.TestCase):
    def setUp(self):
        scratch = build.ROOT / ".local-check"
        scratch.mkdir(exist_ok=True)
        temp = tempfile.TemporaryDirectory(dir=scratch, prefix="打包 验收 ")
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        # 任何真实网络访问都是测试错误，包括缓存缺失的场景。
        network = patch.object(build, "urlopen", side_effect=AssertionError("测试禁止访问网络"))
        self.network = network.start()
        self.addCleanup(network.stop)

    def test_static_allowlist(self):
        mapping = build.files()
        core = {"__init__", "agenda", "api", "chamber", "cli", "desktop", "intel", "library", "store"}
        main = {"index.html", "app.js", "styles.css"}
        shared = {"earth.js", "globe.js", "mark.svg", "atmosphere.js", "instruments.js", "trends.css",
                  "trends.js", "advisors.png", "cockpit.js", "cockpit.css", "frames.css", "messages.css", "results.css", "photons.png"}
        expected = {f"core/{name}.py": f"core/{name}.py" for name in core}
        expected.update({f"web/{name}": f"web/{name}" for name in main})
        expected.update({f"web/desktop/{name}": f"web/{name}" for name in shared})
        expected.update({"web/desktop/index.html": "web/details.html", "web/desktop/app.js": "web/details.js",
                         "web/desktop/styles.css": "web/details.css"})
        for name in ("manager.py", "integration.py", "bootstrap.sh"):
            expected["packaging/macos/" + name] = "installer/" + name
        other = {"安装老板工作台.command", "卸载老板工作台.command", "打开老板工作台.command",
                 "发给WorkBuddy安装.md", "第三方组件说明.txt"}
        skills = {"boss-station", "boss-knowledge", "boss-draft-confirm", "boss-intel-brief",
                  "boss-investment-memo", "boss-morning-brief", "boss-schedule",
                  "chamber-trilingual-speech", "chamber-weekly-digest"}
        other.update(f"workbuddy/skills/{name}/SKILL.md" for name in skills)
        group = "workbuddy/experts/chairman-office/"
        other.update(group + name for name in (".codebuddy-plugin/plugin.json", "settings.json", "avatars/team.png"))
        # 专家清单与插件元数据分别独立维护，防止漏装成员或多带私人目录。
        plugin = build.ROOT / "packaging/macos" / group / ".codebuddy-plugin/plugin.json"
        people = {item["id"] for item in json.loads(plugin.read_text("utf-8"))["members"]}
        self.assertEqual(len(people), 11)
        for person in people:
            self.assertRegex(person, "^[a-z0-9-]+$")
            other.update((group + f"agents/{person}.md", group + f"avatars/{person}.png"))
        licenses = {name for name in mapping.values() if name.startswith("licenses/")}
        self.assertEqual(len(licenses), 24)
        self.assertIn("licenses/LICENSE.cpython.txt", licenses)
        for name in licenses:
            self.assertRegex(name, r"^licenses/LICENSE\.[a-zA-Z0-9-]+\.txt$")
        expected.update({"packaging/macos/" + name: name for name in other | licenses})
        self.assertEqual(mapping, expected)
        self.assertEqual(len(mapping), len({path.casefold() for path in mapping.values()}))
        for name in mapping:
            self.assertTrue((build.ROOT / name).is_file(), name)

    def test_archive_only_requests_listed_files_and_checks_real_scripts(self):
        mapping = build.files()
        scripts = {k for k, v in mapping.items() if v.endswith((".sh", ".command"))}
        self.assertEqual(len(scripts), 4)
        contents = {name: (build.ROOT / name).read_bytes() if name in scripts else b"snapshot" for name in mapping}
        contents["web/index.html"] = b"overview snapshot"
        contents["web/desktop/index.html"] = b"details snapshot"
        with patch.object(build, "git", return_value=git_archive(contents)) as git:
            result = build.committed_files("abc1234")
            git.assert_called_once_with("archive", "--format=tar", "abc1234", "--", *mapping)
        self.assertEqual(set(result), set(mapping.values()))
        self.assertEqual(result["web/index.html"], b"overview snapshot")
        self.assertEqual(result["web/details.html"], b"details snapshot")
        for item in scripts:
            script = result[mapping[item]]
            self.assertTrue(script.startswith(b"#!/bin/bash\n"), item)
            self.assertNotIn(b"\r", script, item)
        for _, checksum in build.RUNTIMES.values():
            self.assertIn(checksum.encode(), result["installer/bootstrap.sh"])

    def test_archive_uses_lf_regardless_of_global_git_configuration(self):
        with patch.object(build.subprocess, "check_output", return_value=b"tar") as run:
            self.assertEqual(build.git("archive", "--format=tar", "HEAD"), b"tar")
        run.assert_called_once_with(["git", "-c", "core.autocrlf=false", "-c", "core.eol=lf",
                                     "archive", "--format=tar", "HEAD"], cwd=build.ROOT)

    def test_reject_private_legacy_missing_link_and_invalid_shell(self):
        index = {"private-free/bootstrap.sh": "installer/bootstrap.sh", "core/cli.py": "core/cli.py"}
        valid = {"private-free/bootstrap.sh": b"#!/bin/bash\ntrue\n", "core/cli.py": b"snapshot"}
        cases = [{**valid, name: b"forbidden"} for name in (
            "data/knowledge.json", ".env", "core/wx/example.py", "core/legacy_cli.py",
            "workbuddy/skills/boss-wechat-lookup/SKILL.md", "web/private.js", "installer/core_setup_helper.py",
        )]
        cases.extend([{**valid, "private-free/bootstrap.sh": bad} for bad in (
            b"#!/bin/bash\r\ntrue\r\n", b"#!/bin/bash\ntrue\r\n", b"\xef\xbb\xbf#!/bin/bash\n", b"", None,
        )])
        cases.append({"core/cli.py": b"snapshot"})
        with patch.object(build, "files", return_value=index):
            for i, entries in enumerate(cases):
                with self.subTest(index=i), patch.object(build, "git", return_value=git_archive(entries)):
                    with self.assertRaises(ValueError):
                        build.committed_files("abc1234")

    def test_deterministic_archive_permissions_manifest_and_sidecar(self):
        entry = b"#!/bin/bash\ntrue\n"
        payload = {"安装老板工作台.command": entry, "installer/bootstrap.sh": entry,
                   "web/index.html": "<html>测试</html>".encode(), "runtime/arm64.tar.gz": b"mock",
                   "workbuddy/experts/chairman-office/avatars/team.png": b"image"}
        one = self.folder / "第一份.zip"
        two = self.folder / "二次 构建.zip"
        checksum = build.write_archive(one, payload, "2.7.0", "987abcd")
        other = build.write_archive(two, dict(reversed(list(payload.items()))), "2.7.0", "987abcd")
        self.assertEqual(one.read_bytes(), two.read_bytes())
        self.assertEqual(checksum, other)
        self.assertEqual(checksum, sha(one.read_bytes()))
        for target in (one, two):
            self.assertEqual(target.with_suffix(".zip.sha256").read_bytes(), f"{checksum}  {target.name}\n".encode())
        self.assertNotIn("build.txt", payload)
        prefix = "老板工作台/"
        files = {**payload, "build.txt": b"987abcd\n"}
        with zipfile.ZipFile(one) as z:
            self.assertIsNone(z.testzip())
            self.assertEqual(z.namelist(), sorted(prefix + k for k in set(files) | {"manifest.json"}))
            manifest = json.loads(z.read(prefix + "manifest.json"))
            self.assertEqual(manifest, {"schema": 1, "version": "2.7.0", "build": "987abcd",
                                        "files": {k: sha(v) for k, v in files.items()}})
            for info in z.infolist():
                path = info.filename[len(prefix):]
                self.assertEqual(info.create_system, 3)
                self.assertTrue(info.flag_bits & 0x800, "中文路径缺少 UTF-8 标记")
                mode = info.external_attr >> 16
                self.assertTrue(stat.S_ISREG(mode))
                self.assertEqual(stat.S_IMODE(mode), 0o755 if path.endswith((".sh", ".command")) else 0o644)
                if path in files:
                    self.assertEqual(z.read(info), files[path])
                if path.endswith((".tar.gz", ".png")):
                    self.assertEqual(info.compress_type, zipfile.ZIP_STORED)

    def test_corrupt_or_missing_runtime_never_installed(self):
        for arch in ("arm64", "x86_64"):
            cache = self.folder / arch
            with self.subTest(arch=arch):
                with self.assertRaises(FileNotFoundError):
                    build.runtime(arch, cache, False)
                with patch.object(build, "urlopen", return_value=io.BytesIO(b"incorrect")):
                    with self.assertRaises(ValueError):
                        build.runtime(arch, cache, True)
                self.assertEqual(list(cache.iterdir()), [], "下载失败后仍留下了不完整的缓存")
                machine = build.RUNTIMES[arch][0]
                path = cache / f"cpython-{build.PYTHON}+{build.RELEASE}-{machine}-apple-darwin-install_only_stripped.tar.gz"
                path.write_bytes(b"incorrect")
                with self.assertRaises(ValueError):
                    build.runtime(arch, cache, True)
                self.assertEqual(path.read_bytes(), b"incorrect")
        self.network.assert_not_called()

    def test_trial_keeps_exact_archive_outside_customer_folder(self):
        customer = self.folder / "dist/老板工作台-macOS-2.7.0-abcd123.zip"
        checksum = build.write_archive(customer, {"web/index.html": b"test"}, "2.7.0", "abcd123")
        raw = customer.read_bytes()
        original = build.ROOT

        def source(action, reference):
            self.assertEqual(action, "show")
            self.assertTrue(reference.startswith("abc:tools/"))
            return (original / reference.split(":")[1]).read_bytes().replace(b"\r\n", b"\n")

        with patch.object(build, "ROOT", self.folder), patch.object(build, "git", side_effect=source):
            output = build.write_trial(customer, checksum, "abc")
            first = output.read_bytes()
            self.assertEqual(build.write_trial(customer, checksum, "abc").read_bytes(), first)
            with self.assertRaises(ValueError):
                build.write_trial(customer, "0" * 64, "abc")
            with self.assertRaises(ValueError):
                build.write_trial(customer.with_name('未确认的包.zip'), checksum, "abc")
            self.assertEqual(output.read_bytes(), first)
        self.assertEqual(output.parent, self.folder / ".local-check/试装")
        self.assertEqual(len(list(customer.parent.iterdir())), 2)
        self.assertEqual(customer.read_bytes(), raw)
        with zipfile.ZipFile(output) as z:
            prefix = output.stem + "/"
            self.assertEqual(len(z.infolist()), 4)
            self.assertEqual(z.read(prefix + "客户包/" + customer.name), raw)
            self.assertIn("暂缓发包", z.read(prefix + "试装说明.txt").decode())
            helper = z.read(prefix + "工具/accept_macos.py")
            script = z.read(prefix + "试装自检.command").decode()
            self.assertEqual((z.getinfo(prefix + "试装自检.command").external_attr >> 16) & 0o777, 0o755)
            self.assertTrue(script.startswith("#!/bin/bash\n"))
            self.assertNotIn("\r", script)
            self.assertNotIn("__", script)
            for text in (customer.name, checksum, sha(helper), "--system-copy", *(v[1] for v in build.RUNTIMES.values())):
                self.assertIn(text, script)

    def test_archive_readback_failure_keeps_prior_zip_and_checksum(self):
        target = self.folder / "已有版本.zip"
        old = {target: b"previous", target.with_suffix(".zip.sha256"): b"previous checksum"}
        for path, content in old.items():
            path.write_bytes(content)
        with patch.object(zipfile.ZipFile, "testzip", return_value="损坏的文件"), self.assertRaises(ValueError):
            build.write_archive(target, {"web/index.html": b"new"}, "2.7.0", "abcdef0")
        self.assertEqual({item: item.read_bytes() for item in self.folder.iterdir()}, old)

    def test_mismatched_bootstrap_stops_before_download(self):
        payload = {"core/__init__.py": b'__version__ = "2.7.0"\n', "installer/bootstrap.sh": b"#!/bin/bash\n"}
        with patch.object(build, "ROOT", self.folder), patch.object(build, "git", side_effect=[b"abcdef001", b"abcdef0"]), \
                patch.object(build, "committed_files", return_value=payload), \
                patch.object(sys, "argv", ["build_macos.py", "--download"]):
            with self.assertRaises(RuntimeError):
                build.main()
        self.network.assert_not_called()
        self.assertFalse((self.folder / "dist").exists())

    def test_second_architecture_failure_preserves_previous_package(self):
        runtimes = {name: (chip, sha(name.encode())) for name, (chip, _) in build.RUNTIMES.items()}
        cache = self.folder / ".local-check/runtime"
        cache.mkdir(parents=True)
        for i, (arch, (machine, _)) in enumerate(runtimes.items()):
            path = cache / f"cpython-{build.PYTHON}+{build.RELEASE}-{machine}-apple-darwin-install_only_stripped.tar.gz"
            path.write_bytes(arch.encode() if i == 0 else b"incomplete")
        shell = "\n".join(v[1] for v in runtimes.values()).encode()
        payload = {"core/__init__.py": b'__version__ = "2.7.0"\n', "installer/bootstrap.sh": shell}
        target = self.folder / "dist/老板工作台-macOS-2.7.0-123abcd.zip"
        target.parent.mkdir()
        target.write_bytes(b"previous")
        with patch.object(build, "ROOT", self.folder), patch.object(build, "RUNTIMES", runtimes), \
                patch.object(build, "git", side_effect=[b"123abcd00000\n", b"123abcd\n"]), \
                patch.object(build, "committed_files", return_value=payload), patch.object(sys, "argv", ["build_macos.py"]):
            with self.assertRaises(ValueError):
                build.main()
        self.assertEqual(list(target.parent.iterdir()), [target])
        self.assertEqual(target.read_bytes(), b"previous")
        self.assertIn("runtime/arm64.tar.gz", payload)
        self.assertNotIn("runtime/x86_64.tar.gz", payload)


if __name__ == "__main__":
    unittest.main()
