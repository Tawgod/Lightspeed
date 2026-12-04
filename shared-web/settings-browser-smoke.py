"""Independent Settings owner acceptance; local fictional HTTP only."""
import os, subprocess, time, socket, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parent.parent
def run(browser,prefix):
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    origin=f'http://127.0.0.1:{port}'
    env=dict(os.environ,HC_WEB_FIXTURE_ONLY='1',HC_PUBLIC_BASE_PATH=prefix,HC_PUBLIC_ORIGIN='https://preview.invalid',PORT=str(port),HOST='127.0.0.1')
    proc=subprocess.Popen(['node','shared-web/settings-entry.mjs'],cwd=ROOT,env=env)
    try:
        for _ in range(100):
            try:
                with urllib.request.urlopen(origin+prefix+'/health',timeout=1) as res:
                    assert res.read()==b'fictional-preview-only'
                break
            except OSError: time.sleep(.05)
        else: raise RuntimeError('Settings server unavailable')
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
        page.get_by_role('navigation').get_by_role('link',name='Settings',exact=True).click()
        f=page.frame_locator('iframe')
        q=lambda id:f.locator('#'+id)
        expect(f.get_by_role('tab',name='Live')).to_have_attribute('aria-selected','true')
        expect(q('idle')).to_be_visible()
        expect(q('global-channelId')).to_be_hidden()
        f.get_by_role('tab',name='Test').click()
        expect(q('idle')).to_be_hidden()
        expect(f.get_by_role('heading',name='Notification testing')).to_be_visible()
        expect(q('effective')).to_contain_text('global |')
        expect(q('effective')).to_contain_text('990000000000000002')
        q('tool-enabled').check()
        expect(q('effective')).to_have_text('INVALID_TEST_DESTINATION')
        expect(q('simulate')).to_be_disabled()
        q('tool-guildId').fill('990000000000000001')
        q('tool-channelId').fill('990000000000000003')
        expect(q('effective')).to_contain_text('tool |')
        expect(q('simulate')).to_be_disabled()
        q('event-enabled').check()
        expect(q('effective')).to_have_text('INVALID_TEST_DESTINATION')
        q('event-guildId').fill('990000000000000001')
        q('event-channelId').fill('990000000000000004')
        q('event-userId').fill('990000000000000005')
        q('event-roleId').fill('990000000000000006')
        expect(q('effective')).to_contain_text('event |')
        expect(q('content')).to_contain_text('[TEST]')
        expect(q('content')).to_contain_text('<@990000000000000005>')
        q('save').click()
        expect(q('message')).to_contain_text('fictional memory only')
        q('simulate').click()
        expect(q('message')).to_contain_text('No Discord message sent')
        expect(q('history')).to_contain_text('SIMULATED')
        q('simulate').click()
        expect(q('message')).to_contain_text('Already simulated')
        q('event-enabled').uncheck()
        expect(q('effective')).to_contain_text('tool |')
        q('tool-enabled').uncheck()
        expect(q('effective')).to_contain_text('global |')
        q('global-channelId').fill('')
        expect(q('effective')).to_have_text('INVALID_TEST_DESTINATION')
        expect(q('simulate')).to_be_disabled()
        q('discard').click()
        expect(q('effective')).to_contain_text('event |')
        q('mode').select_option('normal')
        expect(q('simulate')).to_be_disabled()
        expect(q('content')).to_have_text('No test payload.')
        q('discard').click()
        f.get_by_role('tab',name='Live').click()
        q('idle').fill('0')
        q('save').click()
        expect(q('message')).to_contain_text('1-480')
        q('discard').click()
        q('supplier').select_option('S01')
        q('review-days').fill('3')
        q('overdue-days').fill('10')
        q('apply-threshold').click()
        expect(q('threshold-source')).to_have_text('Supplier override')
        q('inherit').click()
        expect(q('threshold-source')).to_have_text('Global default')
        page.reload()
        expect(f.get_by_role('tab',name='Live')).to_have_attribute('aria-selected','true')
        f.get_by_role('tab',name='Test').click()
        expect(q('effective')).to_contain_text('global |')
        expect(q('revision')).to_contain_text('fixture-1')
        expect(q('history')).to_be_empty()
        assert page.goto(origin+prefix+'/admin/settings/?tab=test').status==200
        expect(f.get_by_role('tab',name='Test')).to_have_attribute('aria-selected','true')
        expect(q('global-channelId')).to_be_visible()
        assert page.locator('iframe').get_attribute('sandbox')=='allow-scripts'
        assert page.request.post(origin+prefix+'/portal-api/v1/settings/test-send').status==405
        assert not errors and not external and not page.context.cookies(),(errors,external)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        child=page.frames[1]
        assert child.evaluate('document.documentElement.scrollWidth <= innerWidth')
        page.close()
        print(f'PASS Settings v2 {prefix or "root"} {width}px: defaults, overrides, fail closed, simulation, settings, reload, isolation')
with sync_playwright() as p:
    browser=p.chromium.launch(args=['--no-sandbox'])
    try:
        if os.environ.get('HC_WEB_DEPLOYED_SETTINGS')=='1':
            exercise(browser,'https://hc-january-portal-fixture-preview.up.railway.app','/HobbyCorner')
        else:
            run(browser,'/HobbyCorner');run(browser,'')
    finally: browser.close()
