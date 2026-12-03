"""Opt-in local Chromium rehearsal for the disconnected Web-owned Downloads mount."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

s = (Path(__file__).resolve().parents[1] / 'extension/web-downloads-shell.html').read_text()
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH', '/usr/bin/chromium'), headless=True)
    print('Chromium', b.version)
    for w, h in [(1280,900), (390,844)]:
        page = b.new_page(viewport={'width':w, 'height':h})
        requests, errors = [], []
        page.on('request', lambda req:requests.append(req.url))
        page.on('pageerror', lambda e:errors.append(str(e)))
        page.route('**/*', lambda r:r.abort())
        page.set_content('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><main>'+s+'</main></html>')
        assert page.get_by_role('button',name='Download selected release').is_disabled()
        assert page.get_by_role('table').get_by_text('No releases available.').is_visible()
        assert page.locator('a,form,script,input').count()==0
        page.get_by_text('Install an approved test release',exact=True).click()
        assert page.get_by_text('Sign in through the shared Hobby Corner website when access is enabled.').is_visible()
        page.get_by_text('Return to the previous extension',exact=True).click()
        assert page.get_by_text('Remove the test extension',exact=False).is_visible()
        assert page.locator('html').evaluate('(x)=>x.scrollWidth<=x.clientWidth')
        assert not requests and not errors
        print('PASS', w,h,'empty release list, disabled download, help disclosures, no network/errors/overflow')
        page.close()
    b.close()
