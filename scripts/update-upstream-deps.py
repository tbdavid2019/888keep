#!/usr/bin/env python3
"""檢查並套用 888keep 每週相容上游 Node.js 與 pnpm 套件更新。"""

from __future__ import annotations

import json
import os
import re
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parents[1]
PACKAGE = ROOT / "package.json"
LOCKFILE = ROOT / "pnpm-lock.yaml"
WORKSPACE_YAML = ROOT / "pnpm-workspace.yaml"
NVMRC = ROOT / ".nvmrc"
CHANGELOG = ROOT / "CHANGELOG.md"

NODE_INDEX_URL = "https://nodejs.org/dist/index.json"

ALIGNED_FAMILIES: dict[str, tuple[str, ...]] = {
    "tiptap": (
        "@tiptap/extension-character-count",
        "@tiptap/extension-link",
        "@tiptap/extension-placeholder",
        "@tiptap/pm",
        "@tiptap/react",
        "@tiptap/starter-kit",
    ),
    "react": ("react", "react-dom"),
    "radix-toggle": ("@radix-ui/react-toggle", "@radix-ui/react-toggle-group"),
}


def fetch_json(url: str, timeout: int = 30) -> Any:
    req = Request(url, headers={"User-Agent": "888keep-upstream-updater"})
    with urlopen(req, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


def parse_semver(version: str) -> tuple[int, int, int, str] | None:
    match = re.fullmatch(r"v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?", version.strip())
    if not match:
        return None
    return (
        int(match.group(1)),
        int(match.group(2)),
        int(match.group(3)),
        match.group(4) or "",
    )


def split_spec(spec: str) -> tuple[str, str] | None:
    stripped = spec.strip()
    if stripped.startswith(("^", "~")):
        prefix, raw = stripped[0], stripped[1:]
    else:
        prefix, raw = "", stripped
    if parse_semver(raw) is None:
        return None
    return prefix, raw


def find_latest_node_in_major(major: int, index_entries: list[dict[str, Any]]) -> str | None:
    best_tuple: tuple[int, int, int] | None = None
    best_version: str | None = None
    prefix = f"v{major}."
    for entry in index_entries:
        raw = str(entry.get("version", ""))
        if not raw.startswith(prefix):
            continue
        parsed = parse_semver(raw)
        if not parsed or parsed[3]:
            continue
        if best_tuple is None or parsed[:3] > best_tuple:
            best_tuple = parsed[:3]
            best_version = f"{parsed[0]}.{parsed[1]}.{parsed[2]}"
    return best_version


def update_node_runtime() -> tuple[str, str] | None:
    if not NVMRC.exists():
        return None
    current = NVMRC.read_text(encoding="utf-8").strip()
    parsed = parse_semver(current)
    if not parsed or parsed[3]:
        raise ValueError(f"Unsupported .nvmrc version: {current!r}")
    latest = find_latest_node_in_major(parsed[0], fetch_json(NODE_INDEX_URL))
    if not latest:
        return None
    parsed_latest = parse_semver(latest)
    if not parsed_latest or parsed_latest[:3] <= parsed[:3]:
        return None
    NVMRC.write_text(f"{latest}\n", encoding="utf-8")
    return current, latest


def read_workspace_policy() -> tuple[int, set[str]]:
    min_age = 1440
    patched: set[str] = set()
    if not WORKSPACE_YAML.exists():
        return min_age, patched
    in_patched = False
    for line in WORKSPACE_YAML.read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if stripped.startswith("minimumReleaseAge:"):
            raw_val = stripped.split(":", 1)[1].strip()
            if raw_val.isdigit():
                min_age = int(raw_val)
            in_patched = False
            continue
        if stripped == "patchedDependencies:":
            in_patched = True
            continue
        if not line.startswith((" ", "\t")):
            in_patched = False
            continue
        if in_patched:
            m = re.match(r"^\s+(['\"]?)([^'\"]+?)\1\s*:", line)
            if m:
                key = m.group(2)
                if "@" in key.lstrip("@"):
                    pkg_name = key.rsplit("@", 1)[0]
                else:
                    pkg_name = key
                patched.add(pkg_name)
    return min_age, patched


def npm_view_times(package_name: str) -> dict[str, str]:
    result = subprocess.run(
        ["npm", "view", package_name, "time", "--json"],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
        timeout=30,
    )
    data = json.loads(result.stdout.strip() or "{}")
    return data if isinstance(data, dict) else {}


def eligible_versions(
    package_name: str,
    min_age_minutes: int,
    now_utc: datetime | None = None,
) -> list[str]:
    times = npm_view_times(package_name)
    now = now_utc or datetime.now(timezone.utc)
    cutoff = now - timedelta(minutes=min_age_minutes)
    out: list[str] = []
    for ver, ts in times.items():
        if ver in ("created", "modified"):
            continue
        parsed = parse_semver(ver)
        if not parsed or parsed[3]:
            continue
        try:
            pub_dt = datetime.fromisoformat(str(ts).replace("Z", "+00:00"))
        except ValueError:
            continue
        if pub_dt <= cutoff:
            out.append(ver)
    return out


def npm_view_versions(package_name: str) -> list[str]:
    result = subprocess.run(
        ["npm", "view", package_name, "versions", "--json"],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
        timeout=30,
    )
    data = json.loads(result.stdout.strip() or "[]")
    return data if isinstance(data, list) else [str(data)]


def get_locked_versions() -> dict[str, str]:
    result = subprocess.run(
        ["pnpm", "list", "--depth=0", "--json"],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
        timeout=60,
    )
    data = json.loads(result.stdout or "[]")
    locked: dict[str, str] = {}
    items = data if isinstance(data, list) else [data]
    for entry in items:
        for sec in ("dependencies", "devDependencies"):
            for pkg_name, meta in (entry.get(sec) or {}).items():
                if isinstance(meta, dict) and meta.get("version"):
                    locked[pkg_name] = str(meta["version"])
    return locked


def is_compatible_update(
    prefix: str,
    current_base: str,
    locked_version: str | None,
    latest: str,
) -> tuple[bool, str | None]:
    cur = parse_semver(current_base)
    lat = parse_semver(latest)
    if not cur or not lat or lat[3]:
        return False, None

    if prefix == "~":
        if lat[:2] != cur[:2]:
            return False, f"{locked_version or current_base} -> {latest}"
    elif cur[0] == 0:
        if lat[:2] != cur[:2]:
            return False, f"{locked_version or current_base} -> {latest}"
    elif lat[0] != cur[0]:
        return False, f"{locked_version or current_base} -> {latest}"

    baseline = parse_semver(locked_version) if locked_version else cur
    if baseline and lat[:3] > baseline[:3]:
        return True, None
    return False, None


def latest_eligible_compatible(
    pkg_name: str,
    prefix: str,
    current_base: str,
    locked_version: str | None,
    min_age_minutes: int,
) -> tuple[str | None, str | None]:
    vers = eligible_versions(pkg_name, min_age_minutes)
    compat = []
    highest_all: str | None = None
    highest_t = (-1, -1, -1)
    for v in vers:
        p = parse_semver(v)
        if not p:
            continue
        if p[:3] > highest_t:
            highest_t = p[:3]
            highest_all = v
        ok, _ = is_compatible_update(prefix, current_base, locked_version, v)
        if ok:
            compat.append(v)
    if compat:
        return max(compat, key=lambda s: parse_semver(s)[:3]), None  # type: ignore[index]
    if highest_all and highest_all != (locked_version or current_base):
        _, reason = is_compatible_update(prefix, current_base, locked_version, highest_all)
        if reason:
            return None, reason
    return None, None


def find_common_compatible_version(
    pkg_names: tuple[str, ...],
    specs: dict[str, tuple[str, str]],
    locked: dict[str, str],
    min_age_minutes: int,
) -> tuple[str | None, list[tuple[str, str]]]:
    first_pkg = pkg_names[0]
    first_prefix, first_base = specs[first_pkg]
    first_locked = locked.get(first_pkg)
    version_sets: list[set[str]] = []
    latest_per_pkg: dict[str, str] = {}

    for pkg in pkg_names:
        prefix, base = specs[pkg]
        locked_v = locked.get(pkg)
        all_vers = eligible_versions(pkg, min_age_minutes)
        compat: set[str] = set()
        best_v = ""
        best_t = (-1, -1, -1)
        for v in all_vers:
            p = parse_semver(v)
            if not p or p[3]:
                continue
            if p[:3] > best_t:
                best_t = p[:3]
                best_v = v
            ok, _ = is_compatible_update(prefix or first_prefix, base, locked_v or first_locked, v)
            if ok:
                compat.add(v)
        latest_per_pkg[pkg] = best_v
        version_sets.append(compat)

    common = set.intersection(*version_sets) if version_sets else set()
    if common:
        best_common = max(common, key=lambda s: parse_semver(s)[:3])  # type: ignore[index]
        return best_common, []

    skipped: list[tuple[str, str]] = []
    for pkg, lat in latest_per_pkg.items():
        prefix, base = specs[pkg]
        locked_v = locked.get(pkg)
        if lat and lat != (locked_v or base):
            _, reason = is_compatible_update(prefix, base, locked_v, lat)
            if reason:
                skipped.append((pkg, reason))
    return None, skipped


def update_pnpm_packages() -> tuple[list[tuple[str, str, str, str]], list[tuple[str, str]]]:
    min_age, patched_packages = read_workspace_policy()
    package = json.loads(PACKAGE.read_text(encoding="utf-8"))
    locked = get_locked_versions()
    updated: list[tuple[str, str, str, str]] = []
    skipped_majors: list[tuple[str, str]] = []
    handled: set[str] = set()

    deps = package.get("dependencies", {})
    for family_name in ("tiptap", "react", "radix-toggle"):
        members = ALIGNED_FAMILIES[family_name]
        if all(m in deps for m in members):
            if any(m in patched_packages for m in members):
                handled.update(members)
                continue
            parsed_specs: dict[str, tuple[str, str]] = {}
            valid = True
            for m in members:
                sp = split_spec(deps[m])
                if not sp:
                    valid = False
                    break
                parsed_specs[m] = sp
            if not valid:
                continue
            handled.update(members)
            target, fam_skipped = find_common_compatible_version(members, parsed_specs, locked, min_age)
            skipped_majors.extend(fam_skipped)
            if target:
                for m in members:
                    prefix, base = parsed_specs[m]
                    old_v = locked.get(m) or base
                    deps[m] = f"{prefix}{target}"
                    updated.append(("dependencies", m, old_v, target))

    for section in ("dependencies", "devDependencies"):
        sec_deps = package.get(section, {})
        for pkg_name, spec in list(sec_deps.items()):
            if pkg_name in handled:
                continue
            if pkg_name in patched_packages:
                skipped_majors.append((pkg_name, f"pinned by patchedDependencies ({locked.get(pkg_name) or spec})"))
                continue
            split = split_spec(spec)
            if not split:
                continue
            prefix, base = split
            locked_ver = locked.get(pkg_name)
            target, skipped = latest_eligible_compatible(pkg_name, prefix, base, locked_ver, min_age)
            if skipped:
                skipped_majors.append((pkg_name, skipped))
            if target:
                sec_deps[pkg_name] = f"{prefix}{target}"
                updated.append((section, pkg_name, locked_ver or base, target))

    if updated:
        orig_pkg_text = PACKAGE.read_text(encoding="utf-8")
        orig_lock_text = LOCKFILE.read_text(encoding="utf-8") if LOCKFILE.exists() else None
        PACKAGE.write_text(json.dumps(package, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        try:
            subprocess.run(["pnpm", "install", "--no-frozen-lockfile"], cwd=ROOT, check=True, timeout=300)
        except subprocess.CalledProcessError:
            PACKAGE.write_text(orig_pkg_text, encoding="utf-8")
            if orig_lock_text is not None:
                LOCKFILE.write_text(orig_lock_text, encoding="utf-8")
            accepted: list[tuple[str, str, str, str]] = []
            work_pkg = json.loads(orig_pkg_text)
            remaining = list(updated)
            idx = 0
            while idx < len(remaining):
                sec, pkg_name, old_v, new_v = remaining[idx]
                group = [
                    u for u in remaining[idx:]
                    if u[0] == sec and u[3] == new_v and any(
                        pkg_name in fam and u[1] in fam for fam in ALIGNED_FAMILIES.values()
                    )
                ]
                if not group:
                    group = [(sec, pkg_name, old_v, new_v)]
                    idx += 1
                else:
                    group_keys = {(g[0], g[1]) for g in group}
                    remaining = [u for j, u in enumerate(remaining) if j < idx or (u[0], u[1]) not in group_keys]

                prev_pkg_snapshot = json.dumps(work_pkg, ensure_ascii=False, indent=2) + "\n"
                prev_lock_snapshot = LOCKFILE.read_text(encoding="utf-8") if LOCKFILE.exists() else None
                for g_sec, g_pkg, _old, g_new in group:
                    container = work_pkg.get(g_sec, {})
                    old_spec = container.get(g_pkg, "")
                    sp = split_spec(old_spec)
                    prefix = sp[0] if sp else "^"
                    container[g_pkg] = f"{prefix}{g_new}"

                PACKAGE.write_text(json.dumps(work_pkg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
                try:
                    subprocess.run(["pnpm", "install", "--no-frozen-lockfile"], cwd=ROOT, check=True, timeout=300)
                    accepted.extend(group)
                except subprocess.CalledProcessError:
                    work_pkg = json.loads(prev_pkg_snapshot)
                    PACKAGE.write_text(prev_pkg_snapshot, encoding="utf-8")
                    if prev_lock_snapshot is not None:
                        LOCKFILE.write_text(prev_lock_snapshot, encoding="utf-8")
                    for _g_sec, g_pkg, g_old, g_new in group:
                        skipped_majors.append((g_pkg, f"{g_old} -> {g_new} (install/age blocked)"))
            updated = accepted

    return updated, skipped_majors


def update_changelog(
    node_change: tuple[str, str] | None,
    npm_changes: list[tuple[str, str, str, str]],
) -> None:
    if (not node_change and not npm_changes) or not CHANGELOG.exists():
        return
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    bullets: list[str] = []
    if node_change:
        bullets.append(f"- **Node.js 執行環境 (`{node_change[0]}` → `{node_change[1]}`)**：自動更新 `.nvmrc` 至 `{node_change[1]}`。")
    grouped: dict[str, list[str]] = {"dependencies": [], "devDependencies": []}
    for sec, pkg, old_v, new_v in npm_changes:
        grouped.setdefault(sec, []).append(f"`{pkg}` (`{old_v}` → `{new_v}`)")
    if grouped["dependencies"]:
        bullets.append(f"- **PNPM 正式相依自動更新**：{', '.join(grouped['dependencies'])}。")
    if grouped["devDependencies"]:
        bullets.append(f"- **PNPM 開發相依自動更新**：{', '.join(grouped['devDependencies'])}。")

    changelog = CHANGELOG.read_text(encoding="utf-8")
    header = f"## {today}"
    body = "\n".join(bullets) + "\n"
    if header in changelog:
        idx = changelog.find(header)
        after_header = changelog.find("\n", idx) + 1
        changelog = changelog[:after_header] + "\n" + body + changelog[after_header:]
    else:
        entry = f"{header}\n\n{body}\n"
        first_section = changelog.find("\n## ")
        if first_section != -1:
            changelog = changelog[: first_section + 1] + entry + changelog[first_section + 1 :]
        else:
            changelog = changelog.rstrip() + "\n\n" + entry
    CHANGELOG.write_text(changelog, encoding="utf-8")


def write_output(name: str, value: str) -> None:
    output_path = os.environ.get("GITHUB_OUTPUT")
    if output_path:
        with open(output_path, "a", encoding="utf-8") as handle:
            handle.write(f"{name}={value}\n")


def write_summary(
    node_change: tuple[str, str] | None,
    npm_changes: list[tuple[str, str, str, str]],
    skipped_majors: list[tuple[str, str]],
) -> None:
    summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    lines = ["### 888keep Weekly Upstream Update Check", ""]
    if node_change:
        lines.append(f"- **Node.js (.nvmrc)**: `{node_change[0]}` -> `{node_change[1]}`")
    else:
        lines.append("- **Node.js (.nvmrc)**: up to date within major 24")
    if npm_changes:
        lines.append(f"- **PNPM updates ({len(npm_changes)})**:")
        for sec, pkg, old_v, new_v in npm_changes:
            lines.append(f"  - `{sec}` `{pkg}`: `{old_v}` -> `{new_v}`")
    else:
        lines.append("- **PNPM updates**: none within compatible semver tracks")
    if skipped_majors:
        lines.append("")
        lines.append("#### Skipped Major / Minor-Locked Releases")
        for pkg, desc in skipped_majors:
            lines.append(f"- `{pkg}`: `{desc}`")
    text = "\n".join(lines) + "\n"
    print(text)
    if summary_path:
        with open(summary_path, "a", encoding="utf-8") as handle:
            handle.write(text)


def main() -> None:
    node_change = update_node_runtime()
    npm_changes, skipped_majors = update_pnpm_packages()
    changed = bool(node_change or npm_changes)
    if changed:
        update_changelog(node_change, npm_changes)
    write_output("changed", "true" if changed else "false")
    write_output("node_changed", "true" if node_change else "false")
    write_output("npm_changed_count", str(len(npm_changes)))
    write_summary(node_change, npm_changes, skipped_majors)


if __name__ == "__main__":
    main()
