"""一键全链路测试：独立测试库 + 临时后端 + API 测试 + MCP 12 工具测试。

用法：python run_tests.py            # 跑 API + MCP
      python run_tests.py --api-only # 只跑 API

流程：
  1. 新建临时 SQLite 测试库（不碰开发库 boss_workbench.db）
  2. 导入 default + retail 两个租户的种子数据
  3. 在随机空闲端口启动 uvicorn
  4. 运行 test_api.py，再运行 ../mcp-server/test-client.js
  5. 关闭服务、删除测试库
"""
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import httpx

for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8", errors="replace")

BACKEND = Path(__file__).resolve().parent
MCP_DIR = BACKEND.parent / "mcp-server"


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def wait_healthy(base: str, timeout: float = 30) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            if httpx.get(f"{base}/health", timeout=2).status_code == 200:
                return True
        except httpx.HTTPError:
            pass
        time.sleep(0.5)
    return False


def main() -> int:
    api_only = "--api-only" in sys.argv
    tmpdir = Path(tempfile.mkdtemp(prefix="boss_test_"))
    db_path = tmpdir / "test.db"
    port = free_port()
    base = f"http://127.0.0.1:{port}"

    env = {
        **os.environ,
        "DATABASE_URL": f"sqlite:///{db_path.as_posix()}",
        "PYTHONIOENCODING": "utf-8",
        "PYTHONUTF8": "1",
        "WORKBENCH_API_BASE": base,
    }
    py = sys.executable
    server = None
    results: list[tuple[str, int]] = []

    try:
        for args in (["seed.py"], ["seed.py", "retail"]):
            subprocess.run([py, *args], cwd=BACKEND, env=env, check=True)

        server = subprocess.Popen(
            [py, "-m", "uvicorn", "app.main:app", "--port", str(port)],
            cwd=BACKEND, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        if not wait_healthy(base):
            print(f"后端未能在 {base} 启动")
            return 1
        print(f"测试后端已启动：{base}（测试库 {db_path}）\n")

        results.append(("API", subprocess.run([py, "test_api.py", base], cwd=BACKEND, env=env).returncode))

        if not api_only:
            if not (MCP_DIR / "node_modules").exists():
                print("\n跳过 MCP 测试：请先在 mcp-server 目录执行 npm install")
                results.append(("MCP", 1))
            else:
                print()
                results.append(("MCP", subprocess.run(["node", "test-client.js"], cwd=MCP_DIR, env=env).returncode))
    finally:
        if server:
            server.terminate()
            try:
                server.wait(timeout=10)
            except subprocess.TimeoutExpired:
                server.kill()
        # Windows 上进程结束后文件句柄释放略有延迟，重试几次
        for _ in range(10):
            shutil.rmtree(tmpdir, ignore_errors=True)
            if not tmpdir.exists():
                break
            time.sleep(0.5)
        else:
            print(f"提示：测试库目录未能删除，可手动清理 {tmpdir}")

    print("\n==== 汇总 ====")
    for name, code in results:
        print(f"{'PASS' if code == 0 else 'FAIL'}  {name}")
    return 0 if results and all(code == 0 for _, code in results) else 1


if __name__ == "__main__":
    sys.exit(main())
