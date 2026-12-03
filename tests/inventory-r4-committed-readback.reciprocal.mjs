// Explicit reciprocal test: node --test tests/inventory-r4-committed-readback.reciprocal.mjs
// Prepare reviewed external checkouts .core-source and .count-source (no runtime Git fetch).
// Core 81c5cb98ba077c9df96d5bd1fa34b1c051a8a7cc, Count 36732655af3281fe403c1641377e0effe467c6c8.
// Verify blobs before invoking; no DB, provider, M10 or real authority in this harness.
import assert from 'node:assert/strict';
import test from 'node:test';
import {fingerprintLightspeedPayload as hash} from '../services/lightspeed/idempotency.js';
import * as reducer from '../services/lightspeed/initialInventoryCount.js';
import * as journal from '../services/lightspeed/initialInventoryJournal.js';
import * as parts from '../services/lightspeed/initialInventoryCheckpointParts.js';
import {createInventoryJournalReadback} from '../.core-source/services/lightspeed/inventoryJournalPorts.mjs';
import {createCommittedCountReader} from '../.count-source/inventory-counting/committed-count-reader.mjs';

test('R4 actual event-chain recovery to protected finalized Count manifest', async () => {
 const tenant='hc-test',outletId='outlet-a',sessionId='count-a',at='2026-12-03T16:00:00.000Z';
 const scope={tenant,environment:'test',location:outletId,sourceRef:'fixture-source',revision:'catalog-1'};
 const actors=['91001','91002'],context={actor:actors[1]},selection={productId:'product-1',variantId:null};
 let head=null,state=null,events=[];
 function plan(type,data,trusted,actorId,requestId){
  return journal.planInitialInventoryJournal({original:{tenant,actorId,request:{sessionId,outletId,command:{requestId,type,data}},at,expectedRevision:head?.revision??null,headDigest:hash(head?.record??null),trusted,approvalRef:'fixture-approval'},headRow:head,state});
 }
 function append(...args){const p=plan(...args);head={revision:p.head.revision,record:p.head};state=p.next;events.push(p.event)}
 function row(entryId,quantity){return {entryId,identifier:'000123',selection:null,quantity,observedAt:at}}
 function trust(r,sourceId){return {sourceId,sourceKind:'scan',catalogScope:scope,resolution:{status:'EXACT_UNIQUE',complete:true,scope,candidates:[{...selection,name:'Fixture kit',active:true}]},lookupBinding:hash([r.entryId,r.identifier,r.selection,scope])}}
 append('create',{}, {},actors[0],'create-01');
 for(const [n,a,q] of [[1,actors[0],'2'],[2,actors[1],'3']]){
  const r=row('entry-'+n,q),sourceId='scan-'+n;append('add',{sourceId,row:r},trust(r,sourceId),a,'scan-000'+n);
 }
 append('correct',{entryId:'entry-1',expectedRevision:1,action:'quantity',quantity:'4',reason:'recount'},{},actors[1],'correct-01');
 append('finalize',{confirmed:true,expectedRevision:state.revision},{catalogScope:scope},actors[1],'freeze-01');
 const direct=reducer.applicationManifest(state),target=journal.journalHeadTarget(tenant,outletId,sessionId);
 let bundle={verified:true,complete:true,target,headRow:head,events,checkpoint:null},liveHead=head,allowed=true,projected=0,after=false,stages=[];
 const readback=createInventoryJournalReadback({tenant,resolveActor:async x=>({realm:'employee',tenant,id:x.actor}),authorize:async q=>{stages.push(q.stage);return allowed&&!(after&&q.stage==='disclose')},readCommitted:async()=>structuredClone(bundle),readCurrentHead:async()=>structuredClone(liveHead),journalHeadTarget:journal.journalHeadTarget,restoreInitialInventoryJournal:journal.restoreInitialInventoryJournal,restoreInitialInventoryCheckpointParts:()=>{throw Error('unused')},project:async ({state:s})=>{projected++;return s}});
 const read=createCommittedCountReader({tenant,readback}),input={context,sessionId,outletId};
 const recovered=await read(input);
 assert.ok(recovered.state==='finalized'&&recovered.finalization.actorId===actors[1]&&reducer.consolidate(recovered).items[0].counted==='7'&&recovered.revision===4);
 assert.ok(reducer.applicationManifest(recovered).digest===direct.digest&&direct.manifest.items[0].counted==='7');
 assert.equal(stages.join(','),'before,projection,disclose');
 const saved=bundle;
 bundle={...saved,events:saved.events.slice(0,-1)};
 await assert.rejects(()=>read(input));
 bundle=structuredClone(saved);bundle.events[1].original.request.command.data.row.quantity='9';
 await assert.rejects(()=>read(input));
 bundle={...saved,events:[saved.events[0],saved.events[2],saved.events[1],...saved.events.slice(3)]};
 await assert.rejects(()=>read(input));
 bundle=saved;liveHead={...head,revision:head.revision+1};
 await assert.rejects(()=>read(input));
 liveHead=head;after=true;await assert.rejects(()=>read(input));
 after=false;allowed=false;const p=projected;await assert.rejects(()=>read(input));
 assert.equal(projected,p);
 allowed=true;await assert.rejects(()=>read({...input,outletId:'outlet-b'}));
 const r=row('entry-3','1');
 assert.throws(()=>plan('add',{sourceId:'scan-3',row:r},trust(r,'scan-3'),actors[0],'scan-0003'));
});

test('R4 checkpoint-parts and correction/freeze suffix recover the same protected manifest', async () => {
 const tenant='hc-test',outletId='outlet-a',sessionId='count-a',at='2026-12-03T16:00:00.000Z';
 const scope={tenant,environment:'test',location:outletId,sourceRef:'fixture-source',revision:'catalog-1'};
 const actors=['91001','91002'],context={actor:actors[1]},selection={productId:'product-1',variantId:null};
 let head=null,state=null,events=[];
 function append(type,data,trusted,actorId,requestId){
  const p=journal.planInitialInventoryJournal({original:{tenant,actorId,request:{sessionId,outletId,command:{requestId,type,data}},at,expectedRevision:head?.revision??null,headDigest:hash(head?.record??null),trusted,approvalRef:'fixture-approval'},headRow:head,state});
  head={revision:p.head.revision,record:p.head};state=p.next;events.push(p.event);
 }
 append('create',{}, {},actors[0],'create-01');
 for(const [n,a,q] of [[1,actors[0],'2'],[2,actors[1],'3']]){
  const row={entryId:'entry-'+n,identifier:'000123',selection:null,quantity:q,observedAt:at},sourceId='scan-'+n;
  append('add',{sourceId,row},{sourceId,sourceKind:'scan',catalogScope:scope,resolution:{status:'EXACT_UNIQUE',complete:true,scope,candidates:[{...selection,name:'Fixture kit',active:true}]},lookupBinding:hash([row.entryId,row.identifier,row.selection,scope])},a,'scan-000'+n);
 }
 const checkpointHead=structuredClone(head),limits={maxRecords:100,partBytes:256,maxParts:64,maxBytes:16384};
 const checkpoint=parts.planInitialInventoryCheckpointParts({committedHead:checkpointHead,state,...limits});
 append('correct',{entryId:'entry-1',expectedRevision:1,action:'quantity',quantity:'4',reason:'recount'},{},actors[1],'correct-01');
 append('finalize',{confirmed:true,expectedRevision:state.revision},{catalogScope:scope},actors[1],'freeze-01');
 const direct=reducer.applicationManifest(state),target=journal.journalHeadTarget(tenant,outletId,sessionId);
 const original={verified:true,complete:true,target,headRow:head,events:events.slice(checkpointHead.revision),checkpoint:{...checkpoint,checkpointHead}};
 let bundle=original,liveHead=head,projected=0;
 const readback=createInventoryJournalReadback({tenant,resolveActor:async x=>({realm:'employee',tenant,id:x.actor}),authorize:async()=>true,readCommitted:async()=>structuredClone(bundle),readCurrentHead:async()=>structuredClone(liveHead),journalHeadTarget:journal.journalHeadTarget,restoreInitialInventoryJournal:journal.restoreInitialInventoryJournal,restoreInitialInventoryCheckpointParts:parts.restoreInitialInventoryCheckpointParts,project:async ({state:s})=>{projected++;return s},checkpointLimits:limits});
 const read=createCommittedCountReader({tenant,readback}),input={context,sessionId,outletId};
 const recovered=await read(input);
 assert.ok(reducer.applicationManifest(recovered).digest===direct.digest&&recovered.revision===4&&direct.manifest.items[0].counted==='7');
 assert.ok(checkpoint.parts.length>1&&original.events.length===2);
 bundle=structuredClone(original);bundle.checkpoint.parts.pop();await assert.rejects(()=>read(input));
 bundle=structuredClone(original);bundle.checkpoint.parts[0].record.base64='A'+bundle.checkpoint.parts[0].record.base64.slice(1);await assert.rejects(()=>read(input));
 bundle=structuredClone(original);bundle.checkpoint.parts.reverse();await assert.rejects(()=>read(input));
 bundle=structuredClone(original);bundle.checkpoint.checkpointHead.record.stateDigest='0'.repeat(64);await assert.rejects(()=>read(input));
 bundle=structuredClone(original);bundle.events.pop();await assert.rejects(()=>read(input));
 bundle=structuredClone(original);bundle.events.reverse();await assert.rejects(()=>read(input));
 assert.equal(projected,1);
 bundle=original;liveHead={...head,revision:head.revision+1};await assert.rejects(()=>read(input));
});
