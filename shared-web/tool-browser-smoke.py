"""Focused first reciprocal browser pass for PM, Special Orders and Receiving."""
import os, subprocess, socket, time, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parent.parent
def run(browser,prefix):
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    origin=f'http://127.0.0.1:{port}'
    env=dict(os.environ,HC_WEB_FIXTURE_ONLY='1',HC_PUBLIC_BASE_PATH=prefix,HC_PUBLIC_ORIGIN='https://preview.invalid',PORT=str(port),HOST='127.0.0.1')
    proc=subprocess.Popen(['node','shared-web/tool-preview-entry.mjs'],cwd=ROOT,env=env)
    try:
        for _ in range(100):
            try:
                with urllib.request.urlopen(origin+prefix+'/health',timeout=1) as res:
                    assert res.read()==b'fictional-preview-only'
                break
            except OSError: time.sleep(.05)
        else: raise RuntimeError('Tool preview unavailable')
        exercise(browser,origin,prefix)
    finally:
        proc.terminate();proc.wait(timeout=5)
def exercise(browser,origin,prefix):
    for width in (1280,390):
        page=browser.new_page(viewport={'width':width,'height':800})
        errors,external=[],[]
        page.on('pageerror',lambda err:errors.append(str(err)))
        page.on('request',lambda req:external.append(req.url) if not req.url.startswith(origin+'/') else None)
        assert page.goto(origin+prefix+'/').status==200
        nav=page.get_by_role('navigation')
        nav.get_by_role('link',name='Product Manager',exact=True).click()
        f=page.frame_locator('iframe')
        first=f.locator('#tableBody tr[data-sku]').first
        expect(first).to_be_visible()
        sku=first.get_attribute('data-sku')
        assert sku
        f.locator('#search').fill(sku)
        expect(f.locator('#tableBody tr[data-sku]').first).to_have_attribute('data-sku',sku)
        f.locator('#userSelect').select_option('Taylor')
        expect(f.locator('#bulkBtn')).to_be_disabled()
        nav.get_by_role('link',name='Special Orders',exact=True).click()
        f=page.frame_locator('iframe')
        expect(f.get_by_role('heading',name='New Special Order',exact=True)).to_be_visible()
        f.locator('#customerSearch').fill('same name')
        f.locator('#alphaFindCustomer').click()
        expect(f.locator('#customerResults button')).to_have_count(2)
        f.locator('#customerResults button').first.click()
        f.locator('#alphaOpenItem').click()
        f.locator('#newProductSearch').fill('000999')
        f.locator('#alphaFindProduct').click()
        expect(f.locator('#newProductResults button')).to_have_count(2)
        expect(f.locator('#selectedProduct')).to_have_text('No product selected')
        f.locator('#newProductSearch').fill('000123')
        f.locator('#alphaFindProduct').click()
        expect(f.locator('#newProductResults button')).to_have_count(1)
        f.locator('#newProductResults button').first.click()
        f.locator('#alphaProductDetail').click()
        expect(f.locator('#alphaProductDetailResult')).to_contain_text('000123')
        f.locator('#addItemButton').click()
        expect(f.locator('#ordersFixtureNotice')).to_contain_text('Item staged')
        expect(f.locator('#alphaSaveOrder')).to_be_disabled()
        nav.get_by_role('link',name='Receiving',exact=True).click()
        f=page.frame_locator('iframe')
        expect(f.get_by_role('heading',name='Receiving review')).to_be_visible()
        f.locator('#receivingPoId').fill('0007')
        f.locator('#receivingLoad').click()
        expect(f.locator('#receivingDetail')).to_contain_text('001')
        expect(f.locator('#receivingDeliveries')).to_contain_text('Unknown')
        assert page.locator('iframe').get_attribute('sandbox')=='allow-scripts'
        assert not errors and not external and not page.context.cookies(),(errors,external)
        page.close()
        print(f'PASS tool first reciprocal {prefix or "root"} {width}px: PM search/role, orders selection/staging, PO receipt, isolation')
with sync_playwright() as p:
    browser=p.chromium.launch(args=['--no-sandbox'])
    try:
        if os.environ.get('HC_WEB_DEPLOYED_TOOLS')=='1': exercise(browser,'https://hc-january-portal-fixture-preview.up.railway.app','/HobbyCorner')
        else: run(browser,'/HobbyCorner');run(browser,'')
    finally: browser.close()
