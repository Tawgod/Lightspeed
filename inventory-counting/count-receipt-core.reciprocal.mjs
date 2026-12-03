import test from 'node:test';
import assert from 'node:assert/strict';
import {createInventoryJournalWriterAdapter,createInventoryJournalReadback} from './.core-source/services/lightspeed/inventoryJournalPorts.mjs';
import {createCountReceiptProjector} from './count-receipt-projector.mjs';
const scope={tenant:'test',outletId:'001',sessionId:'count-01'},requestId='scan-0001',request={context:{employeeId:'007'},request:{requestId}};
const command={requestId,type:'add',data:{}};
function fixture({denyStage=null,changeHead=false,commit=true}={}){
 let state={...scope,revision:0,state:'open',receipts:[],audit:[]},calls=0,reads=0;const phases=[];
 const resolveActor=async context=>({realm:'employee',tenant:scope.tenant,id:context.employeeId});
 const write=createInventoryJournalWriterAdapter({tenant:scope.tenant,resolveActor,authorize:async()=>true,readStaged:async()=>({sessionId:scope.sessionId,outletId:scope.outletId,command}),createJournalForRequest:async()=>({run:async()=>{calls++;if(commit){state={...state,revision:1,receipts:[{requestId,digest:'a'.repeat(64),receipt:{requestId,sessionId:scope.sessionId,revision:1,state:'open',affected:['entry-01']}}],audit:[{requestId,operation:'add',actorId:'007',revision:1,affected:['entry-01']}]};}throw Error('synthetic lost acknowledgement');}})});
 const head=()=>({revision:state.revision+1,record:{...scope,revision:state.revision+1}});
 const read=createInventoryJournalReadback({tenant:scope.tenant,resolveActor,authorize:async q=>{phases.push(q.stage);return q.stage!==denyStage&&q.actor.id==='007'},journalHeadTarget:(t,o,s)=>[t,o,s],readCommitted:async q=>({verified:true,complete:true,target:q.target,headRow:head(),events:[],checkpoint:null}),readCurrentHead:async()=>{reads++;return changeHead&&reads===2?{...head(),revision:3}:head()},restoreInitialInventoryJournal:()=>structuredClone(state),restoreInitialInventoryCheckpointParts:()=>{throw Error('unexpected checkpoint')},project:createCountReceiptProjector({requestId})});
 return {write,read,phases,get calls(){return calls}};
}
const readRequest={context:request.context,sessionId:scope.sessionId,outletId:scope.outletId};
test('actual Core adapter lost acknowledgement followed by independent read-only receipt inspection',async()=>{
 const f=fixture();assert.deepEqual(await f.write.run(request),{state:'unknown',retryAllowed:false});const result=await f.read(readRequest);assert.equal(result.state,'verified');assert.equal(result.result.committedRevision,1);assert.deepEqual(result.result.affectedEntryIds,['entry-01']);assert.deepEqual(f.phases,['before','projection','disclose']);assert.equal(f.calls,1);
});
test('missing receipt, withdrawal, different employee or changed head never triggers another write',async()=>{
 for(const options of [{commit:false},{denyStage:'disclose'},{changeHead:true}]){const f=fixture(options);assert.equal((await f.write.run(request)).state,'unknown');assert.deepEqual(await f.read(readRequest),{state:'undisclosed',retryAllowed:false});assert.equal(f.calls,1);}
 const f=fixture();await f.write.run(request);assert.deepEqual(await f.read({...readRequest,context:{employeeId:'008'}}),{state:'undisclosed',retryAllowed:false});assert.equal(f.calls,1);
});
