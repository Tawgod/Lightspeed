"""Fictional-only Chromium smoke; requires Python Playwright and Chromium."""
import os, subprocess, time, socket, urllib.request
from playwright.sync_api import sync_playwright
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent

def run(browser, prefix, public_origin):
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0)); port = sock.getsockname()[1]
    origin = f'http://127.0.0.1:{port}'
    env = dict(os.environ, HC_WEB_FIXTURE_ONLY='1', HC_PUBLIC_BASE_PATH=prefix,
               HC_PUBLIC_ORIGIN=public_origin, PORT=str(port), HOST='127.0.0.1')
    proc = subprocess.Popen(['node', 'shared-web/portal.mjs'], cwd=ROOT, env=env)
    try:
        for _ in range(100):
            try:
                with urllib.request.urlopen(origin+prefix+'/health', timeout=1) as res:
                    assert res.read() == b'fictional-preview-only'
                break
            except OSError:
                time.sleep(.05)
        else: raise RuntimeError('Preview failed to start')
        for width in (1280, 390):
            page = browser.new_page(viewport={'width':width,'height':800})
            errors, external, failures = [], [], []
            page.on('pageerror', lambda err: errors.append(str(err)))
            page.on('console', lambda msg: errors.append(msg.text) if msg.type == 'error' else None)
            page.on('request', lambda req: external.append(req.url) if not req.url.startswith(origin+'/') else None)
            page.on('response', lambda res: failures.append((res.url,res.status)) if res.status >= 400 else None)
            assert page.goto(origin+prefix+'/').status == 200
            assert page.get_by_text('FICTIONAL DATA ONLY — ISOLATED PREVIEW.').is_visible()
            assert page.get_by_role('button',name='Sign in unavailable').is_disabled()
            assert page.locator('link[rel=stylesheet]').get_attribute('href') == prefix+'/portal-assets/portal.css'
            for name, path in [('Timeclock','/timeclock/'),('Timeclock Administration','/admin/timeclock/'),('Inventory Counting','/tools/inventory-counting/'),('Product Manager','/tools/product-manager/')]:
                page.get_by_role('navigation').get_by_role('link', name=name, exact=True).click()
                assert page.url == origin+prefix+path
                assert page.get_by_role('heading',name=name,exact=True).is_visible()
                assert page.locator('tbody tr').count() == 2
                assert page.locator('button:disabled').count() >= 3
                page.reload(); assert page.locator('tbody tr').count() == 2
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            page.get_by_label('Filter sample records').fill('000123')
            page.get_by_role('button',name='Filter',exact=True).click()
            assert page.locator('tbody tr').count() == 1
            assert '000123' in page.locator('tbody').inner_text()
            page.get_by_role('link',name='Clear',exact=True).click()
            assert page.locator('tbody tr').count() == 2
            page.get_by_role('navigation').get_by_role('link', name='Downloads', exact=True).click()
            assert page.url == origin+prefix+'/downloads/'
            assert page.get_by_role('button',name='Download Chrome Addon').is_disabled()
            assert page.get_by_text('No approved installation package is available in this preview.').is_visible()
            assert not page.context.cookies()
            assert not errors and not external and not failures, (errors,external,failures)
            page.close()
            print(f'PASS {prefix or "root"} Chromium {width}px: navigation, reload, assets, filter, disabled actions, no errors or cookies')
    finally:
        proc.terminate(); proc.wait(timeout=5)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None,args=['--no-sandbox'])
    try:
        run(browser,'/HobbyCorner','https://timcorp-preview.invalid')
        run(browser,'','https://hobbycorner-preview.invalid')
    finally:
        browser.close()
