from pathlib import Path
from playwright.sync_api import sync_playwright
import json, csv
ROOT=Path(__file__).resolve().parent
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-background-networking'])
    ctx=b.new_context(accept_downloads=True)
    page=ctx.new_page(); page.set_default_timeout(5000); errors=[]; requests=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('request',lambda r:requests.append(r.url))
    page.on('dialog',lambda d:d.accept())
    page.goto((ROOT/'inventory-count-test-4.html').as_uri())
    assert 'Open local rehearsal' in page.locator('#finalStatus').inner_text(), (page.locator('#status').inner_text(),errors)
    def scan(code,qty=1):
        page.locator('#code').fill(code);page.locator('#qty').fill(str(qty));page.locator('#code').press('Enter')
    def stats():return page.locator('#stats strong').all_inner_texts()
    def passed(name):print('PASS:',name,flush=True)
    for i in range(5):scan('001234')
    assert stats()[0]=='5';passed('five repeated Enter scans')
    scan('012345678905',10);assert stats()[0]=='15' and page.locator('#qty').input_value()=='1';passed('alternate barcode, quantity reset')
    page.locator('#name').fill('Blue paint');page.get_by_role('button',name='Blue paint / B / blue',exact=True).click();assert stats()[0]=='16';passed('explicit selected product/variant by name')
    row=page.locator('#entries tr').first;row.locator('input').fill('4');row.get_by_role('button',name='Save qty').click();assert stats()[0]=='19';row=page.locator('#entries tr').first;row.get_by_role('button',name='Remove').click();assert stats()[0]=='15';passed('entry quantity correction and removal')
    scan('SHARED');assert stats()[2]=='1';page.locator('#consolidate').click();page.locator('#finalize').click();assert 'UNRESOLVED' in page.locator('#finalStatus').inner_text() or 'Mixed' in page.locator('#finalStatus').inner_text();page.get_by_role('button',name='Review: Blue paint / B / blue',exact=True).click();assert stats()[2]=='0';passed('ambiguity blocks freeze; explicit review binds original')
    page.reload();assert stats()[0]=='16';passed('browser refresh recovers state')
    page.get_by_text('Import count CSV',exact=True).click();page.locator('#importFile').set_input_files(ROOT/'sample-count.csv');page.locator('#previewImport').click();page.wait_for_function("document.getElementById('importStatus').textContent.includes('11 units')");page.locator('#commitImport').click();assert stats()[0]=='27';page.locator('#source').select_option('Employee B');page.locator('#previewImport').click();page.wait_for_function("document.getElementById('importStatus').textContent.includes('Duplicate')");assert stats()[0]=='27';passed('import 11 units; same origin blocked across employees')
    page.locator('#origin').select_option('Count sheet B');page.locator('#previewImport').click();page.wait_for_function("document.getElementById('importStatus').textContent.includes('Identical content')");page.locator('#commitImport').click();assert stats()[0]=='38';passed('confirmed independent origin accepted')
    page.locator('#consolidate').click();page.locator('#filter').select_option('over');page.locator('#sort').select_option('value');with_download=page.expect_download()
    with with_download as d: page.locator('#export').click()
    text=Path(d.value.path()).read_text();assert all(len(r)==29 for r in csv.reader(text.splitlines()));passed('filtered 29-column CSV download')
    page.locator('#finalize').click();assert 'Finalized' in page.locator('#finalStatus').inner_text();assert page.locator('#scan button').is_disabled()
    with page.expect_download() as d:page.locator('#manifest').click()
    m=json.loads(Path(d.value.path()).read_text());assert m['executable'] is False and m['retryAllowed'] is False;page.reload();assert page.locator('#scan button').is_disabled();passed('Employee B freeze, manifest download and refresh lock')
    page.locator('#reset').click();assert stats()[0]=='0';page.locator('#catalogFile').set_input_files(ROOT/'catalog-template.csv');page.locator('#loadCatalog').click();page.wait_for_function("document.getElementById('catalogStatus').textContent.includes('5 local')");scan('CUSTOM-002');scan('00000000000001');scan('001234');assert stats()==['3','1','0'];scan('1234');assert stats()[2]=='1' and 'Not in local export' in page.locator('#status').inner_text();page.locator('#consolidate').click();page.locator('#filter').select_option('all');assert 'Known valuation totals unavailable' in page.locator('#reportStatus').inner_text();passed('catalog import, repeated typed identifiers, leading zeros and unknown valuation')
    assert not errors,errors
    assert all(u.startswith(('file:','blob:','data:')) for u in requests),requests
    passed('no page errors and no external requests')
    b.close()
