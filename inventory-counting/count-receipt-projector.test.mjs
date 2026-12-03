import test from 'node:test';
import assert from 'node:assert/strict';
import {createCountReceiptProjector} from './count-receipt-projector.mjs';
const scope={tenant:'test',sessionId:'count-01',outletId:'001'},requestId='scan-0001';
const event={requestId,operation:'add',actorId:'007',recordedAt:'private',revision:1,affected:['entry-01']};
const record={requestId,digest:'a'.repeat(64),receipt:{requestId,sessionId:scope.sessionId,revision:1,state:'open',affected:['entry-01']}};
const state={...scope,state:'open',revision:3,receipts:[record],audit:[event],entries:['private']};
const input={...scope,state,revision:4};
const project=createCountReceiptProjector({requestId});
test('historical receipt retains committed and latest revisions without raw journal details',async()=>{
 const r=await project(input);assert.deepEqual(r,{requestId,sessionId:'count-01',outletId:'001',committedRevision:1,currentRevision:3,operation:'add',affectedEntryIds:['entry-01'],state:'open',retryAllowed:false});
 r.affectedEntryIds.push('changed');assert.deepEqual(record.receipt.affected,['entry-01']);
});
test('absence, duplicate or mismatched evidence never yields success or no-effect conclusion',async()=>{
 for(const altered of [{receipts:[]},{audit:[]},{receipts:[record,record]},{audit:[event,event]},{audit:[{...event,revision:2}]},{audit:[{...event,affected:['other']}]},{receipts:[{...record,digest:'bad'}]},{receipts:[{...record,receipt:{...record.receipt,sessionId:'other'}}]}])await assert.rejects(project({...input,state:{...state,...altered}}),/COUNT_RECEIPT_UNAVAILABLE/);
});
test('wrong scope, stale head, invalid request and unsupported command are denied',async()=>{
 for(const altered of [{tenant:'other'},{outletId:'1'},{sessionId:'other'},{revision:3},{state:{...state,audit:[{...event,operation:'stockApply'}]}}])await assert.rejects(project({...input,...altered}),/COUNT_RECEIPT_UNAVAILABLE/);
 assert.throws(()=>createCountReceiptProjector({requestId:'bad'}));
});
test('freeze receipt must bind finalization; historical scan remains inspectable after freeze',async()=>{
 const requestId='freeze-001',finalization={requestId,revision:4},a={...event,requestId,operation:'finalize',revision:4,affected:[]},r={requestId,digest:'b'.repeat(64),receipt:{requestId,sessionId:scope.sessionId,revision:4,state:'finalized',affected:[]}};
 const frozen={...state,state:'finalized',revision:4,finalization,audit:[event,a],receipts:[record,r]};
 const result=await createCountReceiptProjector({requestId})({...input,state:frozen,revision:5});assert.equal(result.operation,'finalize');assert.equal(result.committedRevision,4);assert.equal((await project({...input,state:frozen,revision:5})).state,'finalized');
 await assert.rejects(createCountReceiptProjector({requestId})({...input,state:{...frozen,finalization:{...finalization,requestId:'other'}},revision:5}));
});
