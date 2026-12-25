"""从已提交的客户版文件白名单构建可复现的苹果电脑安装包，不采集个人资料。"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
from pathlib import Path
import re
import shutil
import stat
import subprocess
import tarfile
import tempfile
from urllib.parse import quote
from urllib.request import urlopen
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SOURCE = "packaging/macos/"
NAME = "老板工作台"
RELEASE = "20261215"
PYTHON = "3.13.18"
RUNTIMES = {
    "arm64": ("aarch64", "d48c41b0e03bb060c3a87e18b00e4b1947671fb0286fa6c9066e1637f40c82c8"),
    "x86_64": ("x86_64", "f42a1c210e73a27dcbecb5bafc0ef6733b5d9f2606c73fc714ecef3e3428cfc0"),
}
CORE = "__init__ agenda api chamber cli desktop intel library store".split()
WEB = "index.html app.js styles.css globe.js mark.svg".split()
SKILLS = ("boss-station boss-knowledge boss-draft-confirm boss-intel-brief boss-investment-memo "
          "boss-morning-brief boss-schedule chamber-trilingual-speech chamber-weekly-digest").split()
MEMBERS = ("chairman-office-team-lead executive-secretary message-gatekeeper property-advisor mining-advisor "
           "strategy-advisor indonesia-business-advisor investment-analyst legal-compliance chamber-secretary "
           "trilingual-translator").split()
LICENSES = ("bdb bzip2 cpython expat fontconfig freetype libedit libffi liblzma libuuid libX11 libXau libxcb "
            "libXft libXrender mpdecimal ncurses openssl-3 sqlite tcl tix zlib-ng zlib zstd").split()


def files() -> dict[str, str]:
    mapping = {f"core/{name}.py": f"core/{name}.py" for name in CORE}
    mapping.update({f"web/desktop/{name}": f"web/{name}" for name in WEB})
    for name in ("manager.py", "bootstrap.sh", "integration.py"):
        mapping[SOURCE + name] = "installer/" + name
    names = ["安装老板工作台.command", "打开老板工作台.command", "卸载老板工作台.command",
             "发给WorkBuddy安装.md", "第三方组件说明.txt"]
    names.extend(f"licenses/LICENSE.{name}.txt" for name in LICENSES)
    names.extend(f"workbuddy/skills/{name}/SKILL.md" for name in SKILLS)
    expert = "workbuddy/experts/chairman-office/"
    names.extend(expert + rel for rel in (".codebuddy-plugin/plugin.json", "settings.json", "avatars/team.png"))
    for name in MEMBERS:
        names.extend((expert + f"agents/{name}.md", expert + f"avatars/{name}.png"))
    mapping.update({SOURCE + name: name for name in names})
    if len(mapping) != len({path.casefold() for path in mapping.values()}):
        raise ValueError("发行文件路径重名")
    return mapping


def git(*args: str) -> bytes:
    # 归档也会走 Git 的工作树换行转换，避免继承构建机的全局设置。
    return subprocess.check_output(["git", "-c", "core.autocrlf=false", "-c", "core.eol=lf", *args], cwd=ROOT)


def committed_files(revision: str) -> dict[str, bytes]:
    mapping = files()
    # 从版本库对象取原始字节，不受本机换行符、未跟踪文件和旧版工作目录影响。
    raw = git("archive", "--format=tar", revision, "--", *mapping)
    results = {}
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:") as tree:
        for entry in tree:
            if entry.isdir():
                continue
            if not entry.isfile() or entry.name not in mapping:
                raise ValueError(f"发行清单以外的源文件 {entry.name}")
            target = mapping[entry.name]
            content = tree.extractfile(entry).read()
            if not content:
                raise ValueError(f"发行文件为空 {target}")
            if target.endswith((".sh", ".command")) and (b"\r" in content or not content.startswith(b"#!/bin/bash\n")):
                raise ValueError(f"苹果脚本首行或换行符错误 {target}")
            results[target] = content
    missing = set(mapping.values()) - results.keys()
    if missing:
        raise ValueError(f"尚未提交以下发行文件 {sorted(missing)}")
    return results


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def runtime(arch: str, cache: Path, download: bool) -> bytes:
    machine, expected = RUNTIMES[arch]
    name = f"cpython-{PYTHON}+{RELEASE}-{machine}-apple-darwin-install_only_stripped.tar.gz"
    path = cache / name
    if not path.exists():
        if not download:
            raise FileNotFoundError(f"缺少 {name}，首次构建请加 --download 获取已锁定的运行环境")
        cache.mkdir(parents=True, exist_ok=True)
        url = f"https://github.com/astral-sh/python-build-standalone/releases/download/{RELEASE}/{quote(name)}"
        with tempfile.TemporaryDirectory(dir=cache) as folder:
            incoming = Path(folder) / name
            with urlopen(url, timeout=120) as response, incoming.open("xb") as output:
                shutil.copyfileobj(response, output)
            if digest(incoming.read_bytes()) != expected:
                raise ValueError(f"下载文件校验未通过 {name}")
            incoming.replace(path)
    data = path.read_bytes()
    if digest(data) != expected:
        raise ValueError(f"本机运行环境校验失败，请检查 {path}")
    return data


def write_archive(target: Path, payload: dict[str, bytes], version: str, build: str) -> str:
    payload = {**payload, "build.txt": (build + "\n").encode()}
    manifest = {"schema": 1, "version": version, "build": build,
                "files": {name: digest(content) for name, content in sorted(payload.items())}}
    payload["manifest.json"] = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode()
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as folder:
        temp = Path(folder) / target.name
        with zipfile.ZipFile(temp, mode="x") as z:
            for name, content in sorted(payload.items()):
                info = zipfile.ZipInfo(f"{NAME}/{name}", date_time=(2026, 12, 15, 0, 0, 0))
                info.create_system = 3
                info.external_attr = (stat.S_IFREG | (0o755 if name.endswith((".sh", ".command")) else 0o644)) << 16
                mode = zipfile.ZIP_STORED if name.endswith((".tar.gz", ".png")) else zipfile.ZIP_DEFLATED
                z.writestr(info, content, compress_type=mode, compresslevel=9 if mode else None)
        with zipfile.ZipFile(temp) as z:
            if z.testzip() or set(z.namelist()) != {f"{NAME}/{n}" for n in payload}:
                raise ValueError("压缩包回读失败")
        checksum = digest(temp.read_bytes())
        temp.replace(target)
        sidecar = target.with_suffix(".zip.sha256")
        (Path(folder) / sidecar.name).write_text(f"{checksum}  {target.name}\n", encoding="utf-8", newline="\n")
        (Path(folder) / sidecar.name).replace(sidecar)
    return checksum


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--download", action="store_true", help="缓存缺失时下载锁定的双架构运行环境")
    args = parser.parse_args()
    revision = git("rev-parse", "HEAD").decode().strip()
    build = git("rev-parse", "--short", revision).decode().strip()
    payload = committed_files(revision)
    version = re.search(rb'(?m)^__version__ = "([0-9.]+)"', payload["core/__init__.py"])[1].decode()
    for arch, (_, expected) in RUNTIMES.items():
        if expected.encode() not in payload["installer/bootstrap.sh"]:
            raise RuntimeError("启动脚本与构建脚本的运行环境版本不同")
        payload[f"runtime/{arch}.tar.gz"] = runtime(arch, ROOT / ".local-check/runtime", args.download)
    target = ROOT / "dist" / f"{NAME}-macOS-{version}-{build}.zip"
    checksum = write_archive(target, payload, version, build)
    print(f"客户包 {target}\n共 {len(payload) + 2} 个文件，{target.stat().st_size:,} 字节\nSHA256 {checksum}")


if __name__ == "__main__":
    main()
