"""Local synthetic HTTPS only; fixture PIN delivered in-process via stdin, never printed."""
import json, sys
from playwright.sync_api import sync_playwright, expect
d=json.load(sys.stdin)
base=d['origin']+'/HobbyCorner'
stage='initialize'
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(args=['--no-sandbox'])
        # Disposable loopback test certificate only. Never use for real provider or public HTTPS.
        context=browser.new_context(ignore_https_errors=True,viewport={'width':d['width'],'height':800})
        page=context.new_page()
        errors,external=[],[]
        page.on('pageerror',lambda err:errors.append(str(err)))
        page.on('request',lambda req:external.append(req.url) if not req.url.startswith(base+'/') else None)
        stage='unauthenticated'
        assert page.request.get(base+'/tools/product-manager/').status==401
        assert page.goto(base+'/').status==200
        stage='login'
        page.get_by_label('Fictional employee ID').fill('91001')
        page.get_by_label('Fictional PIN').fill(d.pop('pin'))
        page.get_by_role('button',name='Sign in',exact=True).click()
        page.wait_for_url(base+'/tools/product-manager/')
        expect(page.locator('#alphaQuery')).to_be_visible()
        assert page.evaluate('document.cookie')==''
        c=context.cookies()
        assert len(c)==1 and c[0]['httpOnly'] and c[0]['secure'] and c[0]['sameSite']=='Strict'
        stage='lookup'
        page.locator('#alphaNamespace').select_option('UPC')
        page.locator('#alphaQuery').fill('0001')
        page.locator('#alphaExact').click()
        expect(page.locator('#alphaRows')).to_contain_text('Fictional kit')
        stage='detail'
        page.get_by_role('button',name='Select',exact=True).click()
        expect(page.locator('#alphaDetails')).to_contain_text('USD 12.50')
        expect(page.locator('#alphaStatus')).to_contain_text('Verified selection')
        stage='revoke'
        print('REVOKE_NOW',flush=True)
        expect(page.locator('#session-state')).to_have_text('Shared session ended.',timeout=10000)
        expect(page.locator('#pm')).to_be_empty()
        assert page.request.get(base+'/tools/product-manager/api/hc/v1/products/P?variantId=V').status==401
        assert not errors and not external
        context.close();browser.close()
        print(f'PASS R1 private PM Chromium {d["width"]}px login, lookup, selection/detail, withdrawal and teardown',flush=True)
except BaseException:
    print('FAIL_STAGE '+stage,flush=True)
    sys.exit(1)
