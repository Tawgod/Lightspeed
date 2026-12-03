"""Exact-owner shell browser smoke. Run from the checked-out repository root."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent
prefix = "/HobbyCorner/tools/split-recall/"
assets = {
    prefix + "assets/operational/" + name: (root / name).read_bytes()
    for name in ("shell-entry.mjs", "shell.mjs", "shared-review.generated.mjs", "shell.css")
}
page = b'''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hobby Corner - Split / Recall</title><link rel="stylesheet" href="./assets/operational/shell.css"><header><a href="../../">Hobby Corner / Tool Dashboard</a></header><main id="hc-split-root" class="hc-split-shell"></main><script type="module" src="./assets/operational/shell-entry.mjs"></script></html>'''
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == prefix:
            body, mime = page, "text/html"
        elif self.path in assets:
            body, mime = assets[self.path], ("text/css" if self.path.endswith(".css") else "text/javascript")
        else:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(body)
    def log_message(self, *args):
        pass

server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
Thread(target=server.serve_forever, daemon=True).start()
origin = f"http://127.0.0.1:{server.server_port}"
try:
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for width, height in ((1280, 900), (390, 844)):
            context = browser.new_context(viewport={"width": width, "height": height})
            page_obj = context.new_page()
            requests, errors = [], []
            page_obj.on("request", lambda r: requests.append((r.method, r.url)))
            page_obj.on("pageerror", lambda error: errors.append(str(error)))
            page_obj.goto(origin + prefix)
            page_obj.get_by_role("heading", name="Split / Recall / Partial Pickup").wait_for()
            assert page_obj.locator("tbody tr").count() == 0
            assert page_obj.locator("button:enabled").count() == 0
            assert page_obj.locator("input:enabled").count() == 0
            assert page_obj.get_by_role("link", name="Hobby Corner / Tool Dashboard").get_attribute("href") == "../../"
            workflow = page_obj.get_by_label("Workflow", exact=True)
            workflow.select_option("pickup")
            assert page_obj.get_by_text("The original order remains", exact=False).is_visible()
            workflow.select_option("credit")
            assert page_obj.get_by_text("Credit is read-only", exact=False).is_visible()
            assert page_obj.evaluate("document.documentElement.scrollWidth <= innerWidth")
            assert not errors, errors
            assert all(method == "GET" and url in {origin + prefix, *(origin + path for path in assets)} for method, url in requests), requests
            context.close()
            print(f"PASS {width}x{height}: empty data, disabled operations, local workflow, no business requests, no horizontal page overflow")
        browser.close()
finally:
    server.shutdown()
    server.server_close()
