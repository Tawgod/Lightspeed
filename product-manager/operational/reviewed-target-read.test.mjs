import test from 'node:test';
import assert from 'node:assert/strict';
import {mountProductManager} from './mount.mjs';
import {createReviewedProductReadConsumer} from '../rehearsal/core-alpha-consumer.mjs';

const pair={productId:'000P',variantId:null};
const stamp='2026-12-03T00:00:00.000Z';
const ok=(data,complete=false)=>({status:200,body:{version:'hc.alpha.read/1',readOnly:true,revision:'r1',observedAt:stamp,complete,data}});
const data={...pair,sku:'00007',retail:{amount:'0.00',currency:'USD',basis:'reviewed'},description:'<literal>'};
function fixture(get,target=pair){
 let withdraw,unsub=0,renders=0,labels=0;const calls=[];
 function node(){return {children:[],_text:'',disabled:false,append(x){this.children.push(x)},replaceChildren(){this.children=[];this._text=''},set textContent(v){this._text=String(v);this.children=[]},get textContent(){return this._text+this.children.map(c=>c.textContent).join(' ')},setAttribute(){}}}
 const root=node();root.ownerDocument={createElement:node};root.querySelector=()=>null;
 const mount=mountProductManager({root,reviewedReadTarget:target,get:async path=>{calls.push(path);return get(path)},onSessionInvalidated(fn){withdraw=fn;return()=>{unsub++}},buildLabelPrintRequest(){labels++;throw Error('Unexpected label')},renderLabelPdf(){renders++;throw Error('Unexpected renderer')}});
 const find=(id,el=root)=>el.id===id?el:el.children.map(c=>find(id,c)).find(Boolean);
 return {root,mount,calls,find,withdraw:()=>withdraw(),counts:()=>[unsub,labels,renders]};
}
test('exact reviewed nullable target uses one explicit protected GET and honest partial values',async()=>{
 const f=fixture(()=>ok(data));const button=f.find('pmReviewedRead');assert.equal(f.calls.length,0);assert.match(f.root.textContent,/Catalog search, editing and printing are unavailable/);
 await button.onclick();assert.deepEqual(f.calls,['/api/hc/v1/products/000P?variantId=']);const detail=f.find('pmReviewedDetails');
 assert.match(detail.textContent,/Partial returned projection.*Name\s*Not supplied.*Primary SKU\s*00007.*USD 0\.00.*<literal>/s);
 assert.match(f.find('pmReviewedStatus').textContent,/Read-only/);assert.equal(button.disabled,true);await button.onclick();assert.equal(f.calls.length,1);assert.deepEqual(f.counts(),[0,0,0]);f.mount.dispose();assert.equal(f.root.children.length,0);assert.deepEqual(f.counts(),[1,0,0]);
});
test('bound variant and target copy, no lookup or editing methods in narrow consumer',async()=>{
 const input={productId:'000P',variantId:'V001'},calls=[];
 const c=createReviewedProductReadConsumer({target:input,get:async path=>{calls.push(path);return ok({productId:'000P',variantId:'V001',name:'Item'},true)}});
 input.productId='OTHER';input.variantId='OTHER';const d=await c.read();assert.equal(d.variantId,'V001');assert.equal(d.complete,true);assert.deepEqual(calls,['/api/hc/v1/products/000P?variantId=V001']);assert.equal(c.stage,undefined);assert.equal(c.lookup,undefined);await assert.rejects(()=>c.read(),/REVIEWED_READ_NOT_AVAILABLE/);c.dispose();
});
test('malformed, missing variant, extra fields and unsafe path denied before any GET',()=>{
 let calls=0;for(const target of [null,{}, {productId:'P'}, {productId:'P',variantId:''},{productId:'../P',variantId:null},{productId:'P',variantId:null,credential:'fake'},{productId:'P',get variantId(){throw Error('getter invoked')}}]){
  assert.throws(()=>createReviewedProductReadConsumer({target,get:async()=>{calls++}}),/REVIEWED_TARGET_REQUIRED/);
 }
 assert.equal(calls,0);
});
test('denied, unavailable, wrong identity and malformed projection clear output without fallback or retry',async()=>{
 for(const response of [{status:401},{status:403},{status:503},ok({...data,variantId:'OTHER'}),ok({...data,retail:{amount:'bad',currency:'USD',basis:'reviewed'}}),{status:200,body:{...ok(data).body,readOnly:false}}]){
  const f=fixture(()=>response);const b=f.find('pmReviewedRead');await b.onclick();assert.equal(f.find('pmReviewedDetails').children.length,0);assert.match(f.find('pmReviewedStatus').textContent,/Re-admit and reopen/);await b.onclick();assert.equal(f.calls.length,1);f.mount.dispose();
 }
});
test('session invalidation removes data and suppresses pending or detached click',async()=>{
 let resolve;const f=fixture(()=>new Promise(r=>resolve=r));const old=f.find('pmReviewedRead').onclick;const pending=old();f.withdraw();resolve(ok(data));await pending;assert.equal(f.root.children.length,0);await old();assert.equal(f.calls.length,1);assert.deepEqual(f.counts(),[1,0,0]);
 const g=fixture(()=>ok(data));await g.find('pmReviewedRead').onclick();g.withdraw();assert.equal(g.root.children.length,0);g.mount.dispose();assert.deepEqual(g.counts(),[1,0,0]);
});
test('duplicate mount, invalid lifecycle and synchronous withdrawal preserve existing mount safety',()=>{
 const f=fixture(()=>ok(data));assert.throws(()=>mountProductManager({root:f.root,get:async()=>ok(data),onSessionInvalidated:()=>()=>{},reviewedReadTarget:pair}),/ALREADY_MOUNTED/);assert.equal(f.root.children.length,1);f.mount.dispose();
 const root=f.root;assert.throws(()=>mountProductManager({root,get:async()=>ok(data),onSessionInvalidated:()=>null,reviewedReadTarget:pair}),/SESSION_INVALIDATION_REQUIRED/);assert.equal(root.children.length,0);
 let unsub=0;const m=mountProductManager({root,get:async()=>ok(data),onSessionInvalidated(cb){cb();return()=>{unsub++}},reviewedReadTarget:pair});assert.equal(root.children.length,0);assert.equal(unsub,1);m.dispose();
});
