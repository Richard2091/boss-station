"""向工作助手登记这份工作台。只管理有本版归属清单、且内容未被另行修改的目录。

由安装管理器持有安装锁。回退点仅保留在同一安装进程内，避免把旧技能副本
或其他插件的登记信息另存到工作助手能扫描的目录。
"""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import shlex
import tempfile
from typing import NamedTuple

SKILLS = (
    "boss-station", "boss-knowledge", "boss-draft-confirm", "boss-intel-brief",
    "boss-investment-memo", "boss-morning-brief", "boss-schedule",
    "chamber-trilingual-speech", "chamber-weekly-digest",
)
EXPERT = "chairman-office"
MEMBERS = (
    "chairman-office-team-lead", "executive-secretary", "message-gatekeeper",
    "property-advisor", "mining-advisor", "strategy-advisor", "indonesia-business-advisor",
    "investment-analyst", "legal-compliance", "chamber-secretary", "trilingual-translator",
)
MARKER = ".installed-by-boss-station"
FORMAT = "boss-station-macos-1"
MARKET = Path("plugins/marketplaces/my-experts")
MANIFEST = MARKET / ".codebuddy-plugin/marketplace.json"
EXPERT_DIR = MARKET / "plugins" / EXPERT
PLUGIN = ".codebuddy-plugin/plugin.json"
ASSETS = (PLUGIN, "settings.json", "avatars/team.png", *(f"agents/{m}.md" for m in MEMBERS),
          *(f"avatars/{m}.png" for m in MEMBERS))
Files = dict[str, bytes]


class Conflict(ValueError):
    """已有项目不归工作台或内容已更改，保留原样。"""


class Change(NamedTuple):
    name: str
    before: Files | bytes | None
    after: Files | bytes | None


_last: dict[Path, list[Change]] = {}


def _json(obj: object) -> bytes:
    return (json.dumps(obj, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode("utf-8")


def _path(home: Path, name: str) -> Path:
    relative = MANIFEST if name == "market" else EXPERT_DIR if name == EXPERT else Path("skills") / name
    path = home
    if home.is_symlink() or home.exists() and not home.is_dir():
        raise Conflict("配置目录为链接或普通文件")
    for folder in relative.parts:
        path = path / folder
        if path.is_symlink() or path.exists() and path != home / relative and not path.is_dir():
            raise Conflict("路径含链接或同名文件")
    return path


def _hashes(files: Files) -> dict[str, str]:
    return {k: hashlib.sha256(v).hexdigest() for k, v in files.items() if k != MARKER}


def _registration(meta: dict) -> dict:
    return {"name": EXPERT, "source": "./plugins/" + EXPERT,
            "version": meta["version"], "description": meta["description"]}


def _source(source: Path, cli: Path) -> dict[str, Files]:
    if not cli.is_absolute() or any(c in str(cli) for c in "\r\n\x00"):
        raise ValueError("工作台入口必须为有效的绝对路径")
    root = source / "workbuddy"
    payload: dict[str, Files] = {}
    for name in (*SKILLS, EXPERT):
        folder = root / ("experts" if name == EXPERT else "skills") / name
        files: Files = {}
        for rel in ASSETS if name == EXPERT else ("SKILL.md",):
            path = folder / rel
            if not path.is_file() or path.is_symlink():
                raise ValueError(f"安装包缺少原始文件 {name}/{rel}")
            if rel.endswith(".md"):
                text = path.read_text("utf-8-sig")
                ident = name if rel == "SKILL.md" else path.stem
                if not text.startswith(f"---\nname: {ident}\n") or "__BOSS_CLI__" not in text:
                    raise ValueError(f"工作助手模板无效 {name}/{rel}")
                files[rel] = text.replace("__BOSS_CLI__", shlex.quote(str(cli))).encode("utf-8")
            else:
                files[rel] = path.read_bytes()
        marker = {"format": FORMAT, "name": name, "files": _hashes(files)}
        if name == EXPERT:
            meta = json.loads(files[PLUGIN])
            if (meta.get("name") != EXPERT or meta.get("agentName") != MEMBERS[0]
                    or [m["id"] for m in meta["members"]] != list(MEMBERS)
                    or json.loads(files["settings.json"]).get("agent") != MEMBERS[0]):
                raise ValueError("专家清单与安装包不匹配")
            marker["entry"] = _registration(meta)
        files[MARKER] = _json(marker)
        payload[name] = files
    return payload


def _owned(path: Path, name: str) -> Files | None:
    if not path.exists():
        return None
    marker = path / MARKER
    if (not path.is_dir() or marker.is_symlink() or not marker.is_file()
            or marker.stat().st_size > 100_000):
        raise Conflict("同名项目没有本版安装标识")
    raw = marker.read_bytes()
    try:
        record = json.loads(raw)
    except ValueError as e:
        raise Conflict("同名项目使用其他安装标识") from e
    rels = ASSETS if name == EXPERT else ("SKILL.md",)
    if (not isinstance(record, dict) or record.get("format") != FORMAT or record.get("name") != name
            or not isinstance(record.get("files"), dict) or set(record["files"]) != set(rels)):
        raise Conflict("同名项目的安装标识不同")
    # 不信任归属清单里的路径。只检查已知文件及其父目录，遇到用户新增的内容即保留。
    folders = {Path(k).parent.as_posix() for k in rels} | {"."}
    allowed = set(rels) | folders | {MARKER}
    for folder in sorted(folders, key=lambda d: d != "."):
        parent = path / folder
        if parent.is_symlink() or not parent.is_dir():
            raise Conflict("已安装目录发生变化")
        for child in parent.iterdir():
            # 访达浏览目录时会自动生成此文件。只忽略普通文件，链接和同名目录仍受保护。
            if child.name == ".DS_Store" and not child.is_symlink() and child.is_file():
                continue
            if child.is_symlink() or child.relative_to(path).as_posix() not in allowed:
                raise Conflict("已安装目录含新增内容")
    files = {MARKER: raw}
    for rel in rels:
        item = path / rel
        if not item.is_file() or item.stat().st_size > 10_000_000:
            raise Conflict("已安装文件发生变化")
        files[rel] = item.read_bytes()
    if record["files"] != _hashes(files):
        raise Conflict("已安装内容经过修改")
    if name == EXPERT and record.get("entry") != _registration(json.loads(files[PLUGIN])):
        raise Conflict("专家登记信息发生变化")
    return files


def _catalog(raw: bytes | None) -> dict:
    if raw is None:
        return {"name": "my-experts", "description": "我的专家", "plugins": []}
    try:
        data = json.loads(raw.decode("utf-8-sig"))
        if (not isinstance(data, dict) or not isinstance(data.get("plugins", []), list)
                or any(not isinstance(m, dict) for m in data.get("plugins", []))):
            raise ValueError
        data.setdefault("plugins", [])
        _json(data)
        return data
    except ValueError as e:
        raise Conflict("已有的专家市场清单格式异常") from e


def _read(home: Path, name: str) -> Files | bytes | None:
    path = _path(home, name)
    if name != "market":
        return _owned(path, name)
    if not path.exists():
        return None
    if not path.is_file() or path.stat().st_size > 10_000_000:
        raise Conflict("专家市场清单不可读取")
    return path.read_bytes()


def _expert_changes(home: Path, new: Files | None) -> list[Change]:
    current = _read(home, EXPERT)
    if current is None and new is None:
        return []
    raw = _read(home, "market")
    data = _catalog(raw)
    plugins = data["plugins"]
    matches = [x for x in plugins if x.get("name") == EXPERT]
    if matches and (not current or matches != [json.loads(current[MARKER])["entry"]]):
        raise Conflict("同名专家登记来自其他来源或已被修改")
    updated = json.loads(new[MARKER])["entry"] if new else None
    if matches:
        idx = plugins.index(matches[0])
        if updated:
            plugins[idx] = updated
        else:
            plugins.pop(idx)
    elif updated:
        plugins.append(updated)
    result = []
    if current != new:
        result.append(Change(EXPERT, current, new))
    if matches != ([updated] if updated else []):
        result.append(Change("market", raw, _json(data)))
    return result if new else list(reversed(result))


def _apply(home: Path, change: Change) -> None:
    name, before, after = change
    path = _path(home, name)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".boss-install-", dir=home) as tmp:
        stage = Path(tmp) / "new"
        old = Path(tmp) / "old"
        if name == "market":
            if after is not None:
                stage.write_bytes(after)
                stage.chmod(path.stat().st_mode & 0o777 if path.exists() else 0o600)
            if _read(home, name) != before:
                raise Conflict("专家清单在安装时被修改，请关闭编辑后再试")
            if after is None:
                path.unlink()
            else:
                stage.replace(path)
            return
        if after is not None:
            for rel, content in after.items():
                target = stage / rel
                target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
                target.write_bytes(content)
                target.chmod(0o600)
        if _read(home, name) != before:
            raise Conflict("工作助手文件在安装时被修改，请关闭编辑后再试")
        if before is not None:
            path.rename(old)
        try:
            if after is not None:
                stage.rename(path)
        except BaseException:
            if before is not None:
                old.rename(path)
            raise


def _result() -> dict:
    return {"ok": False, "warnings": [], "skills": [], "expert": False, "changed": False,
            "can_fallback": False}


def _undo(home: Path, changes: list[Change]) -> dict:
    result = _result()
    for name, before, after in reversed(changes):
        try:
            _apply(home, Change(name, after, before))
            result["changed"] = True
        except (OSError, ValueError) as exc:
            result["warnings"].append(f"已保留意外变更，无法回退 {name}（{exc}）")
    result["ok"] = not result["warnings"]
    return result


def rollback(home: Path) -> dict:
    """仅供同一进程的安装管理器在后续验收失败时调用。"""
    return _undo(home, _last.pop(home, []))


def _commit(home: Path, changes: list[Change], result: dict, *, installing: bool) -> dict:
    done = []
    try:
        for change in changes:
            _apply(home, change)
            done.append(change)
    except (OSError, ValueError) as exc:
        result.update(skills=[], expert=False, ok=False)
        result["warnings"].append(f"未能完成工作助手配置（{exc}）")
        undo = _undo(home, done)
        result["warnings"].extend(undo["warnings"])
        if installing and undo["ok"] and isinstance(exc, (OSError, Conflict)):
            # 出错的那一步也可能已替换文件（例如清理临时目录时失败）。
            # 只有连同该步全都能读回原值时，才允许安装器改用本机命令。
            try:
                result["can_fallback"] = all(_read(home, c.name) == c.before for c in [*done, change])
            except (OSError, ValueError, KeyError, TypeError, AttributeError):
                pass
            if not result["can_fallback"]:
                result["warnings"].append("无法确认工作助手配置已恢复原样，请检查后再试。")
        return result
    result.update(ok=True, changed=bool(done))
    if done:
        _last[home] = done
    return result


def _configure(source: Path | None, home: Path, cli: Path | None, check: bool = False) -> dict:
    result = _result()
    if not check:
        _last.pop(home, None)
    try:
        payload = _source(source, cli) if source is not None else {}
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as exc:
        result["warnings"].append(f"工作助手模板校验失败（{exc}）")
        return result
    changes = []
    for name in SKILLS:
        try:
            current, new = _read(home, name), payload.get(name)
            if current != new:
                if check:
                    raise Conflict("未安装或版本不同")
                changes.append(Change(name, current, new))
            if current or new:
                result["skills"].append(name)
        except (OSError, Conflict) as exc:
            result["warnings"].append(f"已跳过技能 {name}（{exc}）")
    if source is not None and not result["skills"]:
        result["warnings"].append("没有可用的工作台技能，已保留原有配置")
        result["can_fallback"] = not check
        return result
    try:
        expert = _expert_changes(home, payload.get(EXPERT))
        if check and expert:
            raise Conflict("专家文件或登记尚未就绪")
        changes.extend(expert)
        result["expert"] = bool(payload or expert)
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as exc:
        result["warnings"].append(f"已跳过董事长办公室（{exc}）")
    # 卸载和安装一样，需支持管理器在最后一步失败时原样恢复。
    return _commit(home, changes, result, installing=source is not None and not check)


def install(source: Path, home: Path, cli: Path) -> dict:
    return _configure(source, home, cli)


def verify(source: Path, home: Path, cli: Path) -> dict:
    """只校验本机文件与市场登记，不能证明对话端已经热加载。"""
    return _configure(source, home, cli, check=True)


def uninstall(home: Path) -> dict:
    """返回实际移除的技能名称和专家状态，保留用户新增或编辑过的项目。"""
    return _configure(None, home, None)
