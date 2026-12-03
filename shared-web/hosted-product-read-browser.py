"""Private hosted presentation acceptance through disposable loopback TLS only.
No real PIN, device enrollment, vendor data, deployment or public access."""
import json, sys
from playwright.sync_api import sync_playwright, expect
cfg=json.load(sys.stdin)
with sync_playwright() as p:
    browser=p.chromium.launch(args=['--no-sandbox'])
    try:
        for width in (1280,390):
            ctx=browser.new_context(viewport={'width':width,'height':900},ignore_https_errors=True)
            page=ctx.new_page(); errors=[]; foreign=[]
            page.on('pageerror',lambda _e:errors.append('page error'))
            def route(r):
                if r.request.url.startswith(cfg['origin']+'/'):r.continue_()
                else:foreign.append('foreign request');r.abort()
            page.route('**/*',route)
            base=cfg['origin']+'/HobbyCorner'
            assert page.goto(base+'/').status==200
            page.locator('select[name=employeeId]').select_option('91001')
            page.locator('input[name=pin]').fill(cfg['pin'])
            page.get_by_role('button',name='Sign in',exact=True).click()
            expect(page.locator('#session-state')).to_have_text('Shared session active')
            page.locator('#alphaNamespace').select_option('UPC')
            page.locator('#alphaQuery').fill('0001')
            page.locator('#alphaExact').click()
            expect(page.locator('#alphaRows')).to_contain_text('Fixture kit')
            page.locator('#alphaRows').get_by_role('button').first.click()
            expect(page.locator('#alphaDetails')).to_contain_text('5.00')
            expect(page.get_by_role('button',name='Execute — not available')).to_be_disabled()
            expect(page.get_by_role('button',name='Bulk edit — unavailable')).to_be_disabled()
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            page.get_by_role('button',name='Sign out',exact=True).click()
            expect(page.locator('h1')).to_have_text('Employee PIN sign-in')
            assert page.request.get(base+'/tools/product-manager/mount.js').status==401
            assert not errors and not foreign
            ctx.close()
            print('PASS_HOSTED_BROWSER '+str(width),flush=True)
    finally:browser.close()
