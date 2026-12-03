"""Native packaging tests: synthetic Git repo and fictional files, no installable addon."""
import copy
import hashlib
import importlib.util
import json
import subprocess
import tempfile
import unittest
import zipfile
from pathlib import Path

spec = importlib.util.spec_from_file_location("builder", Path(__file__).resolve().parents[1] / "scripts/build-chrome-alpha.py")
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)


class ChromeBuildTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.repo = self.root / "repo"
        self.repo.mkdir()
        self.git("init", "-q")
        self.git("config", "user.name", "Fixture")
        self.git("config", "user.email", "fixture@example.invalid")
        self.manifest = {
            "manifest_version": 3, "name": "Fictional builder test", "version": "0.4.0",
            "host_permissions": [builder.NATIVE_HOST],
            "permissions": ["activeTab", "tabs", "scripting", "storage"],
            "action": {"default_popup": "alpha-popup.html"},
            "content_scripts": [{"matches": [builder.NATIVE_HOST], "js": ["alpha-context.js"], "run_at": "document_idle"}],
        }
        for path in builder.BASE_FILES:
            self.write(path, json.dumps(self.manifest) if path == "manifest.json" else "fictional placeholder")
        self.write("shared-ui/portal-launchers.mjs", "export const WEBSITE_BASE='https://timcorp-projects.com/HobbyCorner';\n")
        self.write("legacy.js", "https://lightspeed-api-production.invalid")
        self.plan = self.commit_plan()

    def git(self, *args):
        return subprocess.check_output(["git", "-C", str(self.repo), *args]).decode().strip()

    def write(self, path, content):
        target = self.repo / "extension" / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")

    def commit_plan(self, files=None, version="0.4.0"):
        self.git("add", ".")
        self.git("commit", "-qm", "synthetic revision")
        revision = self.git("rev-parse", "HEAD")
        files = set(builder.BASE_FILES if files is None else files)
        return {"sourceRevision": revision, "mode": "permanent-website-shell", "version": version,
                "files": {p: self.git("rev-parse", revision + ":extension/" + p) for p in files},
                "reviewedBridgeFiles": sorted(files-builder.BASE_FILES), "integrations": ["settings"],
                "excluded": ["legacy.js"], "releaseQueueRevision": "a"*40, "reviewRecord": "fictional-test-only",
                "browserAcceptance": True, "approvedForTestDownload": True, "testedBrowser": "fictional browser record"}

    def test_check_uses_committed_inventory_without_archive(self):
        self.write("alpha-popup.mjs", "uncommitted working tree change")
        result = builder.build(self.repo, self.plan, self.root / "out")
        self.assertEqual(set(result["files"]), builder.BASE_FILES)
        self.assertFalse((self.root / "out").exists())

    def test_repeatable_archive_and_metadata_excludes_legacy(self):
        first = builder.build(self.repo, self.plan, self.root / "one", False)
        second = builder.build(self.repo, self.plan, self.root / "two", False)
        self.assertEqual(first["sha256"], second["sha256"])
        archive = self.root / "one" / first["filename"]
        self.assertEqual(hashlib.sha256(archive.read_bytes()).hexdigest(), first["sha256"])
        with zipfile.ZipFile(archive) as z:
            self.assertEqual(set(z.namelist()), builder.BASE_FILES)
            self.assertIsNone(z.testzip())
        meta = json.loads((self.root / "one" / (first["filename"] + ".json")).read_text())
        self.assertEqual(meta["version"], "0.4.0")
        self.assertEqual(meta["releaseId"], "0.4.0-" + self.plan["sourceRevision"][:12])
        self.assertEqual(meta["compatibility"]["minimumChrome"], 106)
        self.assertEqual(meta["distributionDecision"], "approved-test-download-only")
        self.assertEqual(meta["sourceRevision"], self.plan["sourceRevision"])
        with self.assertRaises(FileExistsError):
            builder.build(self.repo, self.plan, self.root / "one", False)

    def test_gate_and_manifest_version_fail_closed(self):
        for change in ({"approvedForTestDownload": False}, {"browserAcceptance": False}, {"releaseQueueRevision": ""}, {"testedBrowser": ""}):
            with self.assertRaises(ValueError):
                builder.build(self.repo, {**self.plan, **change}, self.root / "out", False)
        self.manifest["version"] = "0.3.23"
        self.write("manifest.json", json.dumps(self.manifest))
        old = self.commit_plan(version="0.3.23")
        with self.assertRaises(ValueError):
            builder.build(self.repo, old, self.root / "out", False)

    def test_inventory_and_permissions_rejection(self):
        for path in ("../secret.js", "a/../b.js", "/abs.js", "a//b.js", ".env"):
            with self.assertRaises(ValueError):
                builder.checked_path(path)
        bad = copy.deepcopy(self.plan)
        bad["files"]["alpha-popup.mjs"] = "f"*40
        with self.assertRaises(ValueError):
            builder.collect(self.repo, bad)
        self.manifest["host_permissions"].append("https://*/*")
        self.write("manifest.json", json.dumps(self.manifest))
        with self.assertRaises(ValueError):
            builder.collect(self.repo, self.commit_plan())

    def test_reviewed_extra_does_not_allow_production_destination(self):
        self.write("bridge.js", "https://timeclock-production.invalid")
        plan = self.commit_plan(builder.BASE_FILES | {"bridge.js"})
        with self.assertRaises(ValueError):
            builder.collect(self.repo, plan)


    def test_permanent_launcher_and_obsolete_preview_fail_closed(self):
        with self.assertRaises(ValueError):
            builder.collect(self.repo, {**self.plan, "mode": "fictional-only"})
        for url in ("https://hc-january-portal-fixture-preview.up.railway.app/HobbyCorner/",
                    "https://timcorp-projects.com/OtherProject/",
                    "https://hobby-corner-tools-web-development.up.railway.app/HobbyCorner/"):
            self.write("alpha-popup.mjs", url)
            with self.assertRaises(ValueError):
                builder.collect(self.repo, self.commit_plan())
        self.write("alpha-popup.mjs", "fictional placeholder")
        self.write("shared-ui/portal-launchers.mjs", "export const WEBSITE_BASE='https://timcorp-projects.com/HobbyCorner/extra';")
        with self.assertRaises(ValueError):
            builder.collect(self.repo, self.commit_plan())


if __name__ == "__main__":
    unittest.main()
