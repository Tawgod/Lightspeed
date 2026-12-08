import test from 'node:test';
import assert from 'node:assert/strict';
import {mountSplitSharedReview} from './shared-review.generated.mjs';
class Element{constructor(tag,doc){this.tag=tag;this.ownerDocument=doc;this.children=[];this.value='';this.textContent='';this.listeners={};this.disabled=false;}append(...n){this.children.push(...n)}replaceChildren(...n){this.children=n}setAttribute(k,v){this[k]=v}addEventListener(k,v){this.listeners[k]=v}}
const doc={createElement(t){return new Element(t,doc)}};
const all=(n,t)=>[...(n.tag===t?[n]:[]),...n.children.flatMap(x=>all(x,t))];
const observedAt='2026-12-08T12:00:00.000Z',source={sourceRevision:'source',observedAt};
const env=data=>({status:200,body:{version:'hc.alpha.read/1',readOnly:true,revision:'r',observedAt,complete:true,data}});
function setup(releasedReads){
 const root=doc.createElement('main'),calls=[];
 const get=async p=>{calls.push(p);if(p.includes('customers/search'))return env([{customerId:'001',name:'Alex'},{customerId:'002',name:'Alex'}]);if(p.endsWith('/customers/001'))return env({customerId:'001',name:'Alex'});if(p.includes('sales/search'))return env([{saleId:'0004',customerId:'001',invoiceNumber:'00004',status:'pending'}]);if(p.endsWith('/sales/0004'))return env({saleId:'0004',customerId:'001',...source,lines:[{lineId:'0001',productId:'P',variantId:null,quantity:'2',unit:'each'}]});throw Error('Unexpected GET '+p)};
 const ui=mountSplitSharedReview({root,get,releasedReads});return {root,calls,ui};
}
test('search-only release enables exact customer selection without detail or sale calls',async()=>{const s=setup(['customer.search']);await s.ui.search('Alex');await s.ui.selectCustomer('001');await s.ui.discoverSuggestions();assert.equal(s.calls.length,1);assert.ok(all(s.root,'p').some(p=>p.textContent.includes('details and orders are not released')));assert.equal(all(s.root,'button').find(b=>b.textContent==='Find suggested combinations').disabled,true)});
test('customer detail independently released, no order or credit request',async()=>{const s=setup(['customer.search','customer.read']);await s.ui.search('Alex');await s.ui.selectCustomer('001');assert.equal(s.calls.length,2);assert.ok(all(s.root,'p').some(p=>p.textContent.includes('Order search is not released')));assert.ok(all(s.root,'p').some(p=>p.textContent.includes('credit: not released')))});
test('order list available without credit, detail and fulfillment',async()=>{const s=setup(['customer.search','customer.read','sale.search']);await s.ui.search('Alex');await s.ui.selectCustomer('001');await s.ui.selectOrder('0004');assert.equal(s.calls.length,3);assert.ok(all(s.root,'option').some(o=>o.value==='0004'));assert.ok(all(s.root,'button').filter(b=>b.textContent!=='Search customers'&&b.textContent!=='Find suggested combinations').every(b=>b.disabled))});
test('order lines available without fulfillment, quantities remain unknown and actions disabled',async()=>{const s=setup(['customer.search','customer.read','sale.search','sale.read']);await s.ui.search('Alex');await s.ui.selectCustomer('001');await s.ui.selectOrder('0004');assert.equal(s.calls.length,4);assert.deepEqual(all(s.root,'td').map(n=>n.textContent),['P','0001','2 each','Unknown','Unknown']);assert.ok(all(s.root,'p').some(p=>p.textContent.includes('Order evidence incomplete')))});
test('invalid release dependencies and aliases denied before data access',()=>{for(const ops of [[],['customer.search','sale.read'],['customer.search','customer.credit'],['customer.search','products'],['customer.search','customer.search']])assert.throws(()=>setup(ops))});
