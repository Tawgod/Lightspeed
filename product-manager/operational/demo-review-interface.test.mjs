import test from 'node:test';
import assert from 'node:assert/strict';
import {pmReviewValue,pmReviewFilter,pmPlanBulk,pmRevalidateReview} from './demo-review-interface.mjs';
const a={productId:'10000000-0000-4000-8000-000000000001',variantId:null,name:'Pokemon Booster',sku:'0001',description:'Collectible cards',identifiers:[{kind:'CUSTOM',value:'0001'},{kind:'UPC',value:'00000001'}],retail:{amount:'5.00',currency:'USD',basis:'price_excluding_tax'},revision:'r',observedAt:'2026-12-10T20:00:00.000Z'};
const b={...a,productId:'10000000-0000-4000-8000-000000000002',name:'PKU: Pokemon Deck',sku:'0002',identifiers:[{kind:'CUSTOM',value:'0002'}]};
const validateIntent=(d,field,value)=>{if(field==='name'&&d.variantId!==null)throw Error('Unsupported family edit');if(field==='retail'&&!/^\d+(?:\.\d{1,6})?$/.test(value))throw Error('Invalid money');return {operation:'product.'+field,input:{productId:d.productId,variantId:d.variantId,before:pmReviewValue(d,field),value}}};
const plan=(over={})=>pmPlanBulk({rows:[a,b],field:'name',action:'prefix',value:'PKU: ',validateIntent,...over});
test('AND/OR conditions distinguish unknown from a negative match',()=>{const name={field:'name',op:'contains',value:'pokemon'},missing={field:'supplierCost',op:'notEquals',value:'0'};assert.equal(pmReviewFilter(a,[name,missing],'AND'),null);assert.equal(pmReviewFilter(a,[name,missing],'OR'),true);assert.equal(pmReviewFilter(a,[{...name,value:'unrelated'},missing],'AND'),false)});
test('exact identifiers preserve leading zeros and literal case',()=>{assert.equal(pmReviewFilter(a,[{field:'sku',op:'equals',value:'0001'}]),true);assert.equal(pmReviewFilter(a,[{field:'sku',op:'equals',value:'1'}]),false);assert.equal(pmReviewFilter(a,[{field:'upc',op:'equals',value:'00000001'}]),true)});
test('decimal equality, numeric sorting predicate and zero versus unknown',()=>{assert.equal(pmReviewFilter(a,[{field:'retail',op:'equals',value:'5'}]),true);assert.equal(pmReviewFilter(a,[{field:'retail',op:'gt',value:'4.99'}]),true);assert.equal(pmReviewFilter({...a,retail:undefined},[{field:'retail',op:'empty',value:''}]),null);assert.throws(()=>pmReviewFilter({},[{field:'retail',op:'gt',value:'bad'}]),/valid monetary/)});
test('rules support ensure-prefix and skip already-prefixed product',()=>{const p=plan();assert.equal(p.items[0].after,'PKU: Pokemon Booster');assert.equal(p.items[1].state,'UNCHANGED');assert.equal(p.writeAuthority,false);assert.equal(p.executionEnabled,false);assert.equal(a.name,'Pokemon Booster')});
test('suffix and literal find/replace do not evaluate pattern or replacement',()=>{assert.equal(plan({action:'suffix',value:' TCG'}).items[0].after,'Pokemon Booster TCG');assert.equal(plan({action:'replace',find:'Pokemon',value:'$&'}).items[0].after,'$& Booster')});
test('same new SKU cannot be proposed for several products',()=>{const p=plan({field:'sku',action:'set',value:'0003'});assert.ok(p.items.every(x=>x.state==='BLOCKED'&&!x.intent))});
test('reject duplicate identity and unsupported action/field',()=>{assert.throws(()=>plan({rows:[a,a]}),/Duplicate target/);assert.throws(()=>plan({field:'retail',action:'prefix'}),/Text operations/);assert.throws(()=>plan({field:'onHand'}),/supported action/)});
test('unsupported variant edit and missing exact value remain blocked',()=>{assert.equal(plan({rows:[{...a,variantId:a.productId}]}).items[0].state,'BLOCKED');assert.equal(plan({rows:[{...a,name:undefined}]}).items[0].state,'UNAVAILABLE')});
test('revalidate exact originals, reject altered target, value or revision',()=>{const p=plan(),newer=plan({rows:[{...a,observedAt:'2026-12-10T20:05:00.000Z'},b]});assert.equal(pmRevalidateReview(p,newer).revalidated,true);for(const altered of [{...a,name:'Changed'},{...a,revision:'new'},{...a,productId:'different'}])assert.throws(()=>pmRevalidateReview(p,plan({rows:[altered,b]})),/changed/);assert.equal(pmRevalidateReview(p,newer).executionEnabled,false)});
test('human reference predicates can use current admitted name projection',()=>{const projection=(d,k)=>k==='brand'?'Pokemon Company':pmReviewValue(d,k);assert.equal(pmReviewFilter(a,[{field:'brand',op:'contains',value:'pokemon'}],'AND',projection),true)});

import {pmDraftIntent} from './demo-review-interface.mjs';
test('one reviewed field binds the original, exact variant, product and revision',()=>{
 const detail={productId:'product-a',variantId:null,revision:'rev-a',retail:{currency:'USD',amount:'0',basis:'price_excluding_tax'}};
 const draft={...detail,field:'retail',original:detail.retail,proposed:{...detail.retail,amount:'5.10'}};
 const intent=(d,k,v)=>({id:d.productId,k,v});
 assert.deepEqual(pmDraftIntent(draft,detail,intent),{id:'product-a',k:'retail',v:'5.10'});
 for(const changed of [{productId:'other'},{variantId:'variant'},{revision:'rev-b'},{retail:{...detail.retail,amount:'1'}}]){
  assert.throws(()=>pmDraftIntent(draft,{...detail,...changed},intent));
 }
 assert.throws(()=>pmDraftIntent({...draft,field:'wholesale'},detail,intent));
});

import {buildPmGridDraft} from './demo-review-interface.mjs';
import {pmMutationIntent} from '../../shared-web/native-pm-writes.mjs';
test('live partial detail can stage and review an exact retail original without upgrading coverage',()=>{
 const detail={productId:'10000000-0000-4000-8000-000000000001',variantId:null,revision:'r1',complete:false,
  observedAt:'2026-12-11T13:00:00.000Z',retail:{currency:'USD',basis:'price_excluding_tax',amount:'0'}};
 const draft=buildPmGridDraft(detail,'retail',' 4.75 ',pmMutationIntent);
 assert.equal(draft.proposed.amount,'4.75');
 assert.equal(draft.original.amount,'0');
 assert.equal(detail.complete,false);
 assert.deepEqual(pmDraftIntent(draft,detail,pmMutationIntent),{operation:'product.retail',input:{
  productId:detail.productId,variantId:null,before:'0',value:'4.75'}});
 assert.throws(()=>buildPmGridDraft(detail,'sku','0012',pmMutationIntent));
});

import {filterPurchaseOrders} from './demo-review-interface.mjs';
test('PO filters preserve blank dates and show unknown statuses only under All',()=>{
 const orders=[{poId:'a',status:'OPEN',date:'2026-12-01'},{poId:'b',status:'OPEN',date:'2026-12-10'},
  {poId:'c',status:'RECEIVED',date:'2026-12-10T00:00:00Z'},{poId:'d',status:'UNMAPPED'}];
 assert.deepEqual(filterPurchaseOrders(orders,'open','','','recent').map(x=>x.poId),['b','a']);
 assert.deepEqual(filterPurchaseOrders(orders,'all','2026-12-10','2026-12-10','recent').map(x=>x.poId),['b','c']);
 assert.equal(filterPurchaseOrders(orders,'all','','','recent').at(-1).poId,'d');
});

import {productNameProbes,searchPmMatches} from './demo-review-interface.mjs';
test('open PO view includes sent and dispatched supplier orders',()=>{
 const p=(poId,status)=>({poId,status});
 assert.deepEqual(filterPurchaseOrders([p('a','SENT'),p('b','DISPATCHED'),p('c','RECEIVED')],'open','','','recent').map(x=>x.poId),['a','b']);
});
test('name search broadens only an empty phrase result and verifies through the originating lookup',async()=>{
 const target={productId:'p',variantId:null},seen=[];
 const lookup=async(q,namespace)=>{seen.push([q,namespace]);if(q==='Spir')throw Error('Unavailable');
  return {revision:'r1',candidates:q==='Time'?[target]:[],verify:t=>[q,t]};};
 const r=await searchPmMatches('Time spiral','',lookup);
 assert.deepEqual(productNameProbes('Time spiral'),['Time','spir']);
 assert.deepEqual(r.candidates,[target]);assert.deepEqual(r.verify(target),['Time',target]);
 seen.length=0;
 await searchPmMatches('0010','SKU',lookup);
 assert.deepEqual(seen,[['0010','SKU']]);
});
