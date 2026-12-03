#!/usr/bin/env python3
"""Build one reviewed Chrome test release from an exact Git commit; never publish it.
Run --check first. A release plan is a trusted, manager-reviewed input, not an authority
service. No working-tree files, globbing, automatic version bumps, or network access.
"""
import argparse
import hashlib
import json
import re
import subprocess
import zipfile
from pathlib import Path, PurePosixPath

BASE_FILES = frozenset({
    "manifest.json", "alpha-popup.html", "alpha-popup.mjs", "alpha-context.js",
    "alpha-capture.mjs", "popup.css", "popup-beta.css",
    "shared-ui/portal-launchers.mjs", "product-scanner/page-capture.js",
    "product-scanner/hc-wordmark.webp",
})
NATIVE_HOST = "https://*.retail.lightspeed.app/*"
ALLOWED_SUFFIXES = {".js", ".mjs", ".html", ".css", ".json", ".png", ".webp", ".svg", ".ico"}
SHA = re.compile(r"[0-9a-f]{40}")
VERSION = re.compile(r"(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*)){1,3}")


def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), *args], stderr=subprocess.PIPE)


def blob_hash(data):
    return hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()


def checked_path(path):
    if not isinstance(path, str) or not re.fullmatch(r"[A-Za-z0-9_./-]+", path):
        raise ValueError("Invalid file path")
    p = PurePosixPath(path)
    if str(p) != path or p.is_absolute() or ".." in p.parts or any(x.startswith(".") for x in p.parts):
        raise ValueError("Unsafe package path")
    if p.suffix not in ALLOWED_SUFFIXES:
        raise ValueError("Unexpected package file type")
    return path


def collect(repo, plan):
    revision = plan["sourceRevision"]
    if not SHA.fullmatch(revision) or git(repo, "rev-parse", revision + "^{commit}").decode().strip() != revision:
        raise ValueError("Exact source commit required")
    if plan.get("mode") != "permanent-website-shell":
        raise ValueError("Only the reviewed permanent-website shell is supported by this builder")
    files = plan["files"]
    if not isinstance(files, dict) or not BASE_FILES.issubset(files) or len(files) > 200:
        raise ValueError("Missing required package files or invalid inventory")
    # Additional local bridge code is explicitly reviewed, not discovered from a feature folder.
    extra = set(files) - BASE_FILES
    if extra != set(plan.get("reviewedBridgeFiles", [])):
        raise ValueError("Additional bridge inventory must be explicitly reviewed")
    payload = {}
    for path, expected in sorted(files.items()):
        checked_path(path)
        if not isinstance(expected, str) or not SHA.fullmatch(expected):
            raise ValueError("Exact Git blob required")
        entry = git(repo, "ls-tree", revision, "--", "extension/" + path).decode().strip()
        if entry != f"100644 blob {expected}\textension/{path}":
            raise ValueError("Unreviewed file, symlink, mode, or blob mismatch: " + path)
        data = git(repo, "show", revision + ":extension/" + path)
        if blob_hash(data) != expected or len(data) > 5_000_000:
            raise ValueError("Invalid package content: " + path)
        if path.endswith((".js", ".mjs", ".html", ".css", ".json", ".svg")):
            lower = data.lower()
            if any(s in lower for s in (b"lightspeed-api-production", b"timeclock-production",
                                        b"special-orders-test-production", b"hc-january-portal-fixture-preview",
                                        b"hobby-corner-tools-web-development.up.railway.app")):
                raise ValueError("Unapproved service or preview destination: " + path)
            if b"timcorp-projects.com" in lower:
                # Only the reviewed local launcher declaration may carry the website
                # origin. This is a static guard, not a substitute for code review.
                approved = b"export const WEBSITE_BASE='https://timcorp-projects.com/HobbyCorner';"
                if path != "shared-ui/portal-launchers.mjs" or approved not in data.splitlines() or lower.count(b"timcorp-projects.com") != 1:
                    raise ValueError("Unapproved website destination: " + path)
        if path == "shared-ui/portal-launchers.mjs" and b"export const WEBSITE_BASE='https://timcorp-projects.com/HobbyCorner';" not in data.splitlines():
            raise ValueError("Permanent website launcher declaration required")
        payload[path] = data
    manifest = json.loads(payload["manifest.json"])
    version = manifest.get("version", "")
    if not VERSION.fullmatch(version) or any(int(x) > 65535 for x in version.split(".")) or not any(int(x) for x in version.split(".")):
        raise ValueError("Invalid Chrome version")
    if version != plan.get("version") or manifest.get("manifest_version") != 3:
        raise ValueError("Version or manifest mismatch")
    if set(manifest.get("host_permissions", [])) != {NATIVE_HOST}:
        raise ValueError("Unreviewed host permissions")
    if set(manifest.get("permissions", [])) != {"activeTab", "tabs", "scripting", "storage"}:
        raise ValueError("Unreviewed extension permissions")
    if any(key in manifest for key in ("optional_host_permissions", "optional_permissions", "background",
                                      "web_accessible_resources", "externally_connectable", "content_security_policy",
                                      "update_url", "key", "oauth2", "sandbox", "devtools_page", "chrome_url_overrides",
                                      "options_page", "options_ui", "side_panel")):
        raise ValueError("Manifest surface requires separate integration review")
    if manifest.get("action", {}).get("default_popup") != "alpha-popup.html":
        raise ValueError("Unreviewed popup")
    if manifest.get("content_scripts") != [{"matches":[NATIVE_HOST],"js":["alpha-context.js"],"run_at":"document_idle"}]:
        raise ValueError("Unreviewed content scripts")
    return payload


def build(repo, plan, output, check_only=True):
    payload = collect(repo, plan)
    result = {"schemaVersion": 1, "mode": plan["mode"], "version": plan["version"],
              "sourceRevision": plan["sourceRevision"], "files": sorted(payload),
              "integrations": plan.get("integrations", []), "excluded": plan.get("excluded", [])}
    if check_only:
        return result
    # Gate record must be externally reviewed; this script cannot verify human acceptance.
    if not plan.get("releaseQueueRevision") or not SHA.fullmatch(plan["releaseQueueRevision"]) or not plan.get("reviewRecord") or plan.get("browserAcceptance") is not True or plan.get("approvedForTestDownload") is not True or not plan.get("testedBrowser"):
        raise ValueError("Coordinated browser and test-download gate not recorded")
    numeric = tuple(int(x) for x in plan["version"].split("."))
    if (numeric + (0,) * (4-len(numeric))) <= (0, 3, 23, 0):
        raise ValueError("Test release must be newer than the installed daily-use version")
    output = Path(output)
    output.mkdir(parents=True, exist_ok=True)
    name = "hobby-corner-toolkit-" + plan["version"] + "-alpha.zip"
    archive = output / name
    metadata = output / (name + ".json")
    if archive.exists() or metadata.exists():
        raise FileExistsError("Immutable release artifacts must not be overwritten")
    with zipfile.ZipFile(archive, "x", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for path, data in sorted(payload.items()):
            info = zipfile.ZipInfo(path, date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o100644 << 16
            z.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    with zipfile.ZipFile(archive) as z:
        if z.testzip() is not None or z.namelist() != sorted(payload) or any(z.read(p) != b for p,b in payload.items()):
            raise ValueError("Archive readback mismatch")
    result.update(releaseId=plan["version"] + "-" + plan["sourceRevision"][:12],
                  versionName=json.loads(payload["manifest.json"]).get("version_name", plan["version"]),
                  compatibility={"manifestVersion": 3, "minimumChrome": 106, "testedBrowser": plan.get("testedBrowser")},
                  installInstructions="Unzip into a separate folder and load unpacked in an isolated test Chrome profile; do not replace daily-use 0.3.23.",
                  rollback="Remove the test extension/profile; retain the accepted daily-use extension and its configuration.",
                  distributionDecision="approved-test-download-only",
                  filename=name, sha256=hashlib.sha256(archive.read_bytes()).hexdigest(),
                  bytes=archive.stat().st_size, releaseQueueRevision=plan["releaseQueueRevision"],
                  reviewRecord=plan["reviewRecord"])
    with metadata.open("x", encoding="utf-8") as stream:
        stream.write(json.dumps(result, indent=2, sort_keys=True) + "\n")
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("plan", type=Path)
    parser.add_argument("--repo", type=Path, default=Path("."))
    parser.add_argument("--output", type=Path, default=Path("dist/chrome-addon"))
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="Validate inventory without writing an archive (default)")
    mode.add_argument("--build", action="store_true", help="Build only after recorded test release gate")
    args = parser.parse_args()
    print(json.dumps(build(args.repo, json.loads(args.plan.read_text()), args.output, not args.build), indent=2))
