import test from 'node:test';
import assert from 'node:assert/strict';
import {createInventoryJournalReadback} from './.core-source/services/lightspeed/inventoryJournalPorts.mjs';
import {createCountHistoryProjector} from './count-history-projector.mjs';
const tenant='test',outletId='001',sessionId='count-01',request={context:{employeeId:'007'},sessionId,outletId};
const state={tenant,outletId,sessionId,revision:1,state:'open',entries:[{entryId:'entry-1',revision:1,original:{identifier:'0001',selection:null,actorId:'007',source:{sourceId:'station-A',kind:'scan'}},current:{quantity:'1',removed:false,resolution:{status:'EXACT_UNIQUE',productId:'0001',variantId:null,name:'Kit'}}}]};
const head={revision:2,record:{tenant,outletId,sessionId,revision:2}};
function fixture({changed=false,deniedStage=null,complete=true,expectedRevision=null}={}){
 const stages=[];let reads=0;
 const project=createCountHistoryProjector({history:s=>({revision:s.revision,entries:s.entries}),page:{query:'',limit:10,offset:0,expectedRevision}});
 const read=createInventoryJournalReadback({tenant,resolveActor:async context=>({realm:'employee',tenant,id:context.employeeId}),authorize:async q=>{stages.push(q.stage);return q.stage!==deniedStage},journalHeadTarget:(t,o,s)=>[t,o,s],readCommitted:async q=>({verified:true,complete,target:q.target,headRow:head,events:[],checkpoint:null}),readCurrentHead:async()=>{reads++;return changed&&reads===2?{...head,revision:3}:head},restoreInitialInventoryJournal:()=>state,restoreInitialInventoryCheckpointParts:()=>{throw Error('unexpected checkpoint')},project});
 return {read,stages,get reads(){return reads}};
}
test('real Core readback returns minimized revision-bound page to admitted employee',async()=>{
 const f=fixture(),r=await f.read(request);assert.equal(r.state,'verified');assert.equal(r.revision,2);assert.equal(r.result.revision,1);assert.equal(r.result.entries[0].identifier,'0001');assert.deepEqual(f.stages,['before','projection','disclose']);assert.equal(f.reads,2);
});
test('real Core readback suppresses page if head changes after disclosure or current authority is withdrawn',async()=>{
 for(const options of [{changed:true},{deniedStage:'projection'},{deniedStage:'disclose'},{complete:false},{expectedRevision:0}]){const f=fixture(options);assert.deepEqual(await f.read(request),{state:'undisclosed',retryAllowed:false});}
});
