import test from 'node:test';
import assert from 'node:assert/strict';
import {mountCompactOrderSave} from '../orders-entry-compact-save.mjs';

class Element {
 constructor(){this.disabled=false;this.textContent='';this.style={};this.nodes=[]}
 setAttribute(){} before(...x){this.nodes.unshift(...x)} after(...x){this.nodes.push(...x)} remove(){}
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const draft=()=>({customerId:'C1',notes:'',items:[{productId:'P1',variantId:null,quantity:2,notes:'',orderKind:'SPECIAL_ORDER'}]});
test('review, uncertain save and receipt inspection use the original request without retry',async()=>{
 const save=new Element(),root={ownerDocument:{createElement:()=>new Element()},querySelector:()=>save};let listener,calls=[],cleared=0;
 const mount=mountCompactOrderSave({root,getDraft:draft,clearDraft:()=>cleared++,newRequestId:()=> 'request-0001',subscribeInvalidation:fn=>{listener=fn;return ()=>{}},assertNoUnresolved:async()=>true,
  dispatch:async x=>{calls.push(x);if(x.mode==='stage')return {state:'staged',requestId:x.input.requestId,operation:'orderCreate',digest:'a'.repeat(64),summary:'2 items'};if(x.mode==='execute')return {state:'unknown'};return {state:'verified',retryAllowed:false,result:{id:'42',revision:1}}}});
 const [review,check,status]=save.nodes;assert.equal(save.disabled,true);review.onclick();await tick();assert.equal(save.disabled,false);
 save.onclick();await tick();assert.equal(save.disabled,true);assert.equal(check.disabled,false);assert.match(status.textContent,/not confirmed/i);
 check.onclick();await tick();assert.equal(cleared,1);assert.deepEqual(calls.map(x=>x.mode),['stage','execute','reconcile']);assert.equal(calls[1].input.requestId,calls[2].input.requestId);
 listener();assert.equal(save.disabled,true);mount.dispose();
});
test('existing unresolved request blocks a new stage',async()=>{
 const save=new Element(),root={ownerDocument:{createElement:()=>new Element()},querySelector:()=>save};let calls=0;
 mountCompactOrderSave({root,getDraft:draft,clearDraft:()=>{},newRequestId:()=> 'request-0001',subscribeInvalidation:()=>()=>{},assertNoUnresolved:async()=>false,dispatch:async()=>{calls++}});
 const [review,,status]=save.nodes;review.onclick();await tick();assert.equal(calls,0);assert.match(status.textContent,/previous order/);
});
test('a saved order whose draft cannot be cleared blocks a duplicate',async()=>{
 const save=new Element(),root={ownerDocument:{createElement:()=>new Element()},querySelector:()=>save};let calls=0;
 mountCompactOrderSave({root,getDraft:draft,clearDraft:()=>{throw Error('clear failed')},newRequestId:()=> 'request-0001',subscribeInvalidation:()=>()=>{},assertNoUnresolved:async()=>true,dispatch:async x=>{calls++;return x.mode==='stage'?{state:'staged',requestId:x.input.requestId,operation:'orderCreate',digest:'a'.repeat(64),summary:'2 items'}:{state:'verified',retryAllowed:false,result:{id:'42'}}}});
 const [review,,status]=save.nodes;review.onclick();await tick();save.onclick();await tick();
 assert.equal(review.disabled,true);assert.match(status.textContent,/saved.*draft could not be cleared/i);
 review.onclick();await tick();assert.equal(calls,2);
});
