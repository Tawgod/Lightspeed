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
  if(path.startsWith('/api/hc/v1/catalog/search?'))return search;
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
test('incomplete match must be selected, then verified and added; leading zeros retained',async()=>{
 const f=fixture();await f.selectCustomer();f.el('quickAddItem').value='0007';await f.el('alphaQuickAdd').click();
 assert.ok(f.el('hc-order-matches').open);assert.equal(f.el('stagedOrderRows').children.length,0);assert.ok(f.calls.includes('/api/hc/v1/catalog/search?q=0007&limit=100'));assert.ok(f.calls.includes('/api/hc/v1/catalog/lookup?kind=SKU&value=0007'));
 await pick(f.el('newProductResults'),'Use').click();assert.equal(f.el('stagedOrderRows').children.length,1);assert.ok(f.el('stagedOrderRows').textContent.includes('0007'));assert.ok(!f.el('stagedOrderRows').textContent.includes(p1));assert.ok(f.el('customerSearch').disabled);
 f.invalidate();assert.equal(f.el('stagedOrderRows').children.length,0);assert.equal(f.el('selectedCustomer').textContent,'No customer selected');
});
test('partial sources always require explicit selection, even when one source claims a unique result',async()=>{
 const f=fixture();await f.selectCustomer();f.setSearch(env({status:'EXACT_UNIQUE',candidates:[product]},true));f.el('quickAddItem').value='0007';await f.el('alphaQuickAdd').click();assert.equal(f.el('stagedOrderRows').children.length,0);assert.ok(f.el('hc-order-matches').open);
 f.setSearch(env({status:'AMBIGUOUS',candidates:[product,other]},true));f.el('quickAddItem').value='0007';await f.el('alphaQuickAdd').click();assert.equal(f.el('stagedOrderRows').children.length,0);assert.ok(f.el('hc-order-matches').open);
});
test('two-field search uses admitted bounded name and SKU routes; recovered receipt requires explicit selection',async()=>{
 const f=fixture();await f.selectCustomer();f.el('newProductName').value='Fixture';f.el('newProductSearch').value='0007';await f.el('alphaFindProduct').click();assert.ok(f.calls.includes('/api/hc/v1/catalog/search?q=Fixture&limit=100'));assert.ok(f.calls.includes('/api/hc/v1/catalog/lookup?kind=SKU&value=0007'));assert.equal(f.el('stagedOrderRows').children.length,0);
 f.emit('hc:product-created',{tool:'orders',productId:p1});assert.equal(f.el('stagedOrderRows').children.length,0);assert.ok(pick(f.el('newProductResults'),'Use created item'));
});

test('different name and SKU candidates do not become a fabricated match',async()=>{
 const f=fixture();await f.selectCustomer();f.setSearch(env({status:'CANDIDATES',candidates:[product]}));f.setLookup(env({status:'CANDIDATES',candidates:[other]}));
 f.el('newProductName').value='Fixture';f.el('newProductSearch').value='0007';await f.el('alphaFindProduct').click();
 assert.equal(f.el('stagedOrderRows').children.length,0);assert.equal(pick(f.el('newProductResults'),'Use'),undefined);assert.match(f.el('newProductResults').textContent,/incomplete/);
});
test('a denied source cannot silently fall back to the other search',async()=>{
 const f=fixture();await f.selectCustomer();f.setLookup({status:403,body:{}});f.el('quickAddItem').value='0007';await f.el('alphaQuickAdd').click();
 assert.equal(f.el('stagedOrderRows').children.length,0);assert.equal(f.el('hc-order-matches').open,false);assert.match(f.el('selectedProduct').textContent,/unavailable/);
});

test('authorized host ports receive the exact compact draft',async()=>{
 const f=fixture();assert.equal(f.mounted(),null);await f.selectCustomer();f.el('quickAddItem').value='0007';await f.el('alphaQuickAdd').click();await pick(f.el('newProductResults'),'Use').click();
 const port={dispatch:async()=>{},newRequestId:()=> 'request-001',assertNoUnresolved:async()=>true};
 f.emit('hc:tool-session-ready',{...f.active,orderEntry:port});
 const p=f.mounted();assert.ok(p);assert.deepEqual(p.getDraft(),{customerId:c1,notes:'',items:[{productId:p1,variantId:null,quantity:1,notes:'',orderKind:'SPECIAL_ORDER'}]});
 p.clearDraft();assert.equal(f.el('stagedOrderRows').children.length,0);
});
