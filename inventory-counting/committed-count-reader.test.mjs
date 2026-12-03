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
