"""使用独立的类 Unix 测试目录，不调用真实桌面、登录项或助手。"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import plistlib
from pathlib import Path
import shutil
import signal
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
        manifest = {'schema': 1, 'build': (self.source / 'build.txt').read_text('utf8').strip(),
                    'version': version, 'files': files}
        (self.source / 'manifest.json').write_text(json.dumps(manifest), encoding='utf8')

    def stop(self):
        self.control.unlink(missing_ok=True)

    def use_bundled_integration(self):
        shutil.copytree(MAC / 'workbuddy', self.source / 'workbuddy', dirs_exist_ok=True)
        shutil.copyfile(MAC / 'integration.py', self.source / 'installer/integration.py')
        self.make_manifest()

    def run_manager(self, action, *options, ok=True):
        p = subprocess.run([sys.executable, '-I', '-B', str(self.manager), action, '--test-python', sys.executable,
                            '--yes', '--no-autostart', '--no-browser', *options], env=self.env, cwd=self.home,
                           encoding='utf8', capture_output=True, timeout=50)
        self.assertEqual(p.returncode == 0, ok, (p.stdout, p.stderr))
        line = next(x for x in p.stdout.splitlines() if x.startswith('BOSS_INSTALL_SUMMARY='))
        result = json.loads(line.split('=', 1)[1])
        self.assertEqual(result['ok'], ok)
        return result

    def interrupt_install(self, signum, *, stage='正在配置工作助手', port=48209):
        # 在独立子进程中精确等待安装阶段，避免以固定延时猜测进度。
        cmd = [sys.executable, '-I', '-B', str(self.manager), 'install', '--test-python', sys.executable,
               '--yes', '--no-autostart', '--no-browser', '--port', str(port)]
        with subprocess.Popen(cmd, env=self.env, cwd=self.home, encoding='utf8',
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True) as child:
            for line in child.stdout:
                if stage in line:
                    if signum is None:
                        child.stdout.close()
                    else:
                        child.send_signal(signum)
                    break
            else:
                self.fail(child.stderr.read())
            code = child.wait(timeout=50)
            errors = child.stderr.read()
        self.assertNotIn('Traceback', errors)
        if signum is None:
            self.assertEqual(code, 0, errors)
        elif signum == signal.SIGKILL:
            self.assertEqual(code, -signal.SIGKILL)
        else:
            self.assertEqual(code, 1, errors)
            self.assertIn('安装已中断', errors)

    def test_terminal_closed_and_output_disconnected(self):
        self.use_bundled_integration()
        self.interrupt_install(signal.SIGHUP)
        self.assertFalse((self.app / '工作台').exists())
        self.assertFalse((self.app / '.install-pending.json').exists())
        self.assertFalse((self.wb / 'skills/boss-station').exists())
        self.interrupt_install(None)
        self.assertTrue(json.loads((self.app / 'data/logs/install-summary.json').read_bytes())['ok'])
        self.assertEqual(self.run_manager('doctor')['port'], 48209)
        self.run_manager('uninstall')

    def test_retry_after_forced_exit_and_protect_edited_files(self):
        self.use_bundled_integration()
        self.interrupt_install(signal.SIGKILL)
        pending = self.app / '.install-pending.json'
        self.assertTrue(pending.exists())
        cli = self.app / '工作台'
        original = cli.read_bytes()
        webpage = self.source / 'web/index.html'
        page = webpage.read_bytes()
        webpage.write_bytes(b'corrupted')
        self.assertIn('校验未通过', self.run_manager('install', '--no-start', ok=False)['error'])
        self.assertEqual(cli.read_bytes(), original)
        self.assertTrue(pending.exists())
        webpage.write_bytes(page)
        cli.write_bytes(b'customer')
        self.assertIn('中断后修改', self.run_manager('install', '--no-start', ok=False)['error'])
        self.assertEqual(cli.read_bytes(), b'customer')
        self.assertTrue(pending.exists())
        cli.rename(self.home / '客户自存的入口')
        desktop = self.home / 'Desktop/打开老板工作台.command'
        desktop.write_bytes(b'customer')
        first = self.run_manager('install', '--port', '48209')
        self.assertTrue(first['expert'])
        self.assertEqual(len(first['skills']), 9)
        self.assertFalse(pending.exists())
        self.assertEqual(desktop.read_bytes(), b'customer')
        old = (self.app / 'current').resolve()
        (self.source / 'build.txt').write_text('next-test\n', encoding='utf8')
        self.make_manifest()
        self.interrupt_install(signal.SIGKILL, stage='正在启动看板')
        self.assertNotEqual((self.app / 'current').resolve(), old)
        self.assertTrue(pending.exists())
        result = self.run_manager('install', '--port', '48209')
        self.assertEqual(result['build'], 'next-test')
        self.assertEqual(self.run_manager('doctor')['port'], 48209)
        self.assertEqual(desktop.read_bytes(), b'customer')
        self.assertFalse(pending.exists())
        self.run_manager('uninstall')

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
        failed = self.run_manager('install', '--port', '48202', ok=False)
        self.assertEqual(failed['workbuddy_status'], 'failed')
        self.assertTrue((self.wb / '已回退').exists())
        self.assertEqual((self.app / 'current').resolve(), old)
        (self.wb / '模拟异常').unlink()
        self.run_manager('doctor')
        self.run_manager('uninstall')

    def test_native_home_must_match_account_unless_explicitly_isolated(self):
        import pwd
        spec = importlib.util.spec_from_file_location('macos_manager', self.manager)
        manager = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(manager)
        actual = self.home.parent / '模拟的真实账号'
        args = mock.Mock(test_python=None, port=None, no_autostart=False, no_browser=False)
        with mock.patch.object(sys, 'platform', 'darwin'), mock.patch.object(os, 'getuid', return_value=501), \
                mock.patch.object(pwd, 'getpwuid', return_value=mock.Mock(pw_dir=str(actual))), \
                mock.patch.dict(os.environ, self.env):
            self.assertTrue(manager.check_platform(args, actual))
            for no_autostart, no_browser, wb in ((False, False, self.wb), (True, False, self.wb),
                                                 (False, True, self.wb), (True, True, ''),
                                                 (True, True, actual / '.workbuddy'), (True, True, self.home)):
                args.no_autostart, args.no_browser = no_autostart, no_browser
                os.environ['WORKBUDDY_CONFIG_DIR'] = str(wb)
                with self.assertRaisesRegex(RuntimeError, '请切换到本机登录账号'):
                    manager.Manager(args, dict(warnings=[]))
            os.environ['WORKBUDDY_CONFIG_DIR'] = str(self.wb)
            self.assertFalse(manager.Manager(args, dict(warnings=[])).native)
            self.assertFalse(self.app.exists())
            self.assertFalse(actual.exists())

    def test_conflicting_skills_still_allow_guides_brief_and_reinstall(self):
        self.use_bundled_integration()
        for skill in (self.source / 'workbuddy/skills').iterdir():
            file = self.wb / 'skills' / skill.name / 'SKILL.md'
            file.parent.mkdir(parents=True)
            file.write_text('客户技能 ' + skill.name, encoding='utf8')
        original = {p: p.read_bytes() for p in self.wb.rglob('*') if p.is_file()}
        self.assertEqual(len(original), 9)
        first = self.run_manager('install', '--port', '48210')
        self.assertIn('本机命令', str(first['warnings']))
        self.assertTrue(first['started'])
        self.assertFalse(first['skills'])
        self.assertFalse(first['expert'])
        self.assertFalse(json.loads((self.app / '.installed-by-boss-station').read_bytes())['workbuddy_managed'])

        def query(*args):
            return json.loads(subprocess.check_output([first['cli'], *args], env=self.env, timeout=30))

        guides = query('knowledge', 'list', '--category', '使用指南')
        self.assertTrue(any(doc['id'] == 'guide-start' for doc in guides['documents']))
        self.assertEqual(guides['count'], first['guides'])
        self.assertEqual(query('brief', '--kind', 'morning')['kind'], 'morning')
        for result in (first, self.run_manager('doctor'), self.run_manager('open'),
                       self.run_manager('install', '--port', '48210')):
            self.assertEqual(result['workbuddy_status'], 'cli_only')
            self.assertEqual(result['port'], 48210)
            self.assertIn('本机命令', str(result['warnings']))
        self.run_manager('uninstall')
        self.assertEqual(original, {p: p.read_bytes() for p in self.wb.rglob('*') if p.is_file()})
        self.assertFalse((self.wb / 'plugins').exists())

    def test_upgrade_with_conflicts_keeps_uninstall_ownership(self):
        self.use_bundled_integration()
        first = self.run_manager('install', '--no-start', '--port', '48211')
        self.assertEqual(first['workbuddy_status'], 'configured')
        skill = self.wb / 'skills/boss-schedule/SKILL.md'
        skill.write_bytes(b'customer')
        partial = self.run_manager('install', '--no-start')
        self.assertEqual(partial['workbuddy_status'], 'partial')
        self.assertEqual(len(partial['skills']), 8)
        skipped = self.run_manager('install', '--no-start', '--no-workbuddy')
        self.assertEqual(skipped['workbuddy_status'], 'skipped')
        self.assertEqual(self.run_manager('open')['workbuddy_status'], 'skipped')
        original = self.wb / '客户备份'
        skills = self.wb / 'skills'
        skills.rename(original)
        skills.symlink_to(original, target_is_directory=True)
        result = self.run_manager('install', '--port', '48211')
        self.assertEqual(result['workbuddy_status'], 'cli_only')
        self.assertEqual(self.run_manager('doctor')['workbuddy_status'], 'cli_only')
        self.assertTrue(skills.is_symlink())
        self.assertEqual(skill.read_bytes(), b'customer')
        skills.unlink()
        original.rename(skills)
        self.run_manager('uninstall')
        self.assertEqual(list(skills.iterdir()), [skill.parent])
        self.assertEqual(skill.read_bytes(), b'customer')
        self.assertFalse((self.wb / 'plugins/marketplaces/my-experts/plugins/chairman-office').exists())

    def test_broken_template_is_fatal_even_when_assistant_path_is_unavailable(self):
        self.use_bundled_integration()
        self.wb.write_bytes(b'customer')
        (self.source / 'workbuddy/skills/boss-schedule/SKILL.md').write_bytes(b'invalid')
        self.make_manifest()
        failed = self.run_manager('install', '--no-start', '--port', '48212', ok=False)
        self.assertEqual(failed['workbuddy_status'], 'failed')
        self.assertIn('模板校验失败', str(failed['warnings']))
        self.assertFalse((self.app / '工作台').exists())
        self.assertFalse((self.app / 'current').exists())
        self.assertEqual(self.wb.read_bytes(), b'customer')

    def test_fallback_after_write_failure_requires_confirmed_rollback(self):
        self.use_bundled_integration()
        with self.manager.with_name('integration.py').open('a', encoding='utf8') as file:
            file.write('''
apply_file = _apply
def _apply(home, change):
    if change.name == SKILLS[1] or (change.after is None and (home / '阻止撤销').exists()):
        raise PermissionError('模拟写入失败')
    apply_file(home, change)
''')
        self.make_manifest()
        first = self.run_manager('install', '--port', '48214')
        self.assertEqual(first['workbuddy_status'], 'cli_only')
        self.assertIn('模拟写入失败', str(first['warnings']))
        self.assertFalse(list(self.wb.glob('skills/*')))
        old = (self.app / 'current').resolve()
        (self.wb / '阻止撤销').touch()
        failed = self.run_manager('install', '--port', '48214', ok=False)
        self.assertEqual(failed['workbuddy_status'], 'failed')
        self.assertIn('无法回退', str(failed['warnings']))
        self.assertEqual((self.app / 'current').resolve(), old)
        self.assertEqual(self.run_manager('doctor')['port'], 48214)
        self.run_manager('uninstall')

    def test_unexpected_partial_verification_still_rolls_back(self):
        self.wb.mkdir()
        with self.manager.with_name('integration.py').open('a', encoding='utf8') as file:
            file.write("\ndef verify(*args):\n    return {'ok':True, 'skills':['测试'], 'expert':False}\n")
        self.make_manifest()
        failed = self.run_manager('install', '--no-start', '--port', '48213', ok=False)
        self.assertEqual(failed['workbuddy_status'], 'failed')
        self.assertIn('刚安装的内容不一致', failed['error'])
        self.assertTrue((self.wb / '已回退').exists())
        self.assertFalse((self.app / '工作台').exists())

    def test_finder_metadata_does_not_disable_updates_or_uninstall(self):
        self.use_bundled_integration()
        self.run_manager('install', '--no-start', '--port', '48205')
        release = (self.app / 'current').resolve()
        skill = self.wb / 'skills/boss-station'
        expert = self.wb / 'plugins/marketplaces/my-experts/plugins/chairman-office'
        for folder in (release / 'web', skill, expert / 'agents'):
            (folder / '.DS_Store').write_bytes(b'Finder')
        # 让安装器实际替换两个带有访达文件的目录。
        for rel in ['skills/boss-station/SKILL.md', 'experts/chairman-office/agents/strategy-advisor.md']:
            with (self.source / 'workbuddy' / rel).open('ab') as handle:
                handle.write(b'\n')
        self.make_manifest()
        result = self.run_manager('install', '--no-start')
        self.assertFalse(result['warnings'])
        self.assertEqual(len(result['skills']), 9)
        self.assertTrue(result['expert'])
        for folder in (skill, expert / 'avatars'):
            (folder / '.DS_Store').write_bytes(b'Finder')
        self.assertFalse(self.run_manager('uninstall')['warnings'])
        for folder in (release, skill, expert):
            self.assertFalse(folder.exists())

    def test_finder_named_links_and_directories_are_not_disposable(self):
        self.use_bundled_integration()
        self.run_manager('install', '--no-start', '--port', '48206')
        release = (self.app / 'current').resolve()
        skill = self.wb / 'skills/boss-station'
        expert = self.wb / 'plugins/marketplaces/my-experts/plugins/chairman-office'
        user_file = self.home / '客户文件'
        user_file.write_bytes(b'keep')
        for folder in (release / 'web', skill):
            (folder / '.DS_Store').symlink_to(user_file)
        (expert / 'agents/.DS_Store').mkdir()
        result = self.run_manager('uninstall')
        self.assertEqual(len(result['warnings']), 3)
        self.assertTrue((skill / '.DS_Store').is_symlink())
        self.assertTrue((release / 'web/.DS_Store').is_symlink())
        self.assertTrue((expert / 'agents/.DS_Store').is_dir())
        self.assertEqual(user_file.read_bytes(), b'keep')

    def test_corrupt_service_marker_can_be_diagnosed_and_repaired(self):
        self.run_manager('install', '--no-start', '--port', '48207')
        invalid = [b'{', b'{"instance":"bad"}', b'{"port":1,"instance":"0123456789abcdef0123456789abcdef"}']
        self.control.write_bytes(invalid[0])
        report = self.run_manager('doctor', ok=False)
        self.assertIn('service.json', report['error'])
        self.assertEqual(self.control.read_bytes(), invalid[0])
        self.assertTrue(self.run_manager('open')['warnings'])
        self.assertEqual(self.run_manager('doctor')['port'], 48207)
        self.control.write_bytes(invalid[1])
        self.assertTrue(self.run_manager('install', '--no-start')['warnings'])
        self.control.write_bytes(invalid[2])
        self.assertTrue(self.run_manager('uninstall')['warnings'])
        self.assertFalse(self.control.exists())
        self.assertCountEqual([p.read_bytes() for p in self.control.parent.glob('service-invalid-*.json')], invalid)

    def test_uninstall_failure_preserves_assistant_and_program(self):
        self.use_bundled_integration()
        self.run_manager('install', '--no-start', '--port', '48208')
        spec = importlib.util.spec_from_file_location('macos_manager', self.manager)
        manager = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(manager)
        args = mock.Mock(port=48208, test_python=sys.executable, yes=True, no_workbuddy=False)
        with mock.patch.dict(os.environ, self.env):
            app = manager.Manager(args, dict(warnings=[]))
        app.load()
        app.native = True
        app.launchctl = mock.Mock(side_effect=[False, True])
        app.meta['autostart'] = True
        login = plistlib.dumps({'EnvironmentVariables': {'BOSS_STATION_INSTANCE': '5' * 32}})
        app.write_managed(app.plist, login, app.meta)
        app.undo.clear()
        original = {p: p.read_bytes() for p in self.wb.rglob('*') if p.is_file()}
        release = app.current.resolve()
        with self.assertRaisesRegex(RuntimeError, '登录项仍在运行'):
            app.uninstall()
        self.assertTrue(app.plist.exists())
        self.assertTrue(app.marker.exists())
        self.assertEqual(app.current.resolve(), release)
        self.assertEqual(original, {p: p.read_bytes() for p in self.wb.rglob('*') if p.is_file()})
        app.launchctl = mock.Mock(return_value=True)
        app.await_service = mock.Mock()
        # 模拟助手已经移除，清理程序标记时遇到权限错误。
        unlink = Path.unlink

        def deny_marker(path, *args, **kwargs):
            if path == app.marker:
                raise PermissionError('模拟无权删除安装标记')
            return unlink(path, *args, **kwargs)

        spec = importlib.util.spec_from_file_location('test_uninstall_integration', self.manager.with_name('integration.py'))
        companion = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(companion)
        with mock.patch.object(manager, 'integration', return_value=companion), mock.patch.object(Path, 'unlink', deny_marker):
            with self.assertRaisesRegex(PermissionError, '模拟无权删除安装标记'):
                app.uninstall()
        self.assertTrue(app.marker.exists())
        self.assertEqual(app.plist.read_bytes(), login)
        app.launchctl.assert_called_with('bootstrap', app.domain, str(app.plist))
        app.await_service.assert_called_once_with('5' * 32)
        self.assertFalse(app.out['warnings'])
        self.assertEqual(app.current.resolve(), release)
        self.assertEqual(original, {p: p.read_bytes() for p in self.wb.rglob('*') if p.is_file()})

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
