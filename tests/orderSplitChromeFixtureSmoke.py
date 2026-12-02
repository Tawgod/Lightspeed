"""Opt-in local Chromium rehearsal; no server, vendor, credentials or extension package."""
import hashlib
import json
import os
import pathlib
from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parent / 'fixtures'
PINS = {
    'pickup': 'a92ae1383466826bed3f5a6071c15aa5dbf7f828654ee378d2fa3f96e199dcfe',
    'review': '1b135b585a7be0e114d3824d9aa2303b90af85a9bddff6e3e9cc99b2fad500c1',
}

def run_pickup(frame):
    frame.locator('#query').fill('Alex')
    assert frame.locator('#customer option').count() == 3
    assert frame.locator('#recall').is_disabled()
    frame.locator('#customer').select_option('fixture-a')
    frame.locator('#sale').select_option('fixture-0012')
    assert '0.00 USD' in frame.locator('#credit').inner_text()
    frame.locator('#recall').click()
    result = json.loads(frame.locator('#result').inner_text())
    assert result['simulated'] and not result['executionEnabled'] and result['saleId'] == 'fixture-0012'
    frame.locator('[data-line-id="line-1"]').fill('1')
    frame.locator('#pickup').click()
    result = json.loads(frame.locator('#result').inner_text())
    assert result['baseSaleId'] == 'fixture-0012' and result['destinationSaleId'] is None
    assert result['remaining'][0]['outstanding'] == 1 and result['checkoutLines'][0]['quantity'] == 1
    assert frame.locator('html').evaluate('(x)=>x.scrollWidth<=x.clientWidth')
    frame.locator('[data-line-id="line-1"]').fill('3')
    frame.locator('#pickup').click()
    assert 'exceeds' in frame.locator('#result').inner_text()
    frame.locator('[data-line-id="line-1"]').fill('2')
    frame.locator('[data-line-id="line-2"]').fill('2')
    frame.locator('#pickup').click()
    assert 'Recall the full remaining order instead' in frame.locator('#result').inner_text()
    frame.locator('#customer').select_option('fixture-b')
    assert frame.locator('#sale option').count() == 2 and frame.locator('#recall').is_disabled()
    assert 'unavailable' in frame.locator('#credit').inner_text()

def run_review(frame):
    q = frame.get_by_role('searchbox')
    q.fill('Alex')
    q.press('Enter')
    cust = frame.get_by_role('combobox', name='Customer', exact=True)
    order = frame.get_by_role('combobox', name='Order', exact=True)
    base = frame.get_by_role('combobox', name='Base order', exact=True)
    expect(cust.locator('option')).to_have_count(3)
    expect(order).to_be_disabled()
    frame.get_by_role('button', name='Find suggested combinations').click()
    expect(frame.get_by_text('2 of 2 matching customers reviewed', exact=False)).to_be_visible()
    frame.get_by_role('button', name='Alex Example — fixture-a — 3 candidate orders').click()
    expect(frame.get_by_text('Customer credit: 0.00 USD', exact=True)).to_be_visible()
    expect(frame.get_by_role('checkbox')).to_have_count(3)
    frame.get_by_role('checkbox').nth(0).check()
    frame.get_by_role('checkbox').nth(1).check()
    base.select_option('fixture-0012')
    expect(frame.get_by_text('Base: 0012.', exact=False)).to_be_visible()
    expect(frame.get_by_text('Unselected visible orders: 0014.', exact=False)).to_be_visible()
    frame.get_by_role('checkbox').nth(0).uncheck()
    expect(base).to_be_disabled()
    expect(base).to_have_value('')
    order.select_option('fixture-0012')
    expect(frame.get_by_role('cell', name='0001', exact=True)).to_be_visible()
    expect(frame.get_by_role('cell', name='Unknown', exact=True)).to_have_count(2)
    assert frame.locator('html').evaluate('(x)=>x.scrollWidth<=x.clientWidth')
    for name in ['Recall to Register', 'Partial Pickup', 'Combine selected orders', 'Transfer deposit to credit']:
        expect(frame.get_by_role('button', name=name, exact=True)).to_be_disabled()
    cust.select_option('fixture-b')
    expect(frame.get_by_text('Customer credit: unavailable', exact=True)).to_be_visible()
    expect(frame.get_by_role('checkbox')).to_have_count(0)
    expect(order).to_be_disabled()
    q.fill('no match')
    frame.get_by_role('button', name='Search customers', exact=True).click()
    expect(frame.get_by_text('No matching customers.', exact=True)).to_be_visible()
    expect(cust).to_be_disabled()

def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH', '/usr/bin/chromium'), headless=True)
        for name, run in [('pickup', run_pickup), ('review', run_review)]:
            raw = (ROOT / ('split-chrome-' + name + '-v1.html')).read_bytes()
            assert hashlib.sha256(raw).hexdigest() == PINS[name]
            for size in [{'width':1280,'height':900},{'width':390,'height':844}]:
                page = browser.new_page(viewport=size)
                errors, requests = [], []
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.on('request', lambda r: requests.append(r.url))
                page.route('**/*', lambda route: route.abort())
                page.set_content('<iframe sandbox="allow-scripts" style="width:100%;height:95vh;border:0"></iframe>')
                page.locator('iframe').evaluate('(frame,html)=>frame.srcdoc=html', raw.decode('utf-8'))
                run(page.frame_locator('iframe'))
                assert not errors, errors
                assert not requests, requests
                print('PASS', name, size, 'sandboxed, zero network requests or page errors')
                page.close()
        browser.close()

if __name__ == '__main__':
    main()
