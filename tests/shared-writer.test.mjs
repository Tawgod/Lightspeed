import test from 'node:test';
import assert from 'node:assert/strict';
import {createSharedWriter} from '../services/lightspeed/sharedWriter.mjs';
import {createCatalogVendorCallbacks,planCatalogVendorWrite} from '../services/lightspeed/sharedCatalogWriter.mjs';
import {prepareRemoteExecutionM7} from '../services/lightspeed/remoteMutationM7.js';
import {fingerprintLightspeedPayload as hash} from '../services/lightspeed/idempotency.js';
const ctx=Object.freeze({}),domain='catalog',key='request-001',key2='request-002',key3='request-003',batchId='batch-001';
const verified={state:'verified',retryAllowed:false,result:{revision:'r2'}},unknown={state:'unknown',retryAllowed:false};
function setup({deny=()=>false,run=()=>verified,proof=true}={}){
 const calls=[],grants=[],batch={batchId,domain,requestIds:[key,key2,key3]};let rest={verified:true,domain,requestId:key2,originalRequestId:key,originalDigest:'a'.repeat(64),restorationDigest:'b'.repeat(64)};
 const writer=createSharedWriter({enabled:true,adapters:{catalog:{run:async q=>{calls.push(['run',q.request.requestId]);return run(q)},reconcile:async q=>{calls.push(['reconcile',q.request.requestId]);return verified}},inventory:{run:async q=>{calls.push(['local',q.request.requestId]);return verified}}},authorize:async q=>{grants.push(q);return q.context===ctx&&!deny(q)},readBatch:()=>batch,readRestoration:()=>proof?rest:null});
 return {writer,calls,grants,batch,rest};
}
test('one shared domain writer, exact references, no caller supplied transport or authority, default off',async()=>{
 const f=setup(),q={context:ctx,domain,requestId:key};assert.equal((await f.writer.execute(q)).state,'verified');assert.equal((await f.writer.reconcile(q)).state,'verified');assert.equal((await f.writer.execute({...q,domain:'inventory'})).state,'verified');assert.equal((await f.writer.execute({...q,domain:'settings'})).state,'undisclosed');assert.equal((await f.writer.execute({...q,payload:{name:'unreviewed'}})).state,'undisclosed');assert.equal((await f.writer.execute({...q,context:{}})).state,'undisclosed');assert.equal((await createSharedWriter().execute(q)).state,'undisclosed');assert.deepEqual(f.calls,[['run',key],['reconcile',key],['local',key]]);assert.throws(()=>createSharedWriter({enabled:true,environment:'production'}));
});
test('batch requires separate whole-set grant and each item, stops on unknown and never retries',async()=>{
 const q={context:ctx,domain,batchId};
 for(const deny of [x=>x.mode==='bulk',x=>x.requestId===key2]){const f=setup({deny});assert.equal((await f.writer.bulk(q)).state,'undisclosed');assert.equal(f.calls.length,0)}
 const f=setup({run:q=>q.request.requestId===key2?unknown:verified}),r=await f.writer.bulk(q);assert.equal(r.state,'partial');assert.deepEqual(r.items.map(x=>x.state),['verified','unknown']);assert.deepEqual(r.notAttempted,[key3]);assert.equal(r.retryAllowed,false);assert.deepEqual(f.calls,[['run',key],['run',key2]]);
 const duplicate=setup();duplicate.batch.requestIds.push(key);assert.equal((await duplicate.writer.bulk(q)).state,'undisclosed');assert.equal(duplicate.calls.length,0);
});
test('restoration is separately authorized new staged intent, no auto compensation, disclosure denial remains uncertain',async()=>{
 const q={context:ctx,domain,requestId:key2,originalRequestId:key};for(const f of [setup({proof:false}),setup({deny:x=>x.mode==='restore'})]){assert.equal((await f.writer.restore(q)).state,'undisclosed');assert.equal(f.calls.length,0)}
 const f=setup();assert.equal((await f.writer.restore(q)).state,'verified');assert.deepEqual(f.calls,[['run',key2]]);assert.equal((await f.writer.restore({...q,requestId:key})).state,'undisclosed');const denied=setup({deny:x=>x.stage==='disclose'});assert.equal((await denied.writer.execute({context:ctx,domain,requestId:key})).state,'undisclosed');assert.equal(denied.calls.length,1);
});
const providerId='a0000000-0000-4000-8000-000000000001',eventId='b0000000-0000-4000-8000-000000000001';
const tenant='fixture',target={productId:'P1',variantId:null},actor={id:'E1',realm:'employee',tenant};
function intent(values={retail:'12.50'},predecessor='r1',t=target){
 const operation='catalog.product.'+(predecessor===null?'create':'update');
 const command=prepareRemoteExecutionM7({tenant,key,actor,target:t,predecessor,values,effects:Object.keys(values).map(field=>({operation,target:t,location:'O',field,supplierId:null})),reservationKeys:[['target',t.productId,t.variantId],...(predecessor===null?[]:[['revision',t.productId,t.variantId,predecessor]])]});
 return {command,digest:hash(command),eventId};
}
const mapping=q=>({verified:true,digest:q.digest,tenant,target:q.command.target,predecessor:q.command.predecessor,providerId:q.command.predecessor===null?null:providerId,standalone:true,priceBasis:'excluding_tax'});
test('vendor request narrow create/update; family-wide variant and unsupported fields rejected',()=>{
 const u=intent({name:'New kit',sku:'0001',retail:'12.50'});assert.deepEqual(planCatalogVendorWrite({...u,target:mapping(u)}),{method:'PUT',path:'/api/2026-07/products/'+providerId,body:{common:{name:'New kit'},details:{sku:'0001',price_excluding_tax:12.5}}});
 const c=intent({name:'New kit',sku:'0001'},null);assert.deepEqual(planCatalogVendorWrite({...c,target:mapping(c)}),{method:'POST',path:'/api/2026-07/products',body:{name:'New kit',sku:'0001'}});
 for(const patch of [{standalone:false},{priceBasis:null},{providerId:'not-id'},{predecessor:'wrong'}])assert.throws(()=>planCatalogVendorWrite({...u,target:{...mapping(u),...patch}}));
 for(const values of [{cost:'12'},{upc:'0001'},{description:'text'},{retail:'NaN'}]){const q=intent(values);assert.throws(()=>planCatalogVendorWrite({...q,target:mapping(q)}))}
 const v=intent({name:'No family change'},'r1',{productId:'P1',variantId:'V1'});assert.throws(()=>planCatalogVendorWrite({...v,target:mapping(v)}));
});
function vendor({deny=false,lost=false,wrong=false,withdraw=false,ack=true}={}){
 const calls=[];let receipt=null,proofCount=0,confirmCount=0;
 const callbacks=createCatalogVendorCallbacks({enabled:true,connection:{domain:'fictional',token:'fixture',fetchImpl:async(url,o)=>{const path=new URL(url).pathname;calls.push([o.method,path,o.body?JSON.parse(o.body):null]);if(o.method!=='GET'){if(lost)throw Error('lost');return new Response(JSON.stringify({data:{id:providerId}}))}return new Response(JSON.stringify({data:{id:wrong?'wrong':providerId,price_excluding_tax:12.5,version:'r2'}}))}},
 readDispatchTarget:mapping,confirmDispatch:()=>!deny,recordAcknowledgement:q=>{if(!ack)return false;receipt={verified:true,digest:q.digest,eventId:q.eventId,tenant,target:q.command.target,providerId:q.providerId};return true},
 readInspectionTarget:()=>receipt,confirmInspection:()=>!withdraw||++confirmCount===1,verifyObservation:({command,digest,eventId,raw})=>{proofCount++;if(raw.data.price_excluding_tax!==12.5)return null;return {complete:true,eventId,digest,target:command.target,predecessor:command.predecessor,revision:raw.data.version,values:{retail:'12.50'}}}});
 return {callbacks,calls,proofCount:()=>proofCount};
}
test('independent GET and causal proof required; no retry on lost ack, missing durable receipt or withdrawal',async()=>{
 const q=intent();const v=vendor();await v.callbacks.dispatch(q);assert.equal((await v.callbacks.observe(q)).revision,'r2');assert.deepEqual(v.calls.map(x=>x[0]),['PUT','GET']);
 const deny=vendor({deny:true});await assert.rejects(deny.callbacks.dispatch(q));assert.equal(deny.calls.length,0);
 for(const opts of [{lost:true},{ack:false}]){const f=vendor(opts);await assert.rejects(f.callbacks.dispatch(q));assert.equal(await f.callbacks.observe(q),null);assert.equal(f.calls.length,1)}
 for(const opts of [{wrong:true},{withdraw:true}]){const f=vendor(opts);await f.callbacks.dispatch(q);assert.equal(await f.callbacks.observe(q),null);assert.equal(f.calls.length,2)}
});
