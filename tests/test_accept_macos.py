"""验证客户包验收器自身的解压检查及业务断言，在隔离目录中运行。"""
from __future__ import annotations

import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch
import zipfile

from tools import accept_macos as qa


class PackageChecks(unittest.TestCase):
    def setUp(self):
        base = qa.ROOT / ".local-check"
        base.mkdir(exist_ok=True)
        tmp = tempfile.TemporaryDirectory(prefix="验收脚本 测试 ", dir=base)
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.archive = self.base / "模拟压缩包.zip"

    def extract(self, entries):
        with zipfile.ZipFile(self.archive, mode="w") as outfile:
            for name, mode, body in entries:
                item = zipfile.ZipInfo(name)
                item.external_attr = mode << 16
                outfile.writestr(item, body)
        return qa.extract(self.archive, self.base / "解压")

    def test_exec_bit_and_encoding(self):
        source = self.extract([("工作台/安装.command", 0o100755, "#!/bin/bash\ntrue\n"),
                               ("工作台/说明.md", 0o100644, "测试中文路径")])
        self.assertEqual((source / "说明.md").read_text(encoding="utf-8"), "测试中文路径")
        self.assertTrue(os.access(source / "安装.command", os.X_OK))

    def test_reject_bad_entries(self):
        for path, mode, raw in [
            ("工作台/../错误", 0o100644, b""), ("工作台/data/knowledge.json", 0o100644, b"{}"),
            ("工作台/安装.command", 0o100644, b"#!/bin/bash\ntrue\n"),
            ("工作台/安装.sh", 0o100755, b"#!/bin/bash\r\ntrue\r\n"),
            ("工作台/软链接", stat.S_IFLNK | 0o777, b"data"), ("工作台/core/wx/file.py", 0o100644, b""),
        ]:
            with self.subTest(path=path), self.assertRaises(RuntimeError):
                self.extract([(path, mode, raw)])
        with self.assertRaises(RuntimeError):
            self.extract([("工作台/文件.md", 0o100644, ""), ("工作台/文件.MD", 0o100644, "")])
        self.assertFalse((self.base / "解压/错误").exists())

    def test_system_extraction_is_read_only_and_checks_hidden_paths(self):
        source = self.extract([("工作台/安装.command", 0o100755, "#!/bin/bash\ntrue\n"),
                               ("工作台/.配置/登记.json", 0o100644, "{}")])
        copy = self.base / "系统解压"
        shutil.copytree(source, copy)
        (copy / ".DS_Store").write_bytes(b"Finder")
        qa.check_system_copy(source, copy)
        hidden = copy / ".配置/登记.json"
        hidden.write_bytes(b"[]")
        with self.assertRaisesRegex(RuntimeError, "内容不同"):
            qa.check_system_copy(source, copy)
        self.assertEqual(hidden.read_bytes(), b"[]")
        hidden.unlink()
        with self.assertRaisesRegex(RuntimeError, "文件缺失"):
            qa.check_system_copy(source, copy)
        self.assertEqual((copy / ".DS_Store").read_bytes(), b"Finder")
        if os.name == "posix":
            hidden.symlink_to(source / ".配置/登记.json")
            with self.assertRaisesRegex(RuntimeError, "出现链接"):
                qa.check_system_copy(source, copy)
            hidden.unlink()
        hidden.write_bytes(b"{}")
        # Windows 的挂载目录在 Linux 下也可能忽略执行位，模拟系统拒绝执行的结果。
        with patch.object(qa.os, "access", return_value=False) as access:
            with self.assertRaisesRegex(RuntimeError, "脚本不可执行"):
                qa.check_system_copy(source, copy)
            access.assert_called_once_with(copy / "安装.command", os.X_OK)

    def test_exercise_local_customer_service(self):
        # 先在当前核心上执行同一套业务断言，便于在 Windows 上发现验收器与接口的差异。
        sample = qa.Acceptance(qa.ROOT, self.base / "独立 用户", "accept-test", None)
        env = dict(os.environ, BOSS_STATION_DATA=str(sample.data), BOSS_STATION_BUILD=sample.build,
                   BOSS_STATION_LOCAL="1", WORKBUDDY_CONFIG_DIR=str(sample.wb))
        executable = [sys.executable, "-I", "-B", "-X", "utf8"]
        server = subprocess.Popen([*executable, str(qa.ROOT / "core/desktop.py"), "--port", "49914"],
                                  env=env, cwd=sample.home)
        try:
            for _ in range(150):
                if sample.control.exists() or server.poll() is not None:
                    break
                time.sleep(0.05)
            self.assertTrue(sample.control.is_file(), "隔离本机服务没有成功启动")
            sample.port = qa.read_json(sample.control)["port"]

            def call(*args, ok=True):
                p = subprocess.run([*executable, str(qa.ROOT / "core/cli.py"), *args], env=env, cwd=sample.home,
                                   capture_output=True, encoding="utf-8", timeout=20)
                self.assertEqual(p.returncode == 0, ok, (args, p.stdout, p.stderr))
                return json.loads(p.stdout)

            sample.call = call
            sample.exercise()
            sample.stop()
            self.assertEqual(server.wait(timeout=10), 0)
        finally:
            if server.poll() is None:
                server.terminate()
                server.wait(timeout=10)


if __name__ == "__main__":
    unittest.main()
