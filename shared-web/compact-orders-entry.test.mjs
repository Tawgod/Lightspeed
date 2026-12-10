import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {connectNativeWorkflow} from './native-tool-connections.mjs';
const source=readFileSync(new URL('./native-tool-connections.mjs',import.meta.url),'utf8');
const shell=readFileSync(new URL('./public-mount-assets/orders.html',import.meta.url),'utf8');
test('compact source composes actual pinned mount and removes lookup mode',()=>{
 const html=connectNativeWorkflow('orders.html',shell);
 for(const m of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))new Function(m[1]);
 assert.ok(html.includes('data-tab="specialOrderEntry" aria-pressed="true"'));
 assert.ok(html.includes('id="orderList" hidden'));
 assert.ok(!html.includes('id="alphaLookupKind"'));
 for(const id of ['quickAddItem','newProductName','newProductSearch','hc-order-matches','scanner-create-form'])assert.ok(html.includes('id="'+id+'"'));
 assert.ok(html.includes('disabled id="alphaSaveOrder"'));
});
class E{
 constructor(){this.children=[];this._text='';this.value='';this.hidden=false;this.disabled=false;this.open=false;this.listeners={};this.dataset={}}
 set textContent(v){this._text=String(v);this.children=[]}
 get textContent(){return this._text+this.children.map(x=>x.textContent??'').join('')}
 append(...nodes){this.children.push(...nodes)}
 replaceChildren(...nodes){this._text='';this.children=nodes}
 insertRow(){const x=new E();this.append(x);return x}
 insertCell(){return this.insertRow()}
 createTHead(){return this.insertRow()}
 createTBody(){return this.insertRow()}
 setAttribute(){}
 focus(){}
 close(){this.open=false}
 showModal(){this.open=true}
 addEventListener(k,f){(this.listeners[k]??=[]).push(f)}
 querySelectorAll(){return []}
 click(){if(this.disabled)return;for(const f of this.listeners.click??[])f();return this.onclick?.()}
}
const pick=(e,label)=>e.children.flatMap(x=>[x,...(x.children?flatten(x):[])]).find(x=>x.textContent===label&&x.onclick);
const flatten=e=>e.children.flatMap(x=>[x,...(x.children?flatten(x):[])]);
const c1='customer-0001',c2='customer-0002',p1='product-0001',p2='product-0002';
const cust=[{customerId:c1,first_name:'Same',last_name:'Name',phone:'555-0101',email:'a@example.invalid'},{customerId:c2,first_name:'Same',last_name:'Name',phone:'555-0102',email:'a@example.invalid'}];
const product={productId:p1,variantId:null,name:'Fixture product',sku:'0007'},other={productId:p2,variantId:null,name:'Other product',sku:'0007'};
const env=(data,complete=false)=>({status:200,body:{version:'hc.alpha.read/1',readOnly:true,revision:'hc-live-catalog-2026-10-v1',complete,data}});
function fixture(){
 const els=new Map(),el=id=>{if(!els.has(id))els.set(id,new E());return els.get(id)},callbacks={},calls=[];
 const document={getElementById:el,createElement:()=>new E()},window={addEventListener:(k,f)=>{(callbacks[k]??=[]).push(f)}};
 let search=env({status:'INCOMPLETE',candidates:[product]}),lookup=null,invalidated=null,mounted=null;
 const active={tool:'orders',onSessionInvalidated:f=>{invalidated=f},get:async path=>{
  calls.push(path);if(path.startsWith('/api/hc/v1/customers/search?'))return env(cust);
  if(path.startsWith('/api/hc/v1/customers/'))return env(cust.find(x=>path.endsWith(x.customerId)),true);
  if(path.startsWith('/api/hc/v1/catalog/search?'))return typeof search==='function'?search(path):search;
  if(path.startsWith('/api/hc/v1/catalog/lookup?'))return lookup??search;
  if(path.startsWith('/api/hc/v1/catalog/selection?'))return env({status:'VERIFIED_SELECTION',candidates:[path.includes(p2)?other:product]},true);
  if(path.startsWith('/api/hc/v1/products/'))return env(path.includes(p2)?other:product);
  throw Error('unexpected fixture read');
 }};
 const Option=function(t,v){this.textContent=t;this.value=v};
 new Function('document','window','Option','URLSearchParams','mountSave',source.slice(source.indexOf('function connectOrdersSelection(mountSave){'))+'\nconnectOrdersSelection(mountSave);')(document,window,Option,URLSearchParams,p=>{mounted=p;return {dispose(){}}});
 const emit=(k,detail)=>{for(const fn of callbacks[k]??[])fn({detail})};
 emit('hc:tool-session-ready',active);
 async function selectCustomer(){el('customerSearch').value='Same';await el('alphaFindCustomer').click();assert.ok(!el('customerResults').textContent.includes(c1));assert.ok(el('customerResults').textContent.includes('555-0102'));await pick(el('customerResults'),'Use').click();assert.equal(el('selectedCustomer').textContent,'Same Name');assert.ok(!el('customerSummary').textContent.includes(c1))}
 return {el,calls,emit,active,selectCustomer,setSearch:v=>{search=v},setLookup:v=>{lookup=v},invalidate:()=>invalidated(),mounted:()=>mounted};
}
test('Quick Add immediately stages an unresolved item without a catalog request or losing the customer',async()=>{
 const f=fixture();await f.selectCustomer();const before=f.calls.length;f.el('quickAddItem').value='0007';f.el('orderQty').value='3';f.el('newNotes').value='call first';await f.el('alphaQuickAdd').click();
 assert.equal(f.calls.length,before);assert.equal(f.el('stagedOrderRows').children.length,1);assert.match(f.el('stagedOrderRows').textContent,/0007.*Needs product match/);assert.equal(f.el('selectedCustomer').textContent,'Same Name');assert.ok(pick(f.el('stagedOrderRows'),'Find match'));assert.equal(f.el('customerSearch').disabled,true);
});
test('matching a quick entry retains quantity and notes and sends the exact verified ID',async()=>{
 const f=fixture();await f.selectCustomer();f.el('quickAddItem').value='Kit';f.el('orderQty').value='3';f.el('newNotes').value='call first';await f.el('alphaQuickAdd').click();pick(f.el('stagedOrderRows'),'Find match').click();await f.el('alphaFindProduct').click();assert.ok(f.el('hc-order-matches').open);await pick(f.el('newProductResults'),'Use').click();assert.equal(f.el('stagedOrderRows').children.length,1);
 const port={dispatch:async()=>{},newRequestId:()=> 'request-001',assertNoUnresolved:async()=>true};f.emit('hc:tool-session-ready',{...f.active,orderEntry:port});assert.deepEqual(f.mounted().getDraft(),{customerId:c1,notes:'',items:[{productId:p1,variantId:null,quantity:3,notes:'call first',orderKind:'SPECIAL_ORDER'}]});assert.equal(f.calls.some(x=>x.includes('/catalog/lookup?')),false);
});
test('unmatched drafts cannot be submitted to the order service',async()=>{const f=fixture();await f.selectCustomer();f.el('quickAddItem').value='unknown';await f.el('alphaQuickAdd').click();f.emit('hc:tool-session-ready',{...f.active,orderEntry:{dispatch:async()=>{},newRequestId:()=> 'request-001',assertNoUnresolved:async()=>true}});assert.throws(()=>f.mounted().getDraft(),/Match every/)});
test('customer popup presents the returned customer and clears on session withdrawal',async()=>{const f=fixture();await f.selectCustomer();f.el('hc-update-customer').click();assert.equal(f.el('hc-customer-update').open,true);assert.equal(f.el('hc-customer-first').value,'Same');assert.equal(f.el('hc-customer-phone').value,'555-0101');f.invalidate();assert.equal(f.el('hc-customer-update').open,false);assert.equal(f.el('hc-customer-phone').value,'')});
test('search denies inconsistent response and never selects a product automatically',async()=>{const f=fixture();await f.selectCustomer();f.setSearch({status:403,body:{}});f.el('newProductName').value='Kit';await f.el('alphaFindProduct').click();assert.equal(f.el('hc-order-matches').open,false);assert.equal(f.el('stagedOrderRows').children.length,0);assert.match(f.el('selectedProduct').textContent,/unavailable/)});

test('shorter search probes surface partial and misspelled product suggestions without choosing one',async()=>{const f=fixture();await f.selectCustomer();f.setSearch(path=>path.includes('q=time')||path.includes('q=spir')?env({status:'CANDIDATES',candidates:[product]}):env({status:'INCOMPLETE',candidates:[]}));f.el('newProductName').value='timespirall';await f.el('alphaFindProduct').click();assert.ok(f.el('hc-order-matches').open);assert.ok(pick(f.el('newProductResults'),'Use'));assert.equal(f.el('stagedOrderRows').children.length,0);assert.ok(f.calls.some(x=>x.includes('q=time')));});
