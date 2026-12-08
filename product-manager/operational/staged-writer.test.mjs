import test from 'node:test';
import assert from 'node:assert/strict';
import {createProductManagerStagedWriter} from './staged-writer.mjs';
const context=Object.freeze({admittedRequest:'test-only'}),receipt={state:'verified',retryAllowed:false,result:{eventId:'fictional',revision:'r2'}};
function harness(response=()=>receipt){const calls=[];const writer=Object.fromEntries(['execute','reconcile','bulk','restore'].map(mode=>[mode,async q=>{calls.push([mode,q]);return response(mode,q)}]));return {calls,pm:createProductManagerStagedWriter({writer,context})};}
test('exact released shared staged keys, host context and catalog domain; no caller payload',async()=>{const f=harness();assert.deepEqual(await f.pm.execute({requestId:'request-001'}),receipt);assert.deepEqual(await f.pm.reconcile({requestId:'request-001'}),receipt);assert.deepEqual(await f.pm.bulk({batchId:'batch-001'}),receipt);assert.deepEqual(await f.pm.restore({requestId:'restore-001',originalRequestId:'request-001'}),receipt);assert.deepEqual(f.calls,[['execute',{context,domain:'catalog',requestId:'request-001'}],['reconcile',{context,domain:'catalog',requestId:'request-001'}],['bulk',{context,domain:'catalog',batchId:'batch-001'}],['restore',{context,domain:'catalog',requestId:'restore-001',originalRequestId:'request-001'}]]);});
test('reject forged authority/effects, invalid keys, same-key restoration and missing host',async()=>{const f=harness();for(const input of [{requestId:'short'},{requestId:'request-001',context:{}},{requestId:'request-001',domain:'inventory'},{requestId:'request-001',desired:{retail:'10'}},{requestId:'request-001',approval:'yes'},Object.create({requestId:'request-001'}),{get requestId(){throw Error('not evaluated')}}])assert.deepEqual(await f.pm.execute(input),{state:'undisclosed',retryAllowed:false});assert.deepEqual(await f.pm.restore({requestId:'request-001',originalRequestId:'request-001'}),{state:'undisclosed',retryAllowed:false});assert.equal(f.calls.length,0);assert.throws(()=>createProductManagerStagedWriter({writer:{}}),/APPROVED/);});
test('partial batch keeps item outcomes and notAttempted; no automatic replay or rollback',async()=>{const partial={state:'partial',retryAllowed:false,items:[{requestId:'request-001',...receipt},{requestId:'request-002',state:'unknown',retryAllowed:false}],notAttempted:['request-003']};const f=harness(()=>partial);assert.deepEqual(await f.pm.bulk({batchId:'batch-001'}),partial);assert.equal(f.calls.length,1);assert.equal(f.calls[0][0],'bulk');});
test('unknown, undisclosed, conflict and revision conflict are not success or retryable',async()=>{for(const state of ['unknown','undisclosed','conflict','revision_conflict']){const f=harness(()=>({state,retryAllowed:false}));assert.deepEqual(await f.pm.execute({requestId:'request-001'}),{state,retryAllowed:false});assert.equal(f.calls.length,1);}for(const response of [()=>{throw Error('lost')},()=>({state:'verified',retryAllowed:true}),()=>({state:'partial',retryAllowed:false})]){const f=harness(response);assert.deepEqual(await f.pm.execute({requestId:'request-001'}),{state:'unknown',retryAllowed:false});assert.equal(f.calls.length,1);}});

import {createProductManagerAuthorizedStagedWriter,createProductManagerOriginalStageConsumer} from './staged-writer.mjs';
test('successor authorized writer uses trusted request/token and exact nullable invocation, no arbitrary modes or extra keys',async()=>{
 const request=Object.freeze({test:'trusted host request'}),token='fictional-host-resolved-token',calls=[];const pm=createProductManagerAuthorizedStagedWriter({request,token,invokeAuthorized:async q=>{calls.push(q);return receipt;}});
 await pm.execute({requestId:'request-001'});await pm.bulk({batchId:'batch-001'});await pm.reconcile({requestId:'request-001'});await pm.restore({requestId:'restore-001',originalRequestId:'request-001'});
 assert.deepEqual(calls.map(q=>q.invocation),[{mode:'execute',requestId:'request-001',batchId:null,originalRequestId:null},{mode:'bulk',requestId:null,batchId:'batch-001',originalRequestId:null},{mode:'reconcile',requestId:'request-001',batchId:null,originalRequestId:null},{mode:'restore',requestId:'restore-001',batchId:null,originalRequestId:'request-001'}]);assert.ok(calls.every(q=>q.request===request&&q.token===token));
 assert.equal((await pm.execute({requestId:'request-001',token:'forged'})).state,'undisclosed');assert.equal((await pm.bulk({batchId:'batch-001',requestId:'request-001'})).state,'undisclosed');assert.equal((await pm.restore({requestId:'request-001',originalRequestId:'request-001'})).state,'undisclosed');assert.equal(calls.length,4);
});
test('immutable original stage uses only the existing store, narrow field/variant filter and no auto-execution',async()=>{
 const actor=Object.freeze({id:'fixture',realm:'employee',tenant:'fixture'}),calls=[],original={request:{target:{productId:'P1',variantId:null},desired:{name:'Test item',sku:'000001',retail:'12.50'},requestId:'request-001',expectedVersion:'r1'},actor,evidence:{fictional:true},approval:{fictional:true}};
 const stage=createProductManagerOriginalStageConsumer({context,actor,originals:{stage:async q=>{calls.push(q);return {state:'verified',executionDigest:'a'.repeat(64)}}}});
 assert.deepEqual(await stage.stageReviewed(original),{state:'verified',executionDigest:'a'.repeat(64),retryAllowed:false});assert.deepEqual(calls,[{context,actor,original}]);
 for(const request of [{...original.request,target:{productId:'P1',variantId:'V1'}},{...original.request,desired:{retail:'12.50',cost:'2.00'}},{...original.request,desired:{identifiers:[]}},{...original.request,desired:{description:'not released'}},{...original.request,desired:{}}])assert.equal((await stage.stageReviewed({...original,request})).state,'undisclosed');assert.equal(calls.length,1);
});
test('original stage conflict or lost response remains explicit, not a successful stage or retry',async()=>{
 const actor={id:'fixture',realm:'employee',tenant:'fixture'},original={request:{target:{productId:'P',variantId:null},desired:{sku:'0001'},requestId:'request-001',expectedVersion:'r1'},actor,evidence:{},approval:{}};
 for(const [response,state] of [[()=>({state:'conflict'}),'conflict'],[()=>({state:'undisclosed'}),'undisclosed'],[()=>{throw Error('uncertain')},'unknown'],[()=>({state:'verified',executionDigest:'bad'}),'unknown']]){let calls=0;const consumer=createProductManagerOriginalStageConsumer({context,actor,originals:{stage:async()=>{calls++;return response();}}});assert.deepEqual(await consumer.stageReviewed(original),{state,retryAllowed:false});assert.equal(calls,1);}
});

import {createProductManagerDomainStagedWriter} from './staged-writer.mjs';
test('HC-TOOL-AUTH/1 opaque domain binding is passed unchanged to canonical invoker factory, one invocation per request',async()=>{
 const request=Object.freeze({}),token=Object.freeze({}),calls=[];
 const session={verify:async()=>({status:'UNAVAILABLE'}),beginRequest:async(req,credential)=>({status:req===request&&credential===token?'AUTHENTICATED':'UNAVAILABLE'})};
 const resolveTool=req=>req===request?'products':null;
 const pm=createProductManagerDomainStagedWriter({session,request,token,resolveTool,buildAuthorizedInvoker:ports=>{
  assert.equal(ports.session,session);assert.equal(ports.resolveTool,resolveTool);
  return async q=>{calls.push(q);assert.equal(q.request,request);assert.equal(q.token,token);assert.equal((await ports.session.beginRequest(q.request,q.token)).status,'AUTHENTICATED');return receipt;};
 }});
 assert.equal((await pm.execute({requestId:'request-001',token:{}})).state,'undisclosed');
 assert.deepEqual(await pm.execute({requestId:'request-001'}),receipt);assert.deepEqual(calls[0].invocation,{mode:'execute',requestId:'request-001',batchId:null,originalRequestId:null});
 assert.equal((await pm.reconcile({requestId:'request-001'})).state,'undisclosed');assert.equal(calls.length,1);
});
test('domain adapter rejects string bearer, wrong tool and nonopaque token; withdrawal and unknown outcomes are not retried',async()=>{
 const request=Object.freeze({}),token=Object.freeze({}),session={verify:async()=>({status:'UNAVAILABLE'}),beginRequest:async()=>({status:'AUTHENTICATED'})};
 let live=true,calls=0;const opts={request,token,session,resolveTool:r=>r===request&&live?'products':null,buildAuthorizedInvoker:()=>async()=>{calls++;throw Error('uncertain');}};
 for(const change of [{token:'raw-bearer'},{token:{}},{token:Object.freeze({role:'owner'})},{resolveTool:()=> 'scanner'}])assert.throws(()=>createProductManagerDomainStagedWriter({...opts,...change}),/APPROVED_DOMAIN_WRITER_REQUIRED/);
 const withdrawn=createProductManagerDomainStagedWriter(opts);live=false;assert.equal((await withdrawn.execute({requestId:'request-001'})).state,'undisclosed');assert.equal(calls,0);live=true;
 const pm=createProductManagerDomainStagedWriter(opts);assert.deepEqual(await pm.execute({requestId:'request-001'}),{state:'unknown',retryAllowed:false});assert.equal((await pm.execute({requestId:'request-001'})).state,'undisclosed');assert.equal(calls,1);
});
