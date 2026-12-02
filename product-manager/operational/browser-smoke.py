"""Disposable local Chromium test of owner page; synthetic GET/renderer ports only.
No actual session, credentials, vendor access, writer, deployment or PDF renderer.
Run from product-manager: python operational/browser-smoke.py
Requires locally available Python Playwright and Chromium; no install/CI dispatch.
"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit
import os
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
assets = {x: (root / x).read_bytes() for x in (
    'operational/mount.mjs', 'operational/workspace.mjs', 'operational/page-body.mjs',
    'operational/page.css', 'rehearsal/core-alpha-view.mjs',
    'rehearsal/core-alpha-consumer.mjs', 'fixture/label-print-request.mjs')}
page = b'''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>PM isolated synthetic browser acceptance</title><link rel="stylesheet" href="operational/page.css"><body><main id="root"></main><script type="module" src="harness.mjs"></script></body></html>'''
harness = b'''import {mountProductManager} from './operational/mount.mjs';
import {buildLabelPrintRequest} from './fixture/label-print-request.mjs';
const a={productId:'FIXTURE-A',variantId:null,name:'Fictional kit',active:true},b={productId:'FIXTURE-B',variantId:null,name:'Fictional paint',active:true};
const rows=[a,b];const now='2026-12-02T00:00:00.000Z',money=amount=>({amount,currency:'USD',basis:'fictional'});
window.reads=[];window.renders=[];let revoked=false,withdraw;
const ok=data=>({status:200,body:{version:'hc.alpha.read/1',readOnly:true,revision:'fixture-r1',complete:true,observedAt:now,data}});
const get=async path=>{if(revoked)return {status:401};window.reads.push(path);const u=new URL(path,location.origin);const p=u.pathname;
 if(p.endsWith('/catalog/lookup')){const found=rows.filter(t=>(t===a?'00007':'00008')===u.searchParams.get('value'));return ok({status:found.length?'EXACT_UNIQUE':'NO_MATCH',complete:true,candidates:found});}
 if(p.endsWith('/catalog/search'))return ok({status:'CANDIDATES',complete:true,candidates:rows});
 if(p.endsWith('/catalog/selection'))return ok({status:'VERIFIED_SELECTION',complete:true,candidates:rows.filter(t=>t.productId===u.searchParams.get('productId')&&u.searchParams.get('variantId')==='')});
 if(p.includes('/products/')){const t=rows.find(t=>p.endsWith('/'+t.productId));return ok({...t,sku:t===a?'00007':'00008',retail:money(t===a?'0.00':'4.25'),wholesale:money('1.00'),identifiers:[{kind:'UPC',value:'00001'}],description:'Literal <tag>',tagIds:[],supplierLinks:[]});}
 throw Error('Unexpected synthetic read');};
const mount=mountProductManager({root:document.querySelector('#root'),get,onSessionInvalidated(fn){withdraw=fn;return()=>{}},buildLabelPrintRequest,renderLabelPdf:async q=>{window.renders.push(q);return new Blob(['%PDF- synthetic response marker; NOT a rendered PDF'],{type:'application/pdf'})}});
window.withdraw=()=>{revoked=true;withdraw()};window.pmReady=true;
'''
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        path=urlsplit(self.path).path
        prefix='/HobbyCorner/tools/product-manager/' if path.startswith('/HobbyCorner/') else '/tools/product-manager/'
        if not path.startswith(prefix): self.send_error(404); return
        key=path[len(prefix):]
        data=page if not key else harness if key=='harness.mjs' else assets.get(key)
        if data is None: self.send_error(404);return
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8' if not key else 'text/css' if key.endswith('.css') else 'text/javascript')
        self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(data)
    def log_message(self,*args): pass

server=ThreadingHTTPServer(('127.0.0.1',0),Handler);Thread(target=server.serve_forever,daemon=True).start()
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
        for prefix in ('','/HobbyCorner'):
            for width in (1280,390):
                ctx=browser.new_context(viewport={'width':width,'height':900});tab=ctx.new_page();errs=[];foreign=[]
                origin=f'http://127.0.0.1:{server.server_port}'
                tab.on('pageerror',lambda e:errs.append(str(e)))
                def route(r):
                    if r.request.url.startswith(origin+'/'):r.continue_()
                    else:foreign.append(r.request.url);r.abort()
                tab.route('**/*',route)
                tab.goto(origin+prefix+'/tools/product-manager/');tab.wait_for_function('window.pmReady===true')
                n=lambda suffix: tab.locator('#alpha'+suffix)
                expect(n('Rows').locator('tr')).to_have_count(0)
                n('Namespace').select_option('SKU');n('Query').fill('00007');n('Query').press('Enter')
                expect(n('Rows').locator('tr')).to_have_count(1);n('Rows').get_by_role('button').first.click();expect(n('Details')).to_contain_text('00007')
                n('Field').select_option('name');n('Amount').fill('Fictional renamed kit');n('Amount').press('Enter');expect(n('Shelf')).to_contain_text('Fictional kit → Fictional renamed kit')
                n('Field').select_option('sku');n('Amount').fill('00009');n('Stage').click();expect(n('Shelf')).to_contain_text('00007 → 00009');n('RevalidateShelf').click();expect(n('ShelfStatus')).to_contain_text('2 staged original')
                expect(tab.get_by_role('button',name='Execute — not available')).to_be_disabled();expect(tab.get_by_role('button',name='Bulk edit — unavailable')).to_be_disabled()
                tab.get_by_text('Prepare standalone creation',exact=True).click();n('CreateName').fill('Fictional new item');n('CreateSku').fill('000012');n('CreateRetail').fill('12.50');n('CreatePreview').click();expect(n('CreateStatus')).to_contain_text('000012');n('CreateDiscard').click()
                n('Clear').click();n('Query').fill('Fictional');n('Name').click();expect(n('Rows').locator('tr')).to_have_count(2)
                for i,qty in enumerate(('2','3')):
                    n('Rows').locator('tr').nth(i).get_by_role('button').first.click();expect(n('Details')).to_contain_text('00007' if i==0 else '00008');n('LabelQty').fill(qty);n('QueueLabel').click()
                n('LabelRow').fill('3');n('LabelCol').fill('2');n('RenderLabelBatch').click();expect(n('PdfLink').get_by_role('link')).to_have_count(1)
                assert tab.evaluate('window.renders.length')==1
                assert tab.evaluate('window.renders[0].request.items.map(i=>[i.sku,i.qty])')==[['00007',2],['00008',3]]
                assert tab.evaluate('window.renders[0].selections.map(i=>[i.productId,i.variantId,i.qty])')==[['FIXTURE-A',None,2],['FIXTURE-B',None,3]]
                assert tab.evaluate('window.renders[0].request.startRow')==3
                assert tab.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'Page overflows {width}'
                n('LabelCol').fill('1');expect(n('PdfLink').get_by_role('link')).to_have_count(0)
                tab.evaluate('window.withdraw()');expect(tab.locator('#root')).to_be_empty();assert not errs,errs;assert not foreign,foreign
                print(f'PASS {prefix or "root"} {width}px exact latest owner DOM: keyboard lookup, name/SKU stage, shelf review, creation preview, multi-product PDF response seam, invalidation, no horizontal page overflow',flush=True)
                ctx.close()
        browser.close()
finally:server.shutdown();server.server_close()
