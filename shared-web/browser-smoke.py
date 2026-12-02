"""Fictional-only Chromium smoke; requires Python Playwright and Chromium."""
import os, subprocess, time, socket, urllib.request
from playwright.sync_api import sync_playwright, expect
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
            assert page.get_by_role('heading',name='Store Operations Dashboard',exact=True).is_visible()
            assert page.get_by_role('heading',name='Quick Actions',exact=True).is_visible()
            assert page.get_by_role('heading',name='Priority Review',exact=True).is_visible()
            toggle=page.get_by_role('button',name='Hide navigation',exact=True)
            expect(toggle).to_be_visible()
            nav=page.get_by_role('navigation')
            before=page.locator('main').bounding_box()
            toggle.focus();toggle.press('Enter')
            expect(page.get_by_role('button',name='Show navigation',exact=True)).to_have_attribute('aria-expanded','false')
            expect(nav).to_have_count(0)
            after=page.locator('main').bounding_box()
            if width==1280: assert after['width']>=before['width']+200,(before,after)
            else: assert after['y']<before['y'],(before,after)
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            page.reload()
            expect(page.get_by_role('button',name='Show navigation',exact=True)).to_be_visible()
            page.get_by_role('button',name='Show navigation',exact=True).click()
            expect(nav).to_be_visible()
            expect(page.get_by_role('button',name='Hide navigation',exact=True)).to_have_attribute('aria-expanded','true')
            page.get_by_role('navigation').get_by_role('link',name='Employee Home',exact=True).click()
            assert page.url == origin+prefix+'/employee/'
            assert page.get_by_role('heading',name='Employee Home',exact=True).is_visible()
            for label in ('My Timeclock','My Schedule','My PTO','My Pay History'):
                assert page.get_by_role('main').get_by_role('heading',name=label,exact=True).is_visible()
            assert page.get_by_role('main').get_by_text('Priority Review',exact=True).count()==0
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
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

def run_interactive(browser, prefix, public_origin):
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0)); port = sock.getsockname()[1]
    origin = f'http://127.0.0.1:{port}'
    env = dict(os.environ, HC_WEB_FIXTURE_ONLY='1', HC_PUBLIC_BASE_PATH=prefix,
               HC_PUBLIC_ORIGIN=public_origin, PORT=str(port), HOST='127.0.0.1')
    code = """
import {createHash} from 'node:crypto';
import {createPortalServer} from './shared-web/portal.mjs';
const script='document.getElementById("demo").onclick=()=>document.getElementById("result").textContent="Fictional selected";';
const html='<!doctype html><html><body><button id="demo">Select example</button><p id="result"></p><script>'+script+'</script></body></html>';
const interactiveMounts=[{routeId:'products',owner:'Product Manager',sourceRevision:'a'.repeat(40),mode:'fictional-only',html,sha256:createHash('sha256').update(html).digest('hex'),scriptHashes:[createHash('sha256').update(script).digest('base64')]}];
interactiveMounts.push({...interactiveMounts[0],routeId:'settings',owner:'Admin'});
const downloadPreview={mode:'fictional-only',releaseId:'example-1',version:'0.0.3',sourceRevision:'b'.repeat(40),sha256:'c'.repeat(64),sizeBytes:123,compatibility:'Example only',instructions:'Fictional instructions'};
createPortalServer({publicOrigin:process.env.HC_PUBLIC_ORIGIN,basePath:process.env.HC_PUBLIC_BASE_PATH,fixtureOnly:process.env.HC_WEB_FIXTURE_ONLY==='1',interactiveMounts,downloadPreview}).listen(Number(process.env.PORT),'127.0.0.1');
"""
    proc = subprocess.Popen(['node','--input-type=module','-e',code],cwd=ROOT,env=env)
    try:
        for _ in range(100):
            try:
                with urllib.request.urlopen(origin+prefix+'/health',timeout=1) as res:
                    assert res.read()==b'fictional-preview-only'
                break
            except OSError:
                time.sleep(.05)
        else: raise RuntimeError('Interactive preview failed to start')
        page=browser.new_page(viewport={'width':390,'height':800})
        external,errors=[],[]
        page.on('request',lambda req: external.append(req.url) if not req.url.startswith(origin+'/') else None)
        page.on('pageerror',lambda err: errors.append(str(err)))
        assert page.goto(origin+prefix+'/tools/product-manager/').status==200
        locator=page.locator('iframe')
        assert locator.get_attribute('sandbox')=='allow-scripts'
        frame=page.frame_locator('iframe')
        frame.get_by_role('button',name='Select example').click()
        assert frame.get_by_text('Fictional selected').is_visible()
        child=page.frames[1]
        assert child.evaluate("""() => {try {parent.document.body;return false;}catch(e){return e.name==='SecurityError';}}""")
        assert child.evaluate("""() => {try {localStorage.setItem('x','y');return false;}catch(e){return e.name==='SecurityError';}}""")
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        page.get_by_role('navigation').get_by_role('link',name='Settings',exact=True).click()
        assert page.url==origin+prefix+'/admin/settings/'
        page.frame_locator('iframe').get_by_role('button',name='Select example').click()
        assert page.frame_locator('iframe').get_by_text('Fictional selected').is_visible()
        assert page.request.post(origin+prefix+'/portal-api/v1/settings/test-send').status==405
        print(f'PASS {prefix or "root"} Admin Settings synthetic mount and test-send denial')
        page.get_by_role('navigation').get_by_role('link',name='Downloads',exact=True).click()
        assert page.get_by_text('Employee PIN sign-in required.').is_visible()
        assert page.get_by_text('0.0.3',exact=True).count()==0
        assert page.get_by_role('button',name='Download Chrome Addon').is_disabled()
        assert page.request.get(origin+prefix+'/downloads/chrome-addon/example-1').status==503
        assert not page.context.cookies() and not external and not errors,(external,errors)
        page.close()
        print(f'PASS {prefix or "root"} Chromium interactive fixture, opaque frame, storage denial, PIN gate, hidden release metadata and download denial')
    finally:
        proc.terminate();proc.wait(timeout=5)

def run_timeclock(browser, prefix, public_origin):
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0)); port=sock.getsockname()[1]
    origin=f'http://127.0.0.1:{port}'
    env=dict(os.environ,HC_WEB_FIXTURE_ONLY='1',HC_PUBLIC_BASE_PATH=prefix,HC_PUBLIC_ORIGIN=public_origin,PORT=str(port),HOST='127.0.0.1')
    proc=subprocess.Popen(['node','shared-web/accepted-preview-entry.mjs'],cwd=ROOT,env=env)
    try:
        for _ in range(100):
            try:
                with urllib.request.urlopen(origin+prefix+'/health',timeout=1) as res:
                    assert res.read()==b'fictional-preview-only'
                break
            except OSError: time.sleep(.05)
        else: raise RuntimeError('Timeclock composition failed to start')
        for width in (1280,390):
            page=browser.new_page(viewport={'width':width,'height':800})
            errors,external=[],[]
            page.on('pageerror',lambda err:errors.append(str(err)))
            page.on('console',lambda msg:errors.append(msg.text) if msg.type=='error' else None)
            page.on('request',lambda req:external.append(req.url) if not req.url.startswith(origin+'/') else None)
            assert page.goto(origin+prefix+'/timeclock/').status==200
            frame=page.frame_locator('iframe')
            try:
                frame.get_by_role('heading',name='Your recorded time',exact=True).wait_for(state='visible',timeout=15000)
            except Exception:
                print('TIMEclock mount diagnostic', {'errors':errors,'external':external,'frames':[(f.url, f.locator('body').inner_text(timeout=2000)[:400]) for f in page.frames], 'assetStatus':page.request.get(origin+prefix+'/portal-assets/timeclock/frame.html').status},flush=True)
                raise
            assert frame.get_by_text('Clocked in',exact=True).is_visible()
            before=page.locator('iframe').bounding_box()
            page.get_by_role('button',name='Hide navigation',exact=True).click()
            expect(page.get_by_role('button',name='Show navigation',exact=True)).to_be_visible()
            after=page.locator('iframe').bounding_box()
            if width==1280: assert after['width']>=before['width']+200
            else: assert after['y']<before['y']
            expect(frame.get_by_text('Clocked in',exact=True)).to_be_visible()
            page.get_by_role('button',name='Show navigation',exact=True).click()
            frame.get_by_role('button',name='Report',exact=True).first.click()
            frame.get_by_label('What needs correction?').fill('Fictional browser correction')
            frame.get_by_role('button',name='Send request',exact=True).click()
            assert frame.get_by_text('Demo correction request submitted.').is_visible()
            frame.locator('[data-tab=review]').click()
            assert frame.get_by_text('Fictional browser correction',exact=True).is_visible()
            frame.locator('[data-tab=schedule]').click()
            assert frame.get_by_role('heading',name='My schedule & available shifts').is_visible()
            frame.locator('[data-tab=pto]').click()
            assert frame.get_by_role('heading',name='My time off').is_visible()
            frame.locator('[data-tab=notifications]').click()
            assert frame.get_by_role('heading',name='My notifications').is_visible()
            page.reload()
            frame.get_by_role('heading',name='Your recorded time',exact=True).wait_for(state='visible',timeout=15000)
            page.get_by_role('navigation').get_by_role('link',name='Timeclock Administration',exact=True).click()
            frame=page.frame_locator('iframe')
            assert frame.get_by_role('heading',name='Attendance records',exact=True).is_visible()
            frame.get_by_role('button',name='+ Add entry').click()
            frame.locator('[data-tc=editor]').get_by_label('Reason (required)').fill('Fictional browser added entry')
            frame.get_by_role('button',name='Review entry',exact=True).click()
            assert frame.get_by_role('button',name='Save entry',exact=True).is_enabled()
            frame.get_by_role('button',name='Save entry',exact=True).click()
            assert frame.get_by_text('Attendance saved to fictional memory.').is_visible()
            frame.locator('[data-tab=audit]').click()
            assert frame.get_by_text('Fictional browser added entry',exact=True).is_visible()
            frame.locator('[data-tab=schedule]').click()
            assert frame.get_by_role('heading',name='Shift schedule',exact=True).is_visible()
            frame.locator('[data-tab=employees]').click()
            assert frame.get_by_role('heading',name='Employee management',exact=True).is_visible()
            frame.locator('[data-tab=payroll]').click()
            assert frame.get_by_role('button',name='Finalize (not available)').is_disabled()
            assert page.locator('iframe').get_attribute('sandbox')=='allow-scripts'
            assert not page.context.cookies() and not errors and not external,(errors,external)
            page.close()
            print(f'PASS {prefix or "root"} Timeclock owner artifacts Chromium {width}px: history, request, schedule/PTO/notifications, admin review/save, audit, employees/payroll and isolation')
    finally:
        proc.terminate();proc.wait(timeout=5)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None,args=['--no-sandbox'])
    try:
        run(browser,'/HobbyCorner','https://hc-january-portal-fixture-preview.up.railway.app')
        run(browser,'','https://hobbycorner-preview.invalid')
        run_interactive(browser,'/HobbyCorner','https://timcorp-preview.invalid')
        run_interactive(browser,'','https://hobbycorner-preview.invalid')
        if os.environ.get('HC_WEB_TEST_TIMECLOCK_OWNER') == '1':
            run_timeclock(browser,'/HobbyCorner','https://timcorp-preview.invalid')
            run_timeclock(browser,'','https://hobbycorner-preview.invalid')
        else:
            print('OWNER GATE NOT RUN: Timeclock reciprocal browser remains blocked; shell acceptance only')
    finally:
        browser.close()
