"""Opt-in reciprocal overlay test using the exact existing Split owner artifacts.
Run in an approved disposable workspace with both Git commits available, Playwright
and Chromium installed. No extension load, network, credentials, or provider calls.
This tests the actual overlay shell + owner fixture interactions, not native Register.
"""
import hashlib
import os
import pathlib
import subprocess
import types
from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parents[1]
SPLIT = "4f98a56d7d567fdebab25a807b4491bc4f0f1f93"
CHROME = "615586bb3b5b8ee0383af9a2e2998be2728344cb"
SHELL = "extension/shared-ui/split-overlay-shell.mjs"
SMOKE = "tests/orderSplitChromeFixtureSmoke.py"
ARTIFACTS = {
    "pickup": ("b06ab08adb8cc31663bcc9f856b56f2fb0ec3aa0", "a92ae1383466826bed3f5a6071c15aa5dbf7f828654ee378d2fa3f96e199dcfe", 10645),
    "review": ("415cfa6baba8bcf1326b039213092ecfe6b352df", "1b135b585a7be0e114d3824d9aa2303b90af85a9bddff6e3e9cc99b2fad500c1", 23188),
}


def pinned(revision, path, blob):
    data = subprocess.check_output(["git", "-C", str(ROOT), "show", revision + ":" + path])
    actual = hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()
    if actual != blob:
        raise ValueError("Source pin mismatch: " + path)
    return data


def main():
    raw_shell = pinned(CHROME, SHELL, "8d176e3886fd43c5e5f4b863ea07e80bf7d78147")
    # Evaluate only the reviewed exact module in the isolated test document; no
    # production injection or manifest change. Its sole export is the shell.
    marker = "export function openSplitOverlayShell("
    shell = raw_shell.decode("utf-8")
    if shell.count(marker) != 1:
        raise ValueError("Unexpected overlay export")
    shell = shell.replace(marker, "function openSplitOverlayShell(", 1)
    owner = types.ModuleType("split_owner_smoke")
    owner.__file__ = str(ROOT / SMOKE)
    exec(compile(pinned(SPLIT, SMOKE, "59c89ec588c57ed21a515f3e7d1ab7b8fcbd04ae"), owner.__file__, "exec"), owner.__dict__)
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH", "/usr/bin/chromium"), headless=True)
        try:
            for name, (blob, digest, size) in ARTIFACTS.items():
                raw = pinned(SPLIT, "tests/fixtures/split-chrome-" + name + "-v1.html", blob)
                if len(raw) != size or hashlib.sha256(raw).hexdigest() != digest:
                    raise ValueError("Owner fixture digest mismatch")
                for viewport in ({"width": 1280, "height": 900}, {"width": 390, "height": 844}):
                    page = browser.new_page(viewport=viewport)
                    errors, requests = [], []
                    page.on("pageerror", lambda error: errors.append(str(error)))
                    page.on("request", lambda request: requests.append(request.url))
                    page.route("**/*", lambda route: route.abort())
                    try:
                        page.set_content('<button id="open">Open Split test</button>')
                        page.locator("#open").focus()
                        page.evaluate("() => {" + shell + "\n window.testOpen = openSplitOverlayShell; window.closedCount = 0; }")
                        mount = """html => {
                            const handle = window.testOpen(document, {onClose: () => window.closedCount++});
                            if (!handle) throw Error('Overlay unavailable');
                            const frame = document.createElement('iframe');
                            frame.setAttribute('sandbox', 'allow-scripts');
                            frame.title = 'Fictional Split fixture';
                            Object.assign(frame.style, {width:'100%', flex:'1', border:'0', minHeight:'0'});
                            frame.srcdoc = html;
                            handle.content.append(frame);
                            window.testHandle = handle;
                        }"""
                        page.evaluate(mount, raw.decode("utf-8"))
                        expect(page.get_by_role("dialog")).to_be_visible()
                        assert page.evaluate("() => window.testOpen(document) === null")
                        frame = page.frame_locator("iframe")
                        (owner.run_pickup if name == "pickup" else owner.run_review)(frame)
                        page.get_by_role("button", name="Close", exact=True).click()
                        expect(page.locator("#hct-split-overlay")).to_have_count(0)
                        expect(page.locator("#open")).to_be_focused()
                        page.evaluate("() => window.testHandle.close()")
                        assert page.evaluate("() => window.closedCount") == 1
                        page.evaluate(mount, raw.decode("utf-8"))
                        page.get_by_role("button", name="Close", exact=True).focus()
                        page.keyboard.press("Escape")
                        expect(page.locator("#hct-split-overlay")).to_have_count(0)
                        expect(page.locator("#open")).to_be_focused()
                        assert page.evaluate("() => window.closedCount") == 2
                        assert not errors, errors
                        assert not requests, requests
                        print("PASS", name, viewport, "owner workflow + overlay lifecycle, no network")
                    finally:
                        page.close()
        finally:
            browser.close()


if __name__ == "__main__":
    main()
