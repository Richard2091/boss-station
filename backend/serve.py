"""一键安装后的启动器：无窗口运行后端。

    pythonw serve.py          # Windows 开机自启用：后台启动（已在运行就什么都不做）
    pythonw serve.py --open   # Windows 桌面图标用：没运行就启动，然后打开工作台页面
    python serve.py           # macOS：由 launchd（~/Library/LaunchAgents/com.boss-station.workbench.plist）运行

- 端口：backend/.env 里的 PORT（默认 8000），只监听 127.0.0.1，不对局域网开放。
- 日志：backend/logs/backend.log（超过 5MB 自动轮换一份）。
- 进程号：backend/logs/backend.pid（卸载程序用它停掉后端）。
"""
from __future__ import annotations

import json
import os
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

HERE = Path(__file__).resolve().parent
LOG_DIR = HERE / "logs"


def read_env() -> dict[str, str]:
    env: dict[str, str] = {}
    path = HERE / ".env"
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, _, v = line.partition("=")
                env[k.strip()] = v.strip()
    return env


def is_ours_running(port: int) -> bool:
    """端口上跑的是不是老板工作台（不是别的程序占了端口）。"""
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=1.5) as r:
            return json.loads(r.read().decode("utf-8")).get("status") == "ok"
    except Exception:
        return False


def open_when_ready(url: str, port: int, timeout: float = 60) -> None:
    end = time.time() + timeout
    while time.time() < end:
        if is_ours_running(port):
            webbrowser.open(url)
            return
        time.sleep(0.5)


def main() -> int:
    os.chdir(HERE)
    sys.path.insert(0, str(HERE))
    port = int(os.environ.get("BOSS_PORT") or read_env().get("PORT") or 8000)
    want_open = "--open" in sys.argv[1:]
    url = f"http://127.0.0.1:{port}/"

    if is_ours_running(port):
        if want_open:
            webbrowser.open(url)
        return 0

    LOG_DIR.mkdir(exist_ok=True)
    log_path = LOG_DIR / "backend.log"
    if log_path.exists() and log_path.stat().st_size > 5 * 1024 * 1024:
        log_path.replace(LOG_DIR / "backend.log.1")
    # 没有控制台时（Windows 的 pythonw、macOS 的 launchd / nohup）把输出写进日志文件
    if (sys.stdout is None or sys.stderr is None or "pythonw" in Path(sys.executable).name.lower()
            or not sys.stdout.isatty()):
        log = open(log_path, "a", encoding="utf-8", buffering=1)
        sys.stdout = sys.stderr = log
    (LOG_DIR / "backend.pid").write_text(str(os.getpid()), encoding="utf-8")
    print(f"[{time.strftime('%Y-%m-%d %H:%M:%S')}] 老板工作台启动：{url}", flush=True)

    if want_open:
        threading.Thread(target=open_when_ready, args=(url, port), daemon=True).start()

    import uvicorn

    try:
        uvicorn.run("app.main:app", host="127.0.0.1", port=port, log_level="info")
    finally:
        try:
            pid_file = LOG_DIR / "backend.pid"
            if pid_file.read_text(encoding="utf-8").strip() == str(os.getpid()):
                pid_file.unlink()
        except OSError:
            pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
