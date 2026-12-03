import test from 'node:test';
import assert from 'node:assert/strict';
import {createScannerReadPort,mountProductScanner} from '../extension/product-scanner/scanner-operational.mjs';
class El{
 constructor(doc,tag){this.ownerDocument=doc;this.tag=tag;this.children=[];this.listeners=new Map();this.value='';this.disabled=false;this.checked=false;this.textContent='';this.files=[];}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 addEventListener(k,f){this.listeners.set(k,f);}
 removeEventListener(k,f){if(this.listeners.get(k)===f)this.listeners.delete(k);}
 setAttribute(k,v){this[k]=v;}
 querySelector(s){for(const n of this.children){if(s[0]==='#'?n.id===s.slice(1):n.tag===s)return n;const c=n.querySelector(s);if(c)return c;}return null;}
 fire(k,e={}){return this.listeners.get(k)?.({preventDefault(){},...e});}
 focus(){}select(){}
}
const root=()=>{const doc={createElement:t=>new El(doc,t)};return new El(doc,'main');};
const session=()=>{let close,removed=0;return {on:fn=>{close=fn;return ()=>{removed++;}},withdraw:()=>close(),get removed(){return removed;}}};
const ops=['catalog.lookup','catalog.selection','product.read','catalog.name'];
const target={productId:'p1',variantId:null,name:'Real-shaped item',active:true};
const env=(data,complete=true)=>({status:200,body:{version:'hc.alpha.read/1',readOnly:true,revision:'r1',observedAt:'2026-12-03T00:00:00.000Z',complete,data}});
test('operational port exact GET contracts, literal identifiers, no unadmitted or mutation operation',async()=>{
 const calls=[],port=createScannerReadPort({get:async p=>{calls.push(p);return env({});},releaseOperations:ops});
 assert.equal(port.lookup,true);await port.request('catalog.lookup',{value:' 0001 +',kind:'CUSTOM'});await port.request('catalog.name',{q:'Paint',limit:100,matchFields:'name,identifier'});await port.request('catalog.selection',{productId:'p1',variantId:''});await port.request('product.read',{productId:'p1',variantId:'blue'});
 assert.deepEqual(calls,['/api/hc/v1/catalog/lookup?value=+0001+%2B&kind=CUSTOM','/api/hc/v1/catalog/search?q=Paint&limit=100&matchFields=name%2Cidentifier','/api/hc/v1/catalog/selection?productId=p1&variantId=','/api/hc/v1/products/p1?variantId=blue']);
 await assert.rejects(()=>port.request('product.write',{}),/DENIED/);await assert.rejects(()=>port.request('product.read',{productId:'../x',variantId:''}),/INVALID/);assert.equal(calls.length,4);
 const narrow=createScannerReadPort({get:async()=>{throw Error('not called')},releaseOperations:['product.read']});assert.equal(narrow.lookup,false);await assert.rejects(()=>narrow.request('catalog.lookup',{value:'0001'}),/DENIED/);
});
test('no catalog release: no search controls or API requests, local real-shaped document review works and withdrawal clears it',async()=>{
 const r=root(),s=session();let calls=0;mountProductScanner({root:r,get:async()=>{calls++;throw Error('not called')},onSessionInvalidated:s.on,releaseOperations:[],localDocumentReview:true});
 assert.equal(r.querySelector('#scan-identifier'),null);const text=r.querySelector('#scanner-document-text');text.value='Vendor SKU,Qty\n'+Array.from({length:105},(_,i)=>String(i+1).padStart(4,'0')+','+(i===104?'bad':'02')).join('\n');r.querySelector('#scanner-document-separator').value='comma';await r.querySelector('#scanner-document-inspect').fire('click');r.querySelector('#scanner-document-type').value='INVOICE';await r.querySelector('#scanner-document-preview').fire('click');assert.match(r.querySelector('#scanner-document-range').textContent,/1–100 of 105/);await r.querySelector('#scanner-document-next').fire('click');assert.match(r.querySelector('#scanner-document-range').textContent,/101–105 of 105/);const filter=r.querySelector('#scanner-document-warnings');filter.checked=true;await filter.fire('change');assert.match(r.querySelector('#scanner-document-range').textContent,/1–1 of 1/);const table=r.querySelector('table');assert.equal(table.children[1].children[0].textContent,'106');assert.equal(table.children[1].children[1].textContent,'0105');s.withdraw();assert.equal(r.children.length,0);assert.equal(text.value,'');assert.equal(s.removed,1);assert.equal(calls,0);
});
test('approved scanner read mounts real shared lookup and partial details, no name mode without release',async()=>{
 const r=root(),s=session(),calls=[];mountProductScanner({root:r,onSessionInvalidated:s.on,releaseOperations:ops.slice(0,3),get:async p=>{calls.push(p);if(p.includes('/lookup?'))return env({status:'EXACT_UNIQUE',complete:true,candidates:[target]});if(p.includes('/selection?'))return env({status:'VERIFIED_SELECTION',complete:true,candidates:[target]});return env({productId:'p1',variantId:null,retail:{amount:'0.00',currency:'USD',basis:'excluding_tax'}},false);}});
 assert.equal(r.querySelector('#scan-search-mode').children.length,1);r.querySelector('#scan-identifier').value='0001';r.querySelector('#scan-kind').value='CUSTOM';await r.querySelector('#scan-find').fire('click');assert.deepEqual(calls,['/api/hc/v1/catalog/lookup?value=0001&kind=CUSTOM','/api/hc/v1/catalog/selection?productId=p1&variantId=']);await r.querySelector('#lookup-results').children[1].fire('click');assert.equal(calls[2],'/api/hc/v1/products/p1?variantId=');assert.match(r.querySelector('#lookup-results').children[2].children[0].textContent,/Incomplete.*read only/);s.withdraw();assert.equal(r.children.length,0);
});
test('withdrawal during file read or lookup cannot repopulate root, and mount requires protected host',async()=>{
 const r=root(),s=session();let resolve;mountProductScanner({root:r,onSessionInvalidated:s.on,releaseOperations:ops,localDocumentReview:true,get:()=>new Promise(x=>resolve=x)});r.querySelector('#scan-identifier').value='0001';const pending=r.querySelector('#scan-find').fire('click');const file=r.querySelector('#scanner-document-file');let release;file.files=[{name:'x.csv',size:10,text:()=>new Promise(x=>release=x)}];const pendingFile=file.fire('change');s.withdraw();resolve(env({status:'EXACT_UNIQUE',complete:true,candidates:[target]}));release('Vendor SKU,Qty\n0001,2');await pending;await pendingFile;assert.equal(r.children.length,0);assert.throws(()=>mountProductScanner({root:r,get:()=>{}}),/PROTECTED_HOST_REQUIRED/);const blocked=root();mountProductScanner({root:blocked,get:()=>{throw Error('not called')},onSessionInvalidated:fn=>{fn();return ()=>{};}});assert.equal(blocked.children.length,0);
});
