"""Independent owner Scanner generated fixture browser test."""
import os, subprocess, socket, time, urllib.request
from playwright.sync_api import sync_playwright, expect
def run(browser,prefix):
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    origin=f'http://127.0.0.1:{port}'
    proc=subprocess.Popen(['node','shared-web/scanner-build-preview.mjs'],env=dict(os.environ,PORT=str(port),HC_PUBLIC_BASE_PATH=prefix))
    try:
        for _ in range(100):
            try:
                with urllib.request.urlopen(origin+prefix+'/health',timeout=1) as res:
                    assert res.read()==b'fictional-preview-only'
                break
            except OSError: time.sleep(.1)
        else: raise RuntimeError('Scanner server unavailable')
        for width in (1280,390):
            page=browser.new_page(viewport={'width':width,'height':800})
            errors,external=[],[]
            page.on('pageerror',lambda err:errors.append(str(err)))
            page.on('request',lambda req:external.append(req.url) if not req.url.startswith(origin+'/') else None)
            assert page.goto(origin+prefix+'/tools/product-scanner/').status==200
            f=page.frame_locator('iframe')
            try: expect(f.locator('#lookup-mode')).to_contain_text('FICTIONAL')
            except Exception:
                print('SCANNER_RENDER_DIAGNOSTIC',errors,external,flush=True);raise
            f.locator('#scan-identifier').fill('000123')
            f.get_by_role('button',name='Find product',exact=True).click()
            expect(f.locator('#lookup-results')).to_contain_text('Fictional model kit')
            f.locator('#scan-identifier').fill('SHARED')
            f.locator('#scan-identifier').press('Enter')
            expect(f.locator('#lookup-results')).to_contain_text('Fictional blue model')
            f.locator('#lookup-results').get_by_role('button',name='Fictional blue model',exact=False).click()
            f.get_by_role('button',name='Product details').click()
            expect(f.locator('#lookup-results')).to_contain_text('Fictional product detail')
            f.locator('#source-text').fill('Supplier SKU\tDescription\tQuantity\tUnit cost\n0001\tModel kit\t2\t12.50')
            f.locator('#inspect').click()
            expect(f.locator('#intake-status')).to_contain_text('Detected 1 data rows')
            f.locator('#web-preview').click()
            expect(f.locator('#web-result')).to_contain_text('0001')
            assert not errors and not external and not page.context.cookies(),(errors,external)
            page.close()
            print(f'PASS Scanner {prefix or "root"} {width}px lookup, selection/detail, intake and template preview',flush=True)
    finally:
        proc.terminate();proc.wait(timeout=5)
with sync_playwright() as p:
    browser=p.chromium.launch(args=['--no-sandbox'])
    try: run(browser,'/HobbyCorner');run(browser,'')
    finally: browser.close()
