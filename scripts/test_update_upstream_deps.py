#!/usr/bin/env python3
"""Unit tests for 888keep automated weekly upstream updater."""

from __future__ import annotations

import importlib.util
import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock


ROOT = Path(__file__).resolve().parents[1]
UPDATER_PATH = ROOT / "scripts/update-upstream-deps.py"


def load_updater():
    spec = importlib.util.spec_from_file_location("update_upstream_deps", UPDATER_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class Update888KeepUpstreamTest(unittest.TestCase):
    def setUp(self) -> None:
        self.updater = load_updater()

    def test_find_latest_node_in_major_24(self) -> None:
        entries = [{"version": "v25.0.0"}, {"version": "v24.21.0"}, {"version": "v24.22.1"}, {"version": "v24.23.0-rc.1"}]
        self.assertEqual(self.updater.find_latest_node_in_major(24, entries), "24.22.1")

    def test_main_updates_nvmrc_tiptap_group_and_changelog(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_root = Path(tmp)
            for rel in ("package.json", ".nvmrc", "CHANGELOG.md"):
                shutil.copy2(ROOT / rel, tmp_root / rel)

            pkg_data = json.loads((tmp_root / "package.json").read_text(encoding="utf-8"))
            locked = {}
            for sec in ("dependencies", "devDependencies"):
                for k, v in pkg_data.get(sec, {}).items():
                    locked[k] = v.lstrip("^~")

            def fake_versions(pkg: str) -> list[str]:
                if pkg.startswith("@tiptap/"):
                    return ["3.35.1", "3.35.2"]
                if pkg in ("react", "react-dom"):
                    return ["18.3.1", "18.3.2", "19.0.0"]
                if pkg.startswith("@radix-ui/react-toggle"):
                    return ["1.2.2", "1.2.3"]
                return ["1.0.0"]

            def fake_latest(pkg: str) -> str:
                if pkg == "clsx":
                    return "2.2.0"
                if pkg == "eslint":
                    return "11.0.0"
                return locked.get(pkg, "1.0.0")

            def fake_run(cmd, cwd=None, check=True, timeout=300):
                self.assertEqual(cmd, ["pnpm", "install", "--no-frozen-lockfile"])
                return mock.Mock(returncode=0)

            with (
                mock.patch.object(self.updater, "ROOT", tmp_root),
                mock.patch.object(self.updater, "PACKAGE", tmp_root / "package.json"),
                mock.patch.object(self.updater, "NVMRC", tmp_root / ".nvmrc"),
                mock.patch.object(self.updater, "CHANGELOG", tmp_root / "CHANGELOG.md"),
                mock.patch.object(self.updater, "fetch_json", return_value=[{"version": "v24.99.0"}]),
                mock.patch.object(self.updater, "get_locked_versions", return_value=locked),
                mock.patch.object(self.updater, "npm_view_versions", side_effect=fake_versions),
                mock.patch.object(self.updater, "npm_view_latest", side_effect=fake_latest),
                mock.patch.object(self.updater.subprocess, "run", side_effect=fake_run),
            ):
                self.updater.os.environ.pop("GITHUB_OUTPUT", None)
                self.updater.os.environ.pop("GITHUB_STEP_SUMMARY", None)
                self.updater.main()

            self.assertEqual((tmp_root / ".nvmrc").read_text(encoding="utf-8").strip(), "24.99.0")
            updated_pkg = json.loads((tmp_root / "package.json").read_text(encoding="utf-8"))
            self.assertEqual(updated_pkg["dependencies"]["@tiptap/pm"], "3.35.2")
            self.assertEqual(updated_pkg["dependencies"]["@tiptap/react"], "^3.35.2")
            self.assertEqual(updated_pkg["dependencies"]["react"], "^18.3.2")
            self.assertEqual(updated_pkg["dependencies"]["clsx"], "^2.2.0")
            self.assertEqual(updated_pkg["devDependencies"]["eslint"], "^10.16.0")
            changelog = (tmp_root / "CHANGELOG.md").read_text(encoding="utf-8")
            self.assertIn("24.99.0", changelog)
            self.assertIn("`clsx`", changelog)


if __name__ == "__main__":
    unittest.main()
