"""使用独立的类 Unix 测试目录，不调用真实桌面、登录项或助手。"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import plistlib
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
MAC = ROOT / 'packaging' / 'macos'


@unittest.skipUnless(sys.platform.startswith('linux'), '在隔离的 Linux 目录模拟安装流程')
class ManagerTests(unittest.TestCase):
    def setUp(self):
        temp = ROOT / '.local-check'
        temp.mkdir(exist_ok=True)
        self.tmp = tempfile.TemporaryDirectory(prefix="安装器自测 ' $ ", dir=temp)
        self.addCleanup(self.tmp.cleanup)
        parent = Path(self.tmp.name)
        self.home = parent / '独立用户'
        self.app = self.home / 'Library/Application Support/老板工作台'
        self.source = parent / '安装 包'
        self.wb = self.home / '助手配置'
        self.control = self.app / 'data/logs/service.json'
        self.env = dict(os.environ, HOME=str(self.home), WORKBUDDY_CONFIG_DIR=str(self.wb))
        self.manager = self.source / 'installer/manager.py'
        self.manager.parent.mkdir(parents=True)
        self.home.mkdir()
        shutil.copyfile(MAC / 'manager.py', self.manager)
        (self.source / 'build.txt').write_text('sdk-test\n', encoding='utf8')
        shutil.copytree(ROOT / 'core', self.source / 'core', ignore=shutil.ignore_patterns('wx', 'main.py', 'config.py', '__pycache__'))
        web = ROOT / 'web'
        if (web / 'desktop/index.html').is_file():
            web = web / 'desktop'
        shutil.copytree(web, self.source / 'web', ignore=shutil.ignore_patterns('desktop'))
        for path in ['workbuddy/skills', 'workbuddy/experts/chairman-office']:
            (self.source / path).mkdir(parents=True)
        (self.source / 'installer/integration.py').write_text('''
def install(source, home, cli):
    return {'ok':True, 'changed':True, 'skills':['测试'], 'expert':True, 'warnings':[]}

def verify(source, home, cli):
    return {'ok':not (home / '模拟异常').exists(), 'skills':['测试'], 'expert':True, 'warnings':[]}

def rollback(home):
    (home / '已回退').touch()
    return {'ok':True, 'warnings':[]}

def uninstall(home):
    return {'ok':True, 'warnings':[]}
''', encoding='utf8')
        self.make_manifest()
        self.addCleanup(self.stop)

    def make_manifest(self):
        files = {p.relative_to(self.source).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
                 for p in self.source.rglob('*') if p.is_file() and p.name != 'manifest.json'}
        version = (ROOT / 'core/__init__.py').read_text('utf8').split('__version__ = "')[1].split('"')[0]
        manifest = {'schema': 1, 'build': 'sdk-test', 'version': version, 'files': files}
        (self.source / 'manifest.json').write_text(json.dumps(manifest), encoding='utf8')

    def stop(self):
        self.control.unlink(missing_ok=True)

    def run_manager(self, action, *options, ok=True):
        p = subprocess.run([sys.executable, '-I', '-B', str(self.manager), action, '--test-python', sys.executable,
                            '--yes', '--no-autostart', '--no-browser', *options], env=self.env, cwd=self.home,
                           encoding='utf8', capture_output=True, timeout=50)
        self.assertEqual(p.returncode == 0, ok, (p.stdout, p.stderr))
        line = next(x for x in p.stdout.splitlines() if x.startswith('BOSS_INSTALL_SUMMARY='))
        result = json.loads(line.split('=', 1)[1])
        self.assertEqual(result['ok'], ok)
        return result

    def test_managed_files(self):
        cli = self.app / '工作台'
        desktop = self.home / 'Desktop/打开老板工作台.command'
        desktop.parent.mkdir()
        desktop.write_bytes(b'USER DATA')
        out = self.run_manager('install', '--no-start', '--port', '48201')
        self.assertTrue(out['warnings'])
        self.assertEqual(desktop.read_bytes(), b'USER DATA')
        self.assertFalse(self.control.exists())
        subprocess.run([str(cli), 'todo', 'add', '--title', '安装器的虚构测试'], env=self.env, check=True, capture_output=True)
        self.run_manager('open')
        self.run_manager('doctor')
        self.run_manager('install', '--port', '48201')
        a = self.run_manager('uninstall')
        self.assertFalse(self.control.exists())
        self.assertFalse(cli.exists())
        self.assertEqual(desktop.read_bytes(), b'USER DATA')
        self.assertIn('安装器的虚构测试', (Path(a['data']) / 'agenda.json').read_text('utf8'))
        self.run_manager('uninstall')

    def test_rollback(self):
        self.wb.mkdir()
        self.run_manager('install', '--port', '48202')
        old = (self.app / 'current').resolve()
        (self.wb / '模拟异常').touch()
        self.run_manager('install', '--port', '48202', ok=False)
        self.assertTrue((self.wb / '已回退').exists())
        self.assertEqual((self.app / 'current').resolve(), old)
        (self.wb / '模拟异常').unlink()
        self.run_manager('doctor')
        self.run_manager('uninstall')

    def test_rollback_bad_homepage(self):
        self.wb.mkdir()
        self.run_manager('install', '--port', '48203')
        old = (self.app / 'current').resolve()
        (self.source / 'web/index.html').write_text('坏页面', encoding='utf8')
        self.make_manifest()
        result = self.run_manager('install', '--port', '48204', ok=False)
        self.assertIn('首页自检', result['error'])
        self.assertTrue((self.wb / '已回退').exists())
        self.assertEqual((self.app / 'current').resolve(), old)
        self.assertEqual(self.run_manager('doctor')['port'], 48203)
        self.run_manager('uninstall')

    def test_source_check_and_release_safety(self):
        self.run_manager('install', '--no-start')
        old = (self.app / 'current').resolve()
        (self.source / 'web/index.html').write_bytes(b'')
        result = self.run_manager('install', '--no-start', ok=False)
        self.assertIn('校验未通过', result['error'])
        self.assertEqual((self.app / 'current').resolve(), old)
        user_file = old / '客户保存的资料.md'
        user_file.write_bytes(b'USER')
        self.assertTrue(self.run_manager('uninstall')['warnings'])
        self.assertEqual(user_file.read_bytes(), b'USER')

    def test_launch_agent(self):
        spec = importlib.util.spec_from_file_location('macos_manager', self.manager)
        manager = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(manager)
        args = mock.Mock(port=49011, test_python=sys.executable)
        out = dict(warnings=[])
        with mock.patch.dict(os.environ, self.env):
            app = manager.Manager(args, out)
        app.logs.mkdir(parents=True)
        app.launchctl = mock.Mock(return_value=True)
        app.await_service = mock.Mock(return_value={'port':49011})
        app.check_service = mock.Mock()
        meta = dict(build='self-test', files={})
        app.start(meta, register=True, port=49011)
        self.assertTrue(meta['autostart'])
        app.launchctl.assert_called_once_with('bootstrap', app.domain, str(app.plist))
        plist = plistlib.loads(app.plist.read_bytes())
        self.assertTrue(plist['RunAtLoad'])
        self.assertEqual(plist['EnvironmentVariables']['BOSS_STATION_DATA'], str(app.data))
        self.assertEqual(plist['ProgramArguments'][-1], str(app.current / 'core/desktop.py'))
        app.meta = meta
        app.native = True
        self.assertTrue(app.detach())
        app.launchctl.assert_called_with('bootout', app.domain, str(app.plist))
        self.assertFalse(app.plist.exists())
        app.launchctl.return_value = False
        meta = dict(build='self-test', files={}, autostart=False)
        with mock.patch.object(manager.sp, 'Popen') as fallback:
            app.start(meta, register=True, port=49011)
            self.assertTrue(fallback.called)
        self.assertFalse(meta['autostart'])
        self.assertTrue(out['warnings'])
        self.assertFalse(app.plist.exists())

    def test_protect_unknown_and_corrupt_files(self):
        self.app.mkdir(parents=True)
        cli = self.app / '工作台'
        cli.write_bytes(b'other cli')
        self.run_manager('install', '--no-start', ok=False)
        self.assertEqual(cli.read_bytes(), b'other cli')
        cli.unlink()
        self.run_manager('install', '--no-start', '--no-workbuddy')
        source = self.app / 'data/state.json'
        source.write_bytes(b'bad file')
        self.run_manager('install', '--no-start', ok=False)
        self.assertEqual(source.read_bytes(), b'bad file')
        self.run_manager('uninstall')


if __name__ == '__main__':
    unittest.main()
