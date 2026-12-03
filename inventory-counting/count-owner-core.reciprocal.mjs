import test from 'node:test';
import assert from 'node:assert/strict';
import {createInventoryJournalReadback} from './.core-source/services/lightspeed/inventoryJournalPorts.mjs';
import {createSession,transition,history,consolidate,applicationManifest} from './.inventory-source/services/lightspeed/initialInventoryCount.js';
import {fingerprintLightspeedPayload as hash} from './.inventory-source/services/lightspeed/idempotency.js';
import {createCountHistoryProjector} from './count-history-projector.mjs';
import {createCommittedCountReader} from './committed-count-reader.mjs';
import {createCountOpeningProjector} from './count-opening-projector.mjs';
const tenant='test',outletId='001',sessionId='count-01',scope={tenant,outletId,sessionId},at='2026-12-03T16:00:00.000Z';
const catalogScope={tenant,location:outletId,environment:'test',sourceRef:'fictional',revision:'catalog-1'};
const stationA={employeeId:'007'},stationB={employeeId:'008'};
const target={productId:'00001',variantId:null,name:'Kit',active:true};
const resolution={status:'EXACT_UNIQUE',scope:catalogScope,complete:true,candidates:[target]};
function apply(state,command,context,extra={}){return transition(state,command,{...scope,actorId:context.employeeId,at,catalogScope,...extra});}
function scan(state,key,context,quantity='1'){
 const row={entryId:key,identifier:'000001',selection:null,quantity,observedAt:at};
 const sourceId='station-'+context.employeeId,command={requestId:key,type:'add',data:{sourceId,row}};
 return apply(state,command,context,{sourceId,sourceKind:'scan',resolution,lookupBinding:hash([row.entryId,row.identifier,row.selection,catalogScope])});
}
function fixture(){
 let state=createSession({...scope,actorId:stationA.employeeId,at}),deny=false;
 const head=()=>({revision:state.revision+1,record:{...scope,revision:state.revision+1}});
 const readback=project=>createInventoryJournalReadback({tenant,resolveActor:async context=>({realm:'employee',tenant,id:context.employeeId}),authorize:async()=>!deny,journalHeadTarget:(t,o,s)=>[t,o,s],readCommitted:async q=>({verified:true,complete:true,target:q.target,headRow:head(),events:[],checkpoint:null}),readCurrentHead:async()=>head(),restoreInitialInventoryJournal:()=>structuredClone(state),restoreInitialInventoryCheckpointParts:()=>{throw Error('not a checkpoint test')},project});
 const page=(context,expectedRevision=null,offset=0)=>readback(createCountHistoryProjector({history,page:{query:'',limit:1,offset,expectedRevision}}))({context,sessionId,outletId});
 const readFinal=createCommittedCountReader({tenant,readback:readback(({state})=>state)});
 const opening=(context,request)=>readback(createCountOpeningProjector({consolidate,applicationManifest,request,exportLimits:{maxRows:100,maxBytes:100000}}))({context,sessionId,outletId});
 return {get state(){return state},set state(s){state=s},page,readFinal,opening,withdraw:()=>{deny=true}};
}
test('actual owner reducer and history support two logical workstations, stale pages, correction and freeze',async()=>{
 const f=fixture();f.state=scan(f.state,'scan-0001',stationA).state;
 const a=await f.page(stationA);assert.equal(a.result.entries[0].actorId,'007');
 f.state=scan(f.state,'scan-0002',stationB,'2').state;
 assert.equal((await f.page(stationA,a.result.revision,1)).state,'undisclosed');
 const b=await f.page(stationB);assert.equal(b.result.entries[0].actorId,'008');assert.equal(b.result.nextOffset,1);
 const prev=await f.page(stationB,b.result.revision,1);assert.equal(prev.result.entries[0].entryId,'scan-0001');
 const correction={requestId:'correct-01',type:'correct',data:{entryId:'scan-0001',expectedRevision:1,action:'quantity',quantity:'3',reason:'verified physical count'}};
 f.state=apply(f.state,correction,stationB).state;assert.equal(consolidate(f.state).items[0].counted,'5');
 assert.throws(()=>apply(f.state,{...correction,requestId:'correct-02'},stationA),/STALE_ENTRY/);
 assert.throws(()=>apply(f.state,{requestId:'freeze-old',type:'finalize',data:{confirmed:true,expectedRevision:2}},stationA),/STALE_SESSION/);
 const finalize={requestId:'freeze-001',type:'finalize',data:{confirmed:true,expectedRevision:f.state.revision}};
 f.state=apply(f.state,finalize,stationB).state;
 assert.equal(f.state.state,'finalized');assert.equal(f.state.finalization.actorId,'008');assert.equal((await f.page(stationA)).result.state,'finalized');
 assert.throws(()=>scan(f.state,'scan-0003',stationA),/FINALIZED/);assert.equal(apply(f.state,finalize,stationB).replayed,true);
 const final=await f.readFinal({context:stationA,sessionId,outletId});assert.deepEqual(applicationManifest(final),applicationManifest(f.state));assert.deepEqual(applicationManifest(final).manifest.items,[{productId:'00001',variantId:null,counted:'5'}]);
});
test('full-state opening bridge rejects open count and authority withdrawal, owner manifest rejects tamper',async()=>{
 const f=fixture(),input={context:stationB,sessionId,outletId};await assert.rejects(f.readFinal(input),/COUNT_COMMITTED_UNAVAILABLE/);
 f.state=scan(f.state,'scan-0001',stationA).state;f.state=apply(f.state,{requestId:'freeze-001',type:'finalize',data:{confirmed:true,expectedRevision:1}},stationB).state;
 const tampered=structuredClone(f.state);tampered.entries[0].current.quantity='9';f.state=tampered;
 assert.throws(()=>applicationManifest(tampered),/MANIFEST_MISMATCH/);
 const recovered=await f.readFinal(input);assert.throws(()=>applicationManifest(recovered),/MANIFEST_MISMATCH/);
 f.withdraw();await assert.rejects(f.readFinal(input),/COUNT_COMMITTED_UNAVAILABLE/);assert.equal((await f.page(stationB)).state,'undisclosed');
});
test('actual Core and owner opening review exposes committed quantities, frozen manifest and bounded CSV',async()=>{
 const f=fixture(),page={mode:'page',query:'',limit:10,offset:0,expectedRevision:null};
 f.state=scan(f.state,'scan-0001',stationA,'3').state;f.state=scan(f.state,'scan-0002',stationB,'2').state;
 const open=await f.opening(stationA,page);assert.equal(open.state,'verified');assert.equal(open.result.matchedUnits,'5.000000');assert.equal(open.result.knownValue,null);assert.equal(open.result.catalogRevision,null);assert.equal(open.result.rows[0].counted,'5');
 f.state=apply(f.state,{requestId:'freeze-001',type:'finalize',data:{confirmed:true,expectedRevision:2}},stationB).state;
 assert.equal((await f.opening(stationA,{mode:'csv',expectedRevision:2})).state,'undisclosed');
 const csv=await f.opening(stationB,{mode:'csv',expectedRevision:3});assert.equal(csv.state,'verified');assert.equal(csv.result.catalogRevision,'catalog-1');assert.ok(csv.result.csv.includes('"00001",,,"Kit","5",,,"frozen-count"'));
 const tampered=structuredClone(f.state);tampered.entries[0].current.quantity='8';f.state=tampered;assert.equal((await f.opening(stationA,page)).state,'undisclosed');
});
