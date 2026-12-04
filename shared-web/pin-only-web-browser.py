"""Loopback fictional PIN-only browser acceptance; never print PIN values."""
import json, sys
from playwright.sync_api import sync_playwright, expect
cfg=json.load(sys.stdin)
with sync_playwright() as p:
    browser=p.chromium.launch(args=['--no-sandbox'])
    try:
        for identity, allowed in [('91001',['Product Manager']),('91002',['Product Manager','Product Scanner','Inventory Counting']),('91003',[])]:
            for width in ([1280,390] if identity=='91001' else [390]):
                ctx=browser.new_context(viewport={'width':width,'height':900},ignore_https_errors=True)
                page=ctx.new_page();errors=[]
                page.on('pageerror',lambda _:errors.append('pageerror'))
                print('PIN_STAGE '+identity+' '+str(width)+' roster',flush=True)
                assert page.goto(cfg['origin']+'/').status==200
                page.locator('select[name=employeeId]').select_option(identity)
                page.locator('input[name=pin]').fill(cfg['pins'][identity])
                page.get_by_role('button',name='Sign in',exact=True).click()
                expect(page.locator('#status')).to_have_text('Shared session active')
                for name in ['Product Manager','Product Scanner','Inventory Counting']:
                    link=page.get_by_role('link',name=name,exact=True)
                    if name in allowed:expect(link).to_be_visible()
                    else:expect(link).to_have_count(0)
                for name,slug in [('Product Manager','product-manager'),('Product Scanner','product-scanner'),('Inventory Counting','inventory-counting')]:
                    path=cfg['origin']+'/tools/'+slug+'/'
                    if name in allowed:
                        page.get_by_role('link',name=name,exact=True).click()
                        expect(page.locator('#session-state')).to_have_text('Shared session active')
                        expect(page.locator('#authorized')).to_be_visible()
                        assert page.request.get(path+'api/hc/v1/products/P').status==503
                        page.get_by_role('link',name='Shared tools').click()
                        expect(page.locator('#status')).to_have_text('Shared session active')
                    else:assert page.request.get(path).status==403
                page.get_by_role('button',name='Sign out',exact=True).click()
                expect(page.locator('form')).to_be_visible()
                assert page.request.get(cfg['origin']+'/tools/product-manager/').status==401
                assert not errors
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                ctx.close()
                print('PASS_PIN_ONLY '+identity+' '+str(width),flush=True)
    finally:browser.close()
