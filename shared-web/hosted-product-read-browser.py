"""Private hosted presentation acceptance through disposable loopback TLS only.
No real PIN, device enrollment, vendor data, deployment or public access."""
import json, sys, traceback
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
            print('STAGE '+str(width)+' navigation',flush=True)
            assert page.goto(base+'/').status==200
            print('STAGE '+str(width)+' roster',flush=True)
            page.locator('select[name=employeeId]').select_option('91001')
            page.locator('input[name=pin]').fill(cfg['pin'])
            print('STAGE '+str(width)+' sign-in',flush=True)
            page.get_by_role('button',name='Sign in',exact=True).click()
            expect(page.locator('#session-state')).to_have_text('Shared session active')
            print('STAGE '+str(width)+' mounted',flush=True)
            if cfg.get('bounded'):
                page.get_by_role('button',name='Read reviewed product').click(timeout=5000)
                expect(page.locator('#pmReviewedDetails')).to_contain_text('5.00')
                expect(page.locator('#pmReviewedDetails')).to_contain_text('Partial returned projection')
                assert page.locator('#alphaQuery').count()==0
                assert page.locator('#alphaStage').count()==0
                print('PASS_BOUNDED_READ '+str(width),flush=True)
            else:
                page.locator('#alphaNamespace').select_option('UPC',timeout=5000)
                print('STAGE '+str(width)+' namespace',flush=True)
                page.locator('#alphaQuery').fill('0001',timeout=5000)
                print('STAGE '+str(width)+' query',flush=True)
                page.locator('#alphaExact').click(timeout=5000)
                print('STAGE '+str(width)+' lookup',flush=True)
                expect(page.locator('#alphaRows')).to_contain_text('Fixture kit')
                page.locator('#alphaRows').get_by_role('button').first.click()
                print('STAGE '+str(width)+' details',flush=True)
                expect(page.locator('#alphaDetails')).to_contain_text('5.00')
                expect(page.get_by_role('button',name='Execute — not available')).to_be_disabled()
                expect(page.locator('button').filter(has_text='Execute bulk edit — unavailable')).to_be_disabled()
            print('STAGE '+str(width)+' layout',flush=True)
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            print('STAGE '+str(width)+' sign-out',flush=True)
            page.get_by_role('button',name='Sign out',exact=True).click()
            expect(page.locator('h1')).to_have_text('Employee PIN sign-in')
            assert page.request.get(base+'/tools/product-manager/mount.js').status==401
            assert not errors and not foreign
            ctx.close()
            print('PASS_HOSTED_BROWSER '+str(width),flush=True)
    except Exception as e:
        print('BROWSER_FAILURE '+type(e).__name__+' line '+str(traceback.extract_tb(e.__traceback__)[0].lineno),flush=True)
        print('SAFE_UI_STATE '+str(page.locator('#session-state').count())+' '+str(page.locator('#alphaNamespace').count())+' '+str(page.locator('#alphaQuery').count())+' '+str(page.locator('#alphaExact').count()),flush=True)
        for reason in ('intercepts pointer events','outside of the viewport','element is not stable','element is not visible','element is not enabled'):
            if reason in str(e): print('CLICK_REASON '+reason,flush=True)
        print('CLICK_GEOMETRY '+str(page.locator('#alphaExact').evaluate("""el=>{const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,hit=document.elementFromPoint(x,y);return {x,y,width:r.width,height:r.height,hit:hit?.tagName,hitId:hit?.id,disabled:el.disabled}}""")) if page.locator('#alphaExact').count() else 'CLICK_GEOMETRY unavailable',flush=True)
        raise
    finally:browser.close()
