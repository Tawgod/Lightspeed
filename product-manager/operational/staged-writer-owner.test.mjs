// Run separately in a complete owner-pinned workspace. No fallback copy is bundled.
// Requires the exact Core release modules under CORE_WRITER_SOURCE_ROOT (repository root).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createProductManagerStagedWriter} from './staged-writer.mjs';
const root=process.env.CORE_WRITER_SOURCE_ROOT;
if(!root)throw Error('Exact Core writer source required; do not run as mock test');
for(const [path,sha] of [['services/lightspeed/sharedWriter.mjs','f4a7adcdbd8c265714e03ea6c17393a0697686c1'],['services/lightspeed/idempotency.js','905cfe8f9b19b60f4755b8085225cbf4e798ddfd']]){
 const bytes=await readFile(resolve(root,path));assert.equal(createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex'),sha,`Owner source mismatch ${path}`);
}
const {createSharedWriter}=await import(pathToFileURL(resolve(root,'services/lightspeed/sharedWriter.mjs')));
const context=Object.freeze({fictional:true}),domain='catalog',key='request-001',key2='request-002',key3='request-003',rest='restore-001',batchId='batch-001';
const verified={state:'verified',retryAllowed:false,result:{eventId:'fictional',revision:'r2'}};
function fixture({deny=()=>false,result=()=>verified}={}){
 const calls=[];const writer=createSharedWriter({enabled:true,environment:'test',adapters:{catalog:{run:async q=>{calls.push(['execute',q.request.requestId]);return result(q)},reconcile:async q=>{calls.push(['reconcile',q.request.requestId]);return verified}}},authorize:q=>q.context===context&&!deny(q),readBatch:()=>({batchId,domain,requestIds:[key,key2,key3]}),readRestoration:()=>({verified:true,domain,requestId:rest,originalRequestId:key,originalDigest:'a'.repeat(64),restorationDigest:'b'.repeat(64)})});return {calls,pm:createProductManagerStagedWriter({writer,context})};
}
test('actual Core shared facade and PM consumer: staged execution, original reconciliation and new restoration key',async()=>{const f=fixture();assert.equal((await f.pm.execute({requestId:key})).state,'verified');assert.equal((await f.pm.reconcile({requestId:key})).state,'verified');assert.equal((await f.pm.restore({requestId:rest,originalRequestId:key})).state,'verified');assert.deepEqual(f.calls,[['execute',key],['reconcile',key],['execute',rest]]);});
test('actual Core facade denies whole batch before effect; partial unknown stops and exposes not attempted',async()=>{const a=fixture({deny:q=>q.mode==='bulk'});assert.equal((await a.pm.bulk({batchId})).state,'undisclosed');assert.equal(a.calls.length,0);const b=fixture({result:q=>q.request.requestId===key2?{state:'unknown',retryAllowed:false}:verified});const r=await b.pm.bulk({batchId});assert.equal(r.state,'partial');assert.deepEqual(r.items.map(x=>x.state),['verified','unknown']);assert.deepEqual(r.notAttempted,[key3]);assert.deepEqual(b.calls,[['execute',key],['execute',key2]]);});
test('actual Core facade separately denies restoration and undisclosed after effect remains undisclosed',async()=>{const a=fixture({deny:q=>q.mode==='restore'});assert.equal((await a.pm.restore({requestId:rest,originalRequestId:key})).state,'undisclosed');assert.equal(a.calls.length,0);const b=fixture({deny:q=>q.stage==='disclose'});assert.equal((await b.pm.execute({requestId:key})).state,'undisclosed');assert.equal(b.calls.length,1);});
