"""本机版安装、升级、启动、诊断与卸载。仅使用发行包内的运行环境和标准库。"""
from __future__ import annotations

import argparse
import base64
import hashlib
import http.client
import json
import os
from pathlib import Path, PurePosixPath
import plistlib
import re
import shlex
import shutil
import signal
import subprocess as sp
import sys
import tempfile
import time
import uuid

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parent
APP = '老板工作台'
OWNER = 'boss-station-macos-v1'
MARK = '.installed-by-boss-station'
LABEL = 'local.boss-station.desktop'
FLAGS = ['-I', '-B', '-X', 'utf8']
OPEN = '打开老板工作台.command'
DIAGNOSE = '诊断老板工作台.command'
PORT_MIN = 1024
CLI_ONLY_NOTICE = '工作助手配置已保留。可让工作助手按随包说明使用本机命令查询知识库和生成晨报。'


def report(message, *, file=None):
    # 对话端或终端先关闭输出管道时，安装及本机结果文件仍应正常完成。
    stream = file or sys.stdout
    try:
        print(message, file=stream, flush=True)
    except OSError:
        try:
            with open(os.devnull, 'w') as sink:
                os.dup2(sink.fileno(), stream.fileno())
        except (OSError, ValueError):
            pass


def read_json(path):
    try:
        data = json.loads(path.read_text('utf-8-sig'))
    except (UnicodeError, ValueError) as exc:
        raise ValueError(f'{path.name} 无法解析，已保留原文件。') from exc
    if not isinstance(data, dict):
        raise ValueError(f'{path.name} 格式错误，已保留原文件。')
    return data


def safe_write(path: Path, data: bytes, mode=0o600):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(dir=path.parent, prefix='.station-')
    try:
        with os.fdopen(fd, 'wb') as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.chmod(name, mode)
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)


def save(path, obj):
    safe_write(path, (json.dumps(obj, ensure_ascii=False, indent=2) + '\n').encode('utf-8'))


def digest(path: Path):
    sha = hashlib.sha256()
    with path.open('rb') as handle:
        for block in iter(lambda: handle.read(1 << 20), b''):
            sha.update(block)
    return sha.hexdigest()


def verify_package(source: Path):
    manifest = read_json(source / 'manifest.json')
    files = manifest.get('files')
    if manifest.get('schema') != 1 or not isinstance(files, dict):
        raise ValueError('安装清单不完整，请重新获取安装包。')
    for name in ('core/cli.py', 'core/desktop.py', 'core/__init__.py', 'web/index.html', 'installer/manager.py',
                 'installer/integration.py', 'build.txt'):
        if name not in files:
            raise ValueError(f'安装清单缺少 {name}，请重新获取安装包。')
    for name, expected in files.items():
        part = PurePosixPath(name)
        if not part.parts or part.is_absolute() or '..' in part.parts or str(part) != name or '\\' in name:
            raise ValueError('安装清单包含无效路径。')
        path = source / name
        if not path.is_file() or path.is_symlink() or path.resolve() != path or digest(path) != expected:
            raise ValueError(f'{name} 缺失或校验未通过，请重新获取完整安装包。')
    if not manifest.get('build') or (source / 'build.txt').read_text('utf8').strip() != manifest.get('build'):
        raise ValueError('安装包的构建编号与清单不一致。')
    found = re.search(r'''(?m)^__version__\s*=\s*["']([^"']+)["']''', (source / 'core/__init__.py').read_text('utf8'))
    if not found or found[1] != manifest.get('version'):
        raise ValueError('安装包的版本与清单不一致。')
    return manifest


def request(port: int, path: str):
    if not isinstance(port, int) or not PORT_MIN <= port <= 65535:
        raise ValueError('看板端口有误。')
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=3)
    try:
        conn.request('GET', path)
        resp = conn.getresponse()
        if resp.status != 200:
            raise RuntimeError(f'看板自检未通过（{path}，{resp.status}）。')
        raw = resp.read()
        return raw if path == '/' else json.loads(raw.decode('utf8'))
    finally:
        conn.close()


def integration():
    # -I 模式不自动把脚本目录加入搜索路径。
    sys.path.insert(0, str(HERE))
    try:
        import integration as companion
        return companion
    finally:
        sys.path.pop(0)


def check_platform(args, home):
    if os.name != 'posix':
        raise RuntimeError('请使用苹果电脑安装。')
    import pwd
    actual_home = Path(pwd.getpwuid(os.getuid()).pw_dir).resolve()
    if args.test_python:
        if sys.platform == 'darwin' or home == actual_home or home == Path('/'):
            raise ValueError('测试选项只允许在非苹果系统的独立测试目录中使用。')
        test = Path(args.test_python)
        if not test.is_absolute() or not test.is_file() or test.resolve() != Path(sys.executable).resolve():
            raise ValueError('请指定当前测试解释器的绝对路径。')
    elif sys.platform != 'darwin' or os.getuid() == 0:
        raise RuntimeError('请在苹果电脑上使用自己的普通账号操作。')
    elif home != actual_home:
        # 仅独立验收允许临时用户目录，且不能写入登录项、打开浏览器或沿用真实助手目录。
        wb = Path(os.environ.get('WORKBUDDY_CONFIG_DIR', ''))
        if not (args.no_autostart and args.no_browser and home != Path('/') and wb.is_absolute()
                and home in wb.resolve().parents and not actual_home.is_relative_to(home)):
            raise RuntimeError('当前用户目录与本机账号不一致，请切换到本机登录账号后重新运行安装包。')
    return sys.platform == 'darwin' and home == actual_home


class Manager:
    def __init__(self, args, out):
        self.args, self.out = args, out
        self.home = Path.home().resolve()
        self.native = check_platform(args, self.home)
        self.root = self.home / 'Library/Application Support' / APP
        self.data = self.root / 'data'
        self.logs = self.data / 'logs'
        self.control = self.logs / 'service.json'
        self.releases = self.root / 'releases'
        self.current = self.root / 'current'
        self.marker = self.root / MARK
        self.pending = self.root / '.install-pending.json'
        self.plan = None
        self.cancelled = False
        self.cli = self.root / '工作台'
        self.desktop = self.home / 'Desktop' / OPEN
        self.plist = self.home / 'Library/LaunchAgents' / (LABEL + '.plist')
        self.domain = f'gui/{os.getuid()}'
        self.wb = Path(os.environ.get('WORKBUDDY_CONFIG_DIR') or self.home / '.workbuddy').expanduser().absolute()
        self.meta = {}
        self.undo = {}
        self.out.update(root=str(self.root), data=str(self.data), cli=str(self.cli), log=str(self.logs / 'install-summary.json'))
        if args.port is not None and not PORT_MIN <= args.port <= 65535:
            raise ValueError('请使用 1024 到 65535 之间的端口。')
        for path in (self.root, self.data, self.logs, self.releases, self.marker, self.pending, self.control, self.root / '.install.lock'):
            if path.is_symlink():
                raise ValueError(f'{path.name} 指向了其他位置，已保留原文件。')
        if not self.root.resolve().is_relative_to(self.home):
            raise ValueError('安装目录指向了个人目录之外的位置，已停止操作。')

    def warn(self, message):
        if message not in self.out['warnings']:
            self.out['warnings'].append(message)
            report('提示：' + message)

    def checkpoint(self):
        if self.cancelled:
            raise RuntimeError('安装已中断，请重新运行安装程序。')

    def load(self):
        if self.marker.exists():
            self.meta = read_json(self.marker)
            if self.meta.get('owner') != OWNER:
                raise RuntimeError('安装目录存在其他来源的同名标记，已保留原文件。')
            if self.meta.get('workbuddy_managed'):
                self.wb = Path(self.meta['workbuddy_dir'])
        if not self.wb.is_absolute() or (not self.native and not self.wb.resolve().is_relative_to(self.home)):
            raise RuntimeError('工作助手的测试目录必须在独立的用户目录内。')
        if self.meta:
            self.out.update({k: self.meta[k] for k in ('version', 'build')})
            self.out.update(autostart=bool(self.meta.get('autostart')), desktop=bool(self.meta.get('desktop')))
        if self.pending.exists() and self.args.action == 'install':
            # 缺文件或校验失败的重试包不能触发任何遗留入口的改动。
            verify_package(SOURCE)
            self.checkpoint()
            self.recover_install()
        if self.current.exists() or self.current.is_symlink():
            if not self.current.is_symlink() or not self.meta or os.readlink(self.current) != 'releases/' + self.meta['release']:
                raise RuntimeError('发现其他程序的同名目录，已保留。')
            self.release_path(self.meta['release'])

    def release_path(self, name):
        if not isinstance(name, str) or not re.fullmatch('[a-f0-9]{32}', name):
            raise ValueError('版本编号有误。')
        path = self.releases / name
        if path.is_symlink() or (path.exists() and ((path / MARK).is_symlink() or not (path / MARK).is_file() or
                (path / MARK).read_text('utf8') != OWNER + '/' + name)):
            raise RuntimeError('无法确认程序目录的归属，已保留原目录。')
        return path

    def recover_install(self):
        # 强制退出时不能运行内存中的回退。只恢复有版本归属、路径固定且内容仍匹配的入口。
        record = read_json(self.pending)
        if record.get('owner') != OWNER or not isinstance(record.get('files'), dict):
            raise RuntimeError('未完成安装的标记不属于工作台，已保留原文件。')
        target = self.release_path(record.get('target'))
        prior = self.meta.get('release')
        if prior == target.name:
            # 正式标记已落盘，仅最后的临时标记清理尚未完成。
            self.pending.unlink()
            return
        if prior != record.get('prior') or not target.is_dir():
            raise RuntimeError('未完成安装的记录与现有程序不符，已保留原文件。')
        old = self.release_path(prior) if prior else None
        switched = self.current.is_symlink() and os.readlink(self.current) == 'releases/' + target.name
        if not switched and (self.current.exists() or self.current.is_symlink()):
            if not old or not self.current.is_symlink() or os.readlink(self.current) != 'releases/' + prior:
                raise RuntimeError('发现其他程序的同名目录，已保留。')
        paths = (self.cli, self.root / OPEN, self.root / DIAGNOSE, self.desktop, self.plist)
        restore = {}
        for path in paths:
            item = record['files'].get(str(path))
            if not item or path.is_symlink() or not path.is_file():
                continue
            if digest(path) != item['digest']:
                if path in (self.cli, self.root / OPEN, self.root / DIAGNOSE) and not self.owned(path):
                    raise RuntimeError(f'已保留中断后修改过的入口 {path}，请移走该文件后重试。')
                continue
            before = item.get('before')
            if before is not None:
                content = base64.b64decode(before, validate=True)
                if hashlib.sha256(content).hexdigest() != self.meta.get('files', {}).get(str(path)):
                    raise RuntimeError('旧版入口的备份校验未通过，已保留原文件。')
                restore[path] = (content, item['mode'] & 0o777)
            else:
                restore[path] = None
        if self.plist in restore and self.native:
            self.bootout()
        if switched:
            self.stop()
            self.switch(old)
        for path, before in restore.items():
            if before is None:
                path.unlink(missing_ok=True)
            else:
                safe_write(path, *before)
        self.pending.unlink()
        self.remove_release(target.name)
        self.warn('上次安装中断，已检查遗留入口，正在重新安装。')

    def switch(self, release):
        if release is None:
            self.current.unlink(missing_ok=True)
            return
        temporary = self.root / ('.current-' + uuid.uuid4().hex)
        temporary.symlink_to('releases/' + release.name, target_is_directory=True)
        try:
            os.replace(temporary, self.current)
        finally:
            temporary.unlink(missing_ok=True)

    def python(self, source):
        return self.args.test_python or str(source / 'python/bin/python3.13')

    def environment(self, build):
        return dict(BOSS_STATION_DATA=str(self.data), BOSS_STATION_LOCAL='1',
                    WORKBUDDY_CONFIG_DIR=str(self.wb), BOSS_STATION_BUILD=build)

    def prepare(self, target, manifest):
        target.mkdir(parents=True)
        (target / MARK).write_text(OWNER + '/' + target.name, encoding='utf8')
        for name, checksum in manifest['files'].items():
            if name.startswith(('core/', 'installer/', 'web/', 'workbuddy/', 'licenses/')) or name in ('build.txt', '第三方组件说明.txt', '发给WorkBuddy安装.md'):
                dest = target / name
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(SOURCE / name, dest)
                if digest(dest) != checksum:
                    raise RuntimeError(f'{name} 复制后校验失败。')
        save(target / 'manifest.json', manifest)
        if not self.args.test_python:
            runtime = Path(sys.executable).resolve().parents[1]
            if runtime.name != 'python' or not (runtime / 'bin/python3.13').is_file() or not (runtime / 'lib/python3.13').is_dir():
                raise ValueError('未找到随包运行环境，请从“安装老板工作台”打开。')
            shutil.copytree(runtime, target / 'python', symlinks=True)

    def remove_release(self, name):
        # 保留他人放入应用版本目录的文件，用户数据从不放在这里。
        release = self.release_path(name)
        if not release.exists():
            return
        manifest = read_json(release / 'manifest.json')
        for path in release.rglob('*'):
            rel = path.relative_to(release).as_posix()
            if path.name == '.DS_Store':
                if not path.is_symlink() and path.is_file():
                    continue
                self.warn(f'版本目录含有新增或修改的文件，已完整保留 {release}。')
                return
            if rel in (MARK, 'manifest.json') or (rel.startswith('python/') and not self.args.test_python):
                continue
            if path.is_symlink() or (not path.is_dir() and manifest['files'].get(rel) != digest(path)):
                self.warn(f'版本目录含有新增或修改的文件，已完整保留 {release}。')
                return
        shutil.rmtree(release)

    def console(self, argv, env=None):
        result = sp.run(argv, stdin=sp.DEVNULL, capture_output=True, env=env, timeout=30)
        try:
            obj = json.loads(result.stdout.decode('utf8'))
        except ValueError:
            raise RuntimeError('工作台命令未能正常执行，请重新安装后再试。') from None
        if result.returncode or obj.get('ok') is False:
            raise RuntimeError(obj.get('error') or '工作台自检失败。')
        return obj

    def verify_cli(self, source=None):
        if source is not None:
            prefix = [self.python(source), *FLAGS, str(source / 'core/cli.py')]
            env = dict(os.environ, **self.environment(self.out['build']))
            self.out['guides'] = self.console([*prefix, 'init-templates'], env)['guides']
        else:
            prefix, env = [str(self.cli)], None
        result = self.console([*prefix, 'knowledge', 'list', '--id', 'guide-start'], env)
        if not any(d.get('builtin') and d.get('content') for d in result['documents']):
            raise RuntimeError('未找到完整的入门指南。')
        brief = self.console([*prefix, 'brief', '--kind', 'morning'], env)
        if self.out.get('guides', 7) < 7 or brief.get('kind') != 'morning' or not brief.get('generated_at'):
            raise RuntimeError('内置知识库或晨报自检未通过。')

    def save_port(self, source):
        if self.args.port is None:
            return
        sys.path.insert(0, str(source))
        os.environ.update(self.environment(self.out['build']))
        try:
            from core import store
            with store.transaction():
                cfg = store.load_config()
                if cfg.get('port') != self.args.port:
                    cfg['port'] = self.args.port
                    store.save_config(cfg)
        finally:
            sys.path.pop(0)

    def owned(self, path):
        return (not path.is_symlink() and path.is_file() and
                self.meta.get('files', {}).get(str(path)) == digest(path))

    def remember(self, path):
        if path not in self.undo:
            self.undo[path] = (path.read_bytes(), path.stat().st_mode & 0o777) if path.exists() else None

    def write_managed(self, path, content, meta, optional=False, mode=0o700):
        try:
            if (path.is_symlink() or path.exists()) and not self.owned(path):
                raise RuntimeError(f'已保留同名或修改过的文件 {path}。')
            self.remember(path)
            if self.plan is not None:
                before = self.undo[path]
                self.plan['files'][str(path)] = {
                    'digest': hashlib.sha256(content).hexdigest(),
                    'before': base64.b64encode(before[0]).decode('ascii') if before else None,
                    'mode': before[1] if before else None,
                }
                save(self.pending, self.plan)
            safe_write(path, content, mode)
            meta['files'][str(path)] = hashlib.sha256(content).hexdigest()
            return True
        except (OSError, RuntimeError) as err:
            if not optional:
                raise
            self.warn(f'无法创建 {path.name}。{err}')
            return False

    def write_scripts(self, meta):
        header = '#!/bin/bash\nset -eu\numask 077\n'
        env = ''.join('export ' + k + '=' + shlex.quote(v) + '\n' for k, v in self.environment(meta['build']).items())
        py = [self.python(self.current), *FLAGS]
        command = shlex.join([*py, str(self.current / 'core/cli.py')])
        self.write_managed(self.cli, (header + env + 'exec ' + command + ' "$@"\n').encode('utf8'), meta)
        for action, name in [('open', OPEN), ('doctor', DIAGNOSE)]:
            command = [*py, str(self.current / 'installer/manager.py'), action]
            if self.args.test_python:
                command += ['--test-python', self.args.test_python]
            script = (header + 'exec ' + shlex.join(command) + ' "$@"\n').encode('utf8')
            self.write_managed(self.root / name, script, meta)
            if action == 'open' and not self.args.no_desktop:
                meta['desktop'] = self.write_managed(self.desktop, script, meta, optional=True)

    def integrate(self, result):
        for message in result.get('warnings', []):
            self.warn(message)
        self.out.update(skills=result.get('skills', []), expert=bool(result.get('expert')))
        if not result.get('ok'):
            raise RuntimeError(result.get('error') or '工作助手配置未通过检查。')

    def service_info(self, *, repair=False):
        # 此文件只是看板的存活标记，不是业务资料。诊断不改动它，修复前保留原件。
        if self.control.is_symlink() or (self.control.exists() and not self.control.is_file()):
            raise RuntimeError('本机服务标记不是普通文件，已保留。请检查 ' + str(self.control))
        try:
            info = read_json(self.control)
            port = info.get('port')
            if (not isinstance(info.get('instance'), str) or not re.fullmatch('[0-9a-f]{32}', info['instance'])
                    or not isinstance(port, int) or not PORT_MIN <= port <= 65535):
                raise ValueError('本机服务标记异常。')
            return info
        except FileNotFoundError:
            return None
        except ValueError as err:
            if not repair:
                raise RuntimeError(f'本机服务标记 {self.control} 已损坏，请运行“打开老板工作台”修复。') from err
            saved = self.logs / ('service-invalid-' + uuid.uuid4().hex + '.json')
            self.control.rename(saved)
            self.warn(f'已将损坏的本机服务标记保留在 {saved}。')
            # 旧服务每半秒检查一次标记，给它留出正常退出的时间。
            time.sleep(0.6)
            return None

    def running(self, instance=None):
        try:
            info = self.service_info()
            if not info or (instance and instance != info['instance']):
                return None
            health = request(info['port'], '/health')
            if (health.get('status') == 'ok' and health.get('app') == 'boss-station' and health.get('local_only') and
                    health.get('instance') == info['instance']):
                return {**health, 'port': info['port']}
        except (OSError, ValueError, KeyError, TypeError, AttributeError, http.client.HTTPException, RuntimeError):
            pass
        return None

    def stop(self, instance=None):
        # 只使用当前安装目录下的控制文件，绝不按进程名或端口结束进程。
        info = self.service_info(repair=True)
        if not info or (instance and instance != info['instance']):
            return
        self.control.unlink(missing_ok=True)
        for _ in range(50):
            try:
                health = request(info['port'], '/health')
                if health.get('app') != 'boss-station' or health.get('instance') != info['instance']:
                    return
            except (OSError, ValueError, TypeError, KeyError, AttributeError, http.client.HTTPException, RuntimeError):
                return
            time.sleep(0.1)
        raise RuntimeError('看板尚未完全退出，请稍后再试。')

    def check_service(self, health, meta):
        if not health:
            raise RuntimeError('看板尚未启动，请运行“打开老板工作台”。')
        port = health['port']
        if health['version'] != meta['version'] or health['build'] != meta['build']:
            raise RuntimeError('正在运行的看板版本与已安装版本不一致。')
        if b'<html' not in request(port, '/').lower():
            raise RuntimeError('看板首页自检未通过。')
        overview = request(port, '/api/overview')
        if (not overview.get('local_only') or overview.get('knowledge', {}).get('builtin', 0) < 7 or
                overview.get('brief', {}).get('kind') != 'morning'):
            raise RuntimeError('看板知识库或晨报自检未通过。')
        self.out.update(port=port, url=f'http://127.0.0.1:{port}/', started=True, guides=overview['knowledge']['builtin'])

    def await_service(self, instance, proc=None):
        for _ in range(100):
            result = self.running(instance)
            if result:
                return result
            if proc is not None and proc.poll() is not None:
                break
            time.sleep(0.1)
        return None

    def launchctl(self, *args):
        if not self.native:
            raise RuntimeError('隔离验收不操作系统登录项。')
        return sp.run(['/bin/launchctl', *args], capture_output=True, timeout=15).returncode == 0

    def bootout(self):
        if not self.launchctl('bootout', self.domain, str(self.plist)):
            if self.launchctl('print', self.domain + '/' + LABEL):
                raise RuntimeError('登录项仍在运行，请先在系统设置中检查该项。')

    def detach(self):
        if not self.native or not self.meta.get('autostart'):
            return False
        if not self.owned(self.plist):
            self.warn('原登录项已被移动或修改，已保留。')
            return False
        self.remember(self.plist)
        try:
            self.bootout()
        except Exception:
            self.undo.pop(self.plist, None)
            raise
        try:
            self.plist.unlink(missing_ok=True)
        except OSError:
            if not self.launchctl('bootstrap', self.domain, str(self.plist)):
                self.warn('未恢复登录项。')
            raise
        return True

    def start(self, meta, *, register=False, port=None):
        instance = uuid.uuid4().hex
        argv = [self.python(self.current), *FLAGS, str(self.current / 'core/desktop.py')]
        log = self.logs / 'desktop.log'
        env = dict(self.environment(meta['build']), BOSS_STATION_INSTANCE=instance)
        service = None
        if register:
            # 启动项不绑定端口，后续登录时读取应用记录的实际端口。
            plist = dict(Label=LABEL, ProgramArguments=argv, EnvironmentVariables=env,
                         RunAtLoad=True, WorkingDirectory=str(self.root), StandardOutPath=str(log),
                         StandardErrorPath=str(log), ProcessType='Background', Umask=0o077)
            if self.write_managed(self.plist, plistlib.dumps(plist), meta, optional=True, mode=0o600):
                try:
                    loaded = self.launchctl('bootstrap', self.domain, str(self.plist))
                except (sp.TimeoutExpired, OSError):
                    # 命令超时时服务可能已经启动，先按本次实例标识检查。
                    loaded = self.running(instance) is not None
                if loaded:
                    meta['autostart'] = True
                    service = self.await_service(instance)
                    if not service:
                        self.bootout()
                        meta['autostart'] = False
                        self.stop(instance)
                if not service:
                    self.plist.unlink(missing_ok=True)
                    meta['files'].pop(str(self.plist), None)
                    self.warn('登录项暂未启用，已改为本次启动。下次登录后请双击“打开老板工作台”。')
        if not service:
            if port is not None:
                argv.extend(['--port', str(port)])
            with log.open('ab') as output:
                proc = sp.Popen(argv, env=dict(os.environ, **env), cwd=self.root, stdin=sp.DEVNULL,
                                stdout=output, stderr=sp.STDOUT, start_new_session=True)
            service = self.await_service(instance, proc)
            if not service:
                self.stop(instance)
                if proc.poll() is None:
                    proc.terminate()
                    proc.wait(timeout=5)
                raise RuntimeError(f'看板启动失败。请检查 {log}。')
        self.check_service(service, meta)

    def open_browser(self):
        if self.out.get('url') and not self.args.no_browser and self.native:
            try:
                if sp.run(['/usr/bin/open', self.out['url']], capture_output=True, timeout=15).returncode == 0:
                    self.out['browser_open_requested'] = True
                    return
            except (OSError, sp.TimeoutExpired):
                pass
            self.warn('未能自动打开浏览器，请在浏览器中访问上面提供的地址。')

    def verify_workbuddy(self, source, expected=None):
        self.out['workbuddy_status'] = 'failed'
        result = integration().verify(source, self.wb, self.cli)
        self.integrate(result)
        if expected is not None and (result.get('skills') != expected.get('skills') or
                                     result.get('expert') != expected.get('expert')):
            raise RuntimeError('工作助手配置与刚安装的内容不一致，请检查后重新安装。')
        self.out['workbuddy_status'] = 'partial' if result.get('warnings') or not result.get('expert') else 'configured'

    def restore(self, old, meta, detached, running, changed, switched):
        def attempt(fn):
            try:
                fn()
            except Exception as err:
                self.warn('恢复旧版本时遇到问题。' + str(err))
        if meta.get('autostart') and self.native:
            attempt(self.bootout)
        if switched:
            attempt(self.stop)
        if changed:
            def undo_integration():
                result = integration().rollback(self.wb)
                for message in result.get('warnings', []):
                    self.warn(message)
                if not result.get('ok'):
                    raise RuntimeError(result.get('error') or '请检查工作助手配置。')
            attempt(undo_integration)
        if switched:
            attempt(lambda: self.switch(old))
        for path, before in self.undo.items():
            if before is None:
                attempt(lambda: path.unlink(missing_ok=True))
            else:
                attempt(lambda: safe_write(path, *before))
        if old:
            if detached:
                def reload():
                    if not self.launchctl('bootstrap', self.domain, str(self.plist)):
                        raise RuntimeError('未恢复登录项。')
                    self.await_service(plistlib.loads(self.plist.read_bytes())['EnvironmentVariables']['BOSS_STATION_INSTANCE'])
                attempt(reload)
            if running and not self.running():
                attempt(lambda: self.start(self.meta, port=running['port']))

    def install(self):
        report('正在核对安装文件…')
        manifest = verify_package(SOURCE)
        self.checkpoint()
        prior = self.release_path(self.meta['release']) if self.meta else None
        target = self.release_path(uuid.uuid4().hex)
        meta = dict(owner=OWNER, version=manifest['version'], build=manifest['build'], release=target.name,
                    workbuddy_managed=self.meta.get('workbuddy_managed', False), workbuddy_dir=str(self.wb),
                    desktop=self.meta.get('desktop', False), autostart=False, files=dict(self.meta.get('files', {})))
        old_versions = list(self.meta.get('versions', []))
        meta['versions'] = [target.name] + old_versions[:1]
        self.out.update(version=meta['version'], build=meta['build'])
        managed = switched = detached = False
        previous = self.running()
        try:
            self.prepare(target, manifest)
            report('正在准备知识库和本机资料…')
            self.verify_cli(target)
            self.checkpoint()
            self.plan = dict(owner=OWNER, prior=self.meta.get('release'), target=target.name, files={})
            self.write_scripts(meta)
            self.checkpoint()
            if self.args.no_workbuddy:
                self.out['workbuddy_status'] = 'skipped'
            else:
                report('正在配置工作助手技能和专家…')
                self.out['workbuddy_status'] = 'failed'
                result = integration().install(target, self.wb, self.cli)
                managed = bool(result.get('changed'))
                if result.get('can_fallback') is True and result.get('ok') is False and not managed:
                    for message in result.get('warnings', []):
                        self.warn(message)
                    self.warn(CLI_ONLY_NOTICE)
                    self.out['workbuddy_status'] = 'cli_only'
                else:
                    self.integrate(result)
                    self.verify_workbuddy(target, result)
                    meta['workbuddy_managed'] = True
            # 运行方式与卸载归属分开保存。升级时即使跳过登记也要能卸载旧的受管文件。
            meta['workbuddy_status'] = self.out['workbuddy_status']
            self.checkpoint()
            detached = self.detach()
            if prior:
                self.stop()
            else:
                self.service_info(repair=True)
            self.switch(target)
            switched = True
            self.verify_cli()
            self.save_port(target)
            self.checkpoint()
            if not self.args.no_start:
                report('正在启动看板并核对首页、晨报和知识库…')
                self.start(meta, register=self.native and not self.args.no_autostart, port=self.args.port)
            self.out.update(autostart=meta['autostart'], desktop=meta['desktop'])
            self.checkpoint()
            save(self.marker, meta)
        except Exception:
            self.restore(prior, meta, detached, previous, managed, switched)
            if self.plan is not None:
                self.pending.unlink(missing_ok=True)
            if target.exists() and self.current.resolve() != target:
                shutil.rmtree(self.release_path(target.name), ignore_errors=True)
            raise
        try:
            self.pending.unlink(missing_ok=True)
        except OSError:
            self.warn('未能清理临时安装标记，下次安装时将再次核对。')
        for name in old_versions[1:]:
            try:
                if name not in meta['versions']:
                    self.remove_release(name)
            except Exception:
                self.warn('旧版程序目录未能清理，已保留。')

    def open_or_diagnose(self):
        if not self.meta or not self.current.is_dir():
            raise RuntimeError('未找到已安装的工作台，请先运行“安装老板工作台”。')
        self.verify_cli()
        self.service_info(repair=self.args.action == 'open')
        service = self.running()
        if self.args.action == 'open' and not service:
            self.start(self.meta, port=self.args.port)
        else:
            self.check_service(service, self.meta)
        if self.args.no_workbuddy or self.meta.get('workbuddy_status') == 'skipped':
            self.out['workbuddy_status'] = 'skipped'
        elif self.meta.get('workbuddy_status') == 'cli_only':
            self.out['workbuddy_status'] = 'cli_only'
            self.warn(CLI_ONLY_NOTICE)
        elif self.meta.get('workbuddy_managed'):
            try:
                self.verify_workbuddy(self.current.resolve())
            except Exception as err:
                if self.args.action == 'doctor':
                    raise
                self.warn('请重新安装以修复工作助手配置。' + str(err))

    def uninstall(self):
        if not self.meta:
            self.warn('当前账号没有由本安装器管理的工作台。')
            return
        if not self.args.yes:
            if not sys.stdin.isatty() or input('卸载工作台并保留所有本机资料？输入“卸载”确认：').strip() != '卸载':
                raise RuntimeError('已取消操作。')
        versions = [self.release_path(name) for name in self.meta['versions']]
        prior = self.release_path(self.meta['release'])
        previous = self.running()
        detached = managed = switched = False
        try:
            detached = self.detach()
            self.stop()
            if self.meta.get('workbuddy_managed') and not self.args.no_workbuddy:
                result = integration().uninstall(self.wb)
                managed = bool(result.get('changed'))
                self.integrate(result)
            self.switch(None)
            switched = True
            self.marker.unlink()
        except Exception:
            self.restore(prior, {}, detached, previous, managed, switched)
            raise
        for path in (self.cli, self.root / OPEN, self.root / DIAGNOSE, self.desktop):
            try:
                if str(path) in self.meta.get('files', {}):
                    if self.owned(path):
                        path.unlink()
                    elif path.is_symlink() or path.exists():
                        self.warn(f'已保留修改过的文件 {path}。')
            except OSError as err:
                self.warn(f'未能移除 {path.name}。{err}')
        for release in versions:
            try:
                self.remove_release(release.name)
            except (OSError, ValueError, KeyError, RuntimeError):
                self.warn(f'无法完整核对程序文件，已保留 {release}。')
        self.out.update(autostart=False, desktop=False, started=False, data_preserved=True)
        report(f'已卸载。资料仍保存在 {self.data}。')

    def run(self):
        import fcntl
        self.root.mkdir(parents=True, exist_ok=True)
        with (self.root / '.install.lock').open('ab') as handle:
            try:
                fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                raise RuntimeError('工作台正在执行另一项操作，请稍后重试。') from None
            self.load()
            self.logs.mkdir(parents=True, exist_ok=True)
            try:
                action = self.args.action
                if action == 'install':
                    self.install()
                elif action == 'uninstall':
                    self.uninstall()
                else:
                    self.open_or_diagnose()
                self.out['ok'] = True
                if self.out['url']:
                    report('看板已就绪。' + self.out['url'])
                if action in ('install', 'open'):
                    self.open_browser()
            except Exception as exc:
                self.out.update(ok=False, error=str(exc))
                raise
            finally:
                try:
                    name = {'doctor':'doctor', 'open':'open', 'uninstall':'uninstall'}.get(self.args.action, 'install')
                    self.out['log'] = str(self.logs / (name + '-summary.json'))
                    save(Path(self.out['log']), self.out)
                except OSError:
                    self.warn('本次自检结果未能写入文件。')


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description='本机工作台管理工具')
    parser.add_argument('action', choices=['install', 'open', 'doctor', 'uninstall'])
    parser.add_argument('--port', type=int)
    parser.add_argument('--test-python', help=argparse.SUPPRESS)
    for option in ('yes', 'no-start', 'no-autostart', 'no-desktop', 'no-browser', 'no-workbuddy'):
        parser.add_argument('--' + option, action='store_true')
    args = parser.parse_args()
    out = dict(ok=False, action=args.action, version='', build='', started=False, url='', port=None,
               warnings=[], skills=[], expert=False, workbuddy_status='not_checked', desktop=False,
               autostart=False, browser_open_requested=False)
    try:
        manager = Manager(args, out)
        if args.action == 'install':
            # 只记录取消请求，避免中途打断文件原子替换、助手登记或恢复旧版本。
            def cancel(signum, frame):
                manager.cancelled = True
            for signum in (signal.SIGHUP, signal.SIGTERM, signal.SIGINT):
                signal.signal(signum, cancel)
        manager.run()
    except Exception as exc:
        out.update(ok=False, error=str(exc))
        report('未能完成操作。' + str(exc), file=sys.stderr)
    report('BOSS_INSTALL_SUMMARY=' + json.dumps(out, ensure_ascii=False, separators=(',', ':')))
    return 0 if out['ok'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
