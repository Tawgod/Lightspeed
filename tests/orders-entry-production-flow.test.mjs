import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareOrderEntry,validateOrderEntryDraft,validateOrderProductDraft} from '../orders-entry-plan.mjs';
import {createOrderEntryPgEffects} from '../orders-entry-pg-effects.mjs';
import {createOrdersEntryFlow} from '../orders-entry-flow.mjs';
import {createOrdersEntryDomainRoutes} from '../orders-entry-domain-routes.mjs';
import {createOrdersEntryReadDispatch,ordersEntryCorePath} from '../orders-entry-core-reads.mjs';
const draft={customerId:'cust-7',notes:'Pickup note',items:[{productId:'p-1',variantId:null,quantity:2,notes:'one',orderKind:'SPECIAL_ORDER'},{productId:'p-2',variantId:'v-9',quantity:1,notes:'two',orderKind:'INDIVIDUAL_PREORDER'}]};
const evidence={verified:true,revision:'policy1',customer:{customerId:'cust-7',localId:'7',providerId:'customer-remote'},items:[{productId:'p-1',variantId:null,localId:'11',providerId:'member-1',active:true,name:'Item One',sku:'0007',upc:'001234'},{productId:'p-2',variantId:'v-9',localId:'12',providerId:'member-2',active:true,name:'Item Two',sku:'0008',upc:null}]};
const prep=(e=evidence,d=draft)=>prepareOrderEntry({draft:d,requestId:'request-0001',actor:'17',revision:'policy1',resolveEvidence:async()=>structuredClone(e)});
test('verified multi-line order retains exact identities, source labels and leading zeros',async()=>{
 const p=await prep();assert.equal(p.items[0].sku,'0007');assert.equal(p.items[0].upc,'001234');assert.equal(p.items[1].variantId,'v-9');assert.equal(p.items[1].providerId,'member-2');assert.deepEqual(p.items.map(x=>x.status),['OOS','PREORDER']);assert.equal(p.items[1].lineKey,'hc-order-entry:request-0001:2');assert.equal(p.actor,'17');
});
test('invalid, stale, ambiguous and remapped drafts or evidence refused',async()=>{
 for(const d of [{...draft,createdBy:'other'},{...draft,items:[]},{...draft,items:[{...draft.items[0],quantity:0}]},{...draft,items:[{...draft.items[0],deposit:2}]}])assert.throws(()=>validateOrderEntryDraft(d));
 for(const e of [{...evidence,revision:'old'},{...evidence,customer:{...evidence.customer,customerId:'wrong'}},{...evidence,items:[{...evidence.items[0],active:false},evidence.items[1]]},{...evidence,items:[evidence.items[0],{...evidence.items[1],variantId:null}]},{...evidence,items:[evidence.items[0],{...evidence.items[1],localId:'11'}]}])await assert.rejects(prep(e));
});
test('modern product draft allows supported effects, preserves SKU and decimal, rejects combined or unsupported effects',()=>{
 assert.equal(validateOrderProductDraft({kind:'create',name:'New item',sku:'0007',retail:'12.30'}).sku,'0007');
 assert.equal(validateOrderProductDraft({kind:'edit',productId:'p-1',variantId:null,expectedVersion:'rev-1',field:'retail',value:'12.30'}).value,'12.30');
 for(const d of [{kind:'create',name:'New item',sku:'0007',retail:12.3},{kind:'create',name:'New item',sku:'0007',retail:'12.30',cost:'5.00'},{kind:'edit',productId:'p-1',variantId:'v-1',expectedVersion:'rev-1',field:'name',value:'New name'},{kind:'edit',productId:'p-1',variantId:null,expectedVersion:'rev-1',field:'cost',value:'5.00'}])assert.throws(()=>validateOrderProductDraft(d));
});
function pg({wrongProduct=false,collision=false,historyFailure=false,corruptReadback=false}={}){
 let header=null,items=[],history=[],queries=[];
 const query=async(sql,p)=>{
  queries.push(sql);
  if(sql.startsWith('SELECT id::text AS id,lightspeed_customer_id'))return {rows:[{id:'7',lightspeed_customer_id:'customer-remote'}]};
  if(sql.startsWith('SELECT id::text AS id,lightspeed_product_id'))return {rows:[{id:p[0],lightspeed_product_id:wrongProduct?'wrong':p[0]==='11'?'member-1':'member-2',is_active:true}]};
  if(sql.startsWith('SELECT id FROM special_order_items WHERE import_key=ANY'))return {rows:collision?[{id:'90'}]:items.filter(x=>p[0].includes(x.import_key)).slice(0,1)};
  if(sql.startsWith('INSERT INTO special_orders(')){header={order_id:'51',customer_id:p[0],source:'dashboard',order_notes:p[1],created_by:p[2]};return {rows:[{id:'51'}]}}
  if(sql.startsWith('INSERT INTO special_order_items(')){const x={item_id:String(items.length+61),product_id:p[1],requested_name:p[2],requested_sku:p[3],requested_upc:p[4],quantity:p[5],status:p[6],item_notes:p[7],import_key:p[8]};items.push(x);return {rows:[{id:x.item_id}]}};
  if(sql.startsWith('INSERT INTO order_status_history(')){if(historyFailure)throw Error('simulated history failure');history.push(p);return {rowCount:1}};
  if(sql.startsWith('SELECT o.id::text AS order_id'))return {rows:items.filter(x=>p[0].includes(x.import_key)).map(x=>({...header,...x,quantity:corruptReadback?99:x.quantity,initial_history:history.filter(h=>h[0]===x.item_id&&h[1]===x.status&&h[2]===header.created_by).length,item_count:items.length}))};
  throw Error('Unexpected SQL');
 };
 return {query,queries,items,history,get header(){return header}};
}
test('existing-table effect writes one header, two items and two history rows and verifies readback',async()=>{
 const p=await prep(),f=pg(),effect=createOrderEntryPgEffects({query:f.query});
 const r=await effect.insert(p);assert.deepEqual(r,{requestId:p.requestId,orderId:'51',revision:1});assert.equal(f.items.length,2);assert.equal(f.history.length,2);assert.equal(f.items[0].requested_sku,'0007');assert.equal(f.header.created_by,'17');assert.ok(f.queries.every(q=>!/^(BEGIN|COMMIT|ROLLBACK|CREATE |ALTER |UPDATE customers|UPDATE products)/.test(q)));assert.deepEqual(await effect.inspect(p),r);await assert.rejects(effect.insert(p));
});
test('wrong locked product or colliding key causes zero inserts; readback and history failure rejected',async()=>{
 const p=await prep();
 for(const opts of [{wrongProduct:true},{collision:true}]){const f=pg(opts);await assert.rejects(createOrderEntryPgEffects({query:f.query}).insert(p));assert.equal(f.header,null)}
 for(const opts of [{historyFailure:true},{corruptReadback:true}]){const f=pg(opts);await assert.rejects(createOrderEntryPgEffects({query:f.query}).insert(p));assert.ok(f.header)} // owner transaction must roll back
});
const product={kind:'create',name:'New item',sku:'0007',retail:'12.30'},hash='a'.repeat(64);
function flowFixture({result={state:'verified',retryAllowed:false,result:{orderId:'51',revision:1}},wait=false}={}){
 const calls=[];let n=0,withdraw,release;
 const flow=createOrdersEntryFlow({newRequestId:()=>('request-'+String(++n).padStart(4,'0')),subscribeInvalidation:fn=>{withdraw=fn;return ()=>{}},dispatch:async q=>{calls.push(q);if(q.mode==='stage')return {state:'staged',requestId:q.input.requestId,operation:q.operation,digest:hash,summary:'Server reviewed exact selection'};if(q.mode==='reconcile')return {state:'verified',retryAllowed:false,result:{orderId:'51',revision:1}};if(wait)return new Promise(r=>{release=r});return result}});
 return {flow,calls,withdraw:()=>withdraw(),release:r=>release(r)};
}
test('review then save once, changed draft requires fresh review',async()=>{
 const f=flowFixture();assert.equal((await f.flow.review('orderCreate',draft)).phase,'REVIEWED');await assert.rejects(f.flow.save({...draft,notes:'changed'}));assert.equal(f.calls.length,1);await f.flow.review('orderCreate',draft);assert.equal((await f.flow.save(draft)).phase,'VERIFIED');assert.equal(f.calls.filter(x=>x.mode==='execute').length,1);await assert.rejects(f.flow.save(draft));f.flow.dispose();
});
test('uncertain write holds original request; reconcile only, never retry execute',async()=>{
 const f=flowFixture({result:{state:'undisclosed',retryAllowed:false}});await f.flow.review('productCreate',product);const s=await f.flow.save(product);assert.equal(s.phase,'UNCONFIRMED');assert.equal(f.flow.clear(),false);await assert.rejects(f.flow.review('orderCreate',draft));await assert.rejects(f.flow.save(product));assert.equal((await f.flow.inspect()).phase,'VERIFIED');assert.deepEqual(f.calls.map(x=>x.mode),['stage','execute','reconcile']);assert.equal(f.calls[1].input.requestId,f.calls[2].input.requestId);f.flow.dispose();
});
test('double save and withdrawal during pending response cannot resubmit or disclose receipt',async()=>{
 const f=flowFixture({wait:true});await f.flow.review('orderCreate',draft);const pending=f.flow.save(draft);await assert.rejects(f.flow.save(draft));f.withdraw();f.release({state:'verified',retryAllowed:false,result:{orderId:'51'}});assert.equal((await pending).phase,'CLOSED');assert.equal(f.calls.filter(x=>x.mode==='execute').length,1);assert.equal(Object.hasOwn(f.flow.state(),'receipt'),false);
});
test('entry domain routes bind orders tool, immutable stage digest and shared writer mode',async()=>{
 const calls=[],p={context:{bound:true},stage:async q=>({state:'staged',operation:q.operation,requestId:q.requestId,digest:hash,summary:'Verified preview'}),readAdmittedStage:async q=>({verified:true,domain:q.domain,operation:q.operation,requestId:q.requestId,digest:hash}),confirmCurrent:async()=>true,writer:{execute:async q=>{calls.push(['execute',q]);return {state:'verified',retryAllowed:false,result:{id:'p-1'}}},reconcile:async q=>{calls.push(['reconcile',q]);return {state:'verified',retryAllowed:false,result:{id:'p-1'}}}}};
 const routes=createOrdersEntryDomainRoutes({createPorts:async()=>p}),r=Object.fromEntries(routes.map(x=>[x.id,x]));assert.equal(routes.length,9);const ctx={session:{beginRequest:()=>{}},request:{},token:{},resolveTool:()=> 'orders'};
 const q={requestId:'request-0001',digest:hash};
 assert.equal((await r['orders-productCreate-stage'].run({...ctx,input:{requestId:q.requestId,draft:product}})).state,'staged');
 assert.equal((await r['orders-productEdit-execute'].run({...ctx,input:{...q,digest:'b'.repeat(64)}})).state,'undisclosed');
 assert.equal((await r['orders-productEdit-execute'].run({...ctx,resolveTool:()=> 'products',input:q})).state,'undisclosed');assert.equal(calls.length,0);
 assert.equal((await r['orders-productEdit-execute'].run({...ctx,input:q})).state,'verified');
 assert.equal((await r['orders-productEdit-reconcile'].run({...ctx,input:q})).state,'verified');assert.deepEqual(calls.map(x=>[x[0],x[1].domain]),[['execute','catalog'],['reconcile','catalog']]);
 assert.equal((await r['orders-orderCreate-execute'].run({...ctx,input:{...q,actor:'17'}})).state,'undisclosed');
});
test('exact Core lookup, selection, detail and customer paths with no fallback or status precheck',async()=>{
 const now=Date.parse('2026-12-08T16:00:00.000Z'),paths=[];
 const client={getStatus:()=> 'READY',get:async path=>{paths.push(path);return {status:200,body:{version:'hc.alpha.read/1',readOnly:true,revision:'r1',complete:true,observedAt:new Date(now).toISOString(),data:{status:'NO_MATCH',complete:true,candidates:[]}}}}};
 const d=createOrdersEntryReadDispatch({client,releasedOperations:['catalog.lookup','catalog.name','catalog.selection','product.read'],clock:()=>now});
 const run=(operation,input)=>d({operation,method:'GET',input});
 assert.equal((await run('productLookup',{value:'0007',kind:'SKU'})).body.coverage,'COMPLETE');await run('productSearch',{q:'A&B',matchFields:['name','identifier']});await run('productSelection',{productId:'p-1',variantId:null});await run('productDetail',{productId:'p-2',variantId:'v-9'});
 assert.equal((await run('customerSearch',{q:'Name'})).status,403);assert.equal((await run('productLookup',{value:'0007',kind:'UPC',supplierId:'x'})).status,400);assert.equal((await d({operation:'productDetail',method:'POST',input:{productId:'p-1',variantId:null}})).status,403);
 assert.deepEqual(paths,['/api/hc/v1/catalog/lookup?value=0007&kind=SKU','/api/hc/v1/catalog/search?q=A%26B&matchFields=name%2Cidentifier','/api/hc/v1/catalog/selection?productId=p-1&variantId=','/api/hc/v1/products/p-2?variantId=v-9']);assert.equal(ordersEntryCorePath('customerSearch',{q:'Name'}),'/api/hc/v1/customers/search?q=Name');
});
