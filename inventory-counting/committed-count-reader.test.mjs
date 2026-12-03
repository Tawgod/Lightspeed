import test from 'node:test';
import assert from 'node:assert/strict';
import {createCommittedCountReader} from './committed-count-reader.mjs';
const context={},sessionId='count-01',outletId='001',tenant='tenant-01';
const request={context,sessionId,outletId};
const state={tenant,sessionId,outletId,revision:3,state:'finalized',finalization:{revision:3},entries:[],imports:[],receipts:[],audit:[]};
const envelope={state:'verified',retryAllowed:false,revision:4,result:state};
const reader=(readback)=>createCommittedCountReader({tenant,readback});
test('unwrap exact server state at storage revision = reducer revision + 1',async()=>{
 const calls=[];const read=reader(async q=>{calls.push(q);return envelope});
 assert.equal(await read(request),state);assert.deepEqual(calls,[request]);
});
test('reject unverified, unknown, missing or retryable envelope without retry',async()=>{
 for(const value of [null,{}, {state:'undisclosed',retryAllowed:false},{state:'unknown',retryAllowed:false},{...envelope,retryAllowed:true},{...envelope,revision:3},{...envelope,revision:5},{...envelope,revision:NaN}]){
  let calls=0;await assert.rejects(reader(async()=>{calls++;return value})(request),/COUNT_COMMITTED_UNAVAILABLE/);assert.equal(calls,1);
 }
 let calls=0;await assert.rejects(reader(async()=>{calls++;throw Error('private detail')})(request),{message:'COUNT_COMMITTED_UNAVAILABLE'});assert.equal(calls,1);
});
test('reject foreign scope, open count, missing full projection or mismatched finalization',async()=>{
 for(const result of [{...state,tenant:'other'},{...state,outletId:'1'},{...state,sessionId:'other'},{...state,revision:2},{...state,state:'open'},{...state,finalization:null},{...state,finalization:{revision:2}},{...state,entries:undefined},{...state,imports:undefined},{...state,receipts:undefined},{...state,audit:undefined}])await assert.rejects(reader(async()=>({...envelope,result}))(request),/COUNT_COMMITTED_UNAVAILABLE/);
});
test('reject caller-provided evidence or malformed scope before read',async()=>{
 let calls=0;const read=reader(async()=>{calls++;return envelope});
 for(const input of [{...request,result:state},{...request,tenant},{...request,outletId:''},{...request,sessionId:'bad space'}])await assert.rejects(read(input),/COUNT_COMMITTED_UNAVAILABLE/);
 assert.equal(calls,0);assert.throws(()=>createCommittedCountReader({tenant}),/Protected journal readback required/);
});

// Real Count consumer with the new bridge; upstream authority and manifest are fixtures.
import {createCountConsumer} from './count-consumer.mjs';
const selected=[{productId:'0001',variantId:null}],reviewDigest='a'.repeat(64);
function composed(readback,manifestValid=true){
 const calls=[],artifact={digest:reviewDigest,review:{rows:selected}};
 const consumer=createCountConsumer({enabled:true,writer:{execute:async()=>{throw Error('unexpected write')}},readCommittedCount:reader(readback),applicationManifest:s=>{calls.push('manifest');assert.equal(s,state);if(!manifestValid)throw Error('MANIFEST_MISMATCH');return {manifest:{sessionId,outletId}}},readStockEvidence:async()=>{calls.push('stock');return []},prepareOpeningStockReview:()=>artifact,compareOpeningStockReview:()=>({status:'MATCH',executable:false}),retainReview:async()=>{calls.push('retain');return true},readRetainedReview:async()=>{calls.push('retained');return artifact},clock:()=>1,maxAgeMs:10});
 return {consumer,calls};
}
test('existing consumer uses a fresh protected envelope for prepare and preflight',async()=>{
 let reads=0;const f=composed(async()=>{reads++;return envelope});
 assert.equal((await f.consumer.prepare({...request,selected})).digest,reviewDigest);
 assert.equal((await f.consumer.preflight({...request,reviewDigest})).status,'MATCH');
 assert.equal(reads,2);assert.deepEqual(f.calls,['manifest','stock','retain','manifest','retained','stock']);
});
test('denial, stale revision or failed manifest prevents stock and retained-review access',async()=>{
 for(const response of [{state:'undisclosed',retryAllowed:false},{...envelope,revision:5}]){
  const f=composed(async()=>response);await assert.rejects(f.consumer.prepare({...request,selected}));await assert.rejects(f.consumer.preflight({...request,reviewDigest}));assert.deepEqual(f.calls,[]);
 }
 const f=composed(async()=>envelope,false);await assert.rejects(f.consumer.prepare({...request,selected}),/MANIFEST_MISMATCH/);await assert.rejects(f.consumer.preflight({...request,reviewDigest}),/MANIFEST_MISMATCH/);assert.deepEqual(f.calls,['manifest','manifest']);
});
