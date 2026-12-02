"""Exact owner Count Test6 browser gate; no force-click or sandbox relaxation."""
import os, subprocess, socket, time, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parent.parent
def run(browser,prefix):
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    origin=f'http://127.0.0.1:{port}'
    env=dict(os.environ,HC_WEB_FIXTURE_ONLY='1',HC_PUBLIC_BASE_PATH=prefix,HC_PUBLIC_ORIGIN='https://preview.invalid',PORT=str(port),HOST='127.0.0.1')
    proc=subprocess.Popen(['node','shared-web/accepted-preview-entry.mjs'],cwd=ROOT,env=env)
    try:
        for _ in range(100):
            try:
                with urllib.request.urlopen(origin+prefix+'/health',timeout=1) as res:
                    assert res.read()==b'fictional-preview-only'
                break
            except OSError: time.sleep(.05)
        else: raise RuntimeError('Count server unavailable')
        for width in (1280,390):
            page=browser.new_page(viewport={'width':width,'height':800})
            errors,external=[],[]
            page.on('pageerror',lambda err:errors.append(str(err)))
            page.on('request',lambda req:external.append(req.url) if not req.url.startswith(origin+'/') else None)
            assert page.goto(origin+prefix+'/tools/inventory-counting/').status==200
            f=page.frame_locator('iframe')
            expect(f.locator('#storageStatus')).to_contain_text('Refresh discards counts')
            expect(f.locator('#catalogFile')).to_be_hidden()
            f.locator('#code').fill('001234')
            f.get_by_role('button',name='Count',exact=True).click()
            expect(f.locator('#entries')).to_contain_text('Model kit')
            f.locator('#code').fill('001234')
            f.locator('#code').press('Enter')
            expect(f.locator('#entries tr')).to_have_count(2)
            f.locator('#source').select_option('Employee B')
            f.locator('#qty').fill('2')
            f.locator('#code').fill('000042')
            f.get_by_role('button',name='Count',exact=True).click()
            expect(f.locator('#entries')).to_contain_text('Blue paint')
            f.locator('#consolidate').click()
            expect(f.locator('#openingRows')).to_contain_text('Model kit')
            f.locator('#finalize').click();f.locator('#finalize').click()
            expect(f.locator('#finalStatus')).to_contain_text('Finalized')
            expect(f.locator('#scan button')).to_be_disabled()
            page.reload()
            expect(f.locator('#entries tr')).to_have_count(0)
            assert not errors and not external and not page.context.cookies()
            assert page.locator('iframe').get_attribute('sandbox')=='allow-scripts'
            page.close()
            print(f'PASS Count Test6 {prefix or "root"} {width}px: scan button/Enter, multi-source, consolidate/finalize/reset',flush=True)
    finally:
        proc.terminate();proc.wait(timeout=5)
with sync_playwright() as p:
    browser=p.chromium.launch(args=['--no-sandbox'])
    try: run(browser,'/HobbyCorner');run(browser,'')
    finally: browser.close()
