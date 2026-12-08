// Native reciprocal test: actual Inventory journal, frozen M10/M8 and disposable PG.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as security from '../.journal-security-source/tests/fixtures/hc-secure-s25h-contract.mjs';
import {withDisposableCorePg} from './fixtures/coreDisposablePg.mjs';
import {prepareExecutionM7} from '../services/lightspeed/localTransactionM7.js';
import {fingerprintLightspeedPayload as hash} from '../services/lightspeed/idempotency.js';
import {createInitialInventoryJournal,journalHeadTarget,journalEventTarget,journalOperationKey,planInitialInventoryJournal,restoreInitialInventoryJournal} from '../.inventory-source/services/lightspeed/initialInventoryJournal.js';
import {planInitialInventoryCheckpointParts,verifyInitialInventoryCheckpointParts,restoreInitialInventoryCheckpointParts} from '../.inventory-source/services/lightspeed/initialInventoryCheckpointParts.js';
import {createInitialInventoryCheckpoint,restoreInitialInventoryCheckpoint} from '../.inventory-source/services/lightspeed/initialInventoryCheckpoint.js';
const tenant='shop',outletId='01',sessionId='fixture-count',at='2027-01-06T15:00:00.000Z',later='2027-01-06T15:01:00.000Z',now=2000000;
const cat={tenant,environment:'test',location:outletId,sourceRef:'catalog',revision:'r1'};
const headTarget=journalHeadTarget(tenant,outletId,sessionId);
const req=(requestId,type,data)=>({sessionId,outletId,command:{requestId,type,data}});
const head=p=>({revision:p.head.revision,record:p.head});
const original=(request,prior,actorId,stamp=at)=>({tenant,actorId,request,at:stamp,expectedRevision:prior?.revision??null,headDigest:hash(prior?.record??null),trusted:{},approvalRef:'approval-'+request.command.requestId});
function add(id,prior,actorId){
 const row={entryId:id,identifier:'000123',selection:null,quantity:'1',observedAt:at},sourceId='pc-'+actorId,r=req('add-'+id,'add',{sourceId,row});
 const o=original(r,prior,actorId,later);o.trusted={catalogScope:cat,sourceId,sourceKind:'scan',resolution:{status:'EXACT_UNIQUE',complete:true,scope:cat,candidates:[{productId:'P1',variantId:null,name:'Game',active:true}]},lookupBinding:hash([row.entryId,row.identifier,row.selection,cat])};return o;
}
function engine(f,o,prior,snapshot,{fence=true,denyRead=false,loseAcknowledgement=false}={}){
 const actor={type:'employee',realm:'employee',id:o.actorId,tenant,delegation:{kind:'none'}},authActor={realm:'employee',id:o.actorId,tenant,environment:'test',jobId:null,jobRevision:null,delegationId:null,audience:null};
 const event=journalEventTarget(tenant,outletId,sessionId,o.request.command.requestId),targets=[headTarget,event];
 const es=(operation,field)=>targets.map(target=>({operation,target,location:outletId,fields:[field]}));
 const mapping={effects:es('fixture.journal.write','state'),readEffects:es('fixture.journal.read','id'),reconcileEffects:es('fixture.journal.inspect','receipt')};
 const command=prepareExecutionM7({tenant,scope:'test.inventory.initial-journal',key:journalOperationKey(tenant,o.request),actor,targets,effects:mapping.effects,expectedRevisions:[{target:headTarget,revision:o.expectedRevision},{target:event,revision:null}],payload:o});
 const approval={reference:o.approvalRef,executionDigest:hash(command),reviewerId:'reviewer',expiresAt:now+100000};
 const map=xs=>xs.flatMap(e=>e.fields.map(field=>({operation:e.operation,tenant,environment:'test',location:e.location,resourceType:e.target.type,resourceId:e.target.id,field,revision:null,relationships:[],quantity:null,amount:null,currency:null,purpose:null,audience:null})));
 const facts={evidenceRef:'ev-'+o.request.command.requestId,executionEffects:map(command.effects),readEffects:map(mapping.readEffects),inspectEffects:map(mapping.reconcileEffects)};
 const all=[...facts.executionEffects,...facts.readEffects,...facts.inspectEffects],narrow=({operation,tenant,environment,location,resourceType,resourceId,field})=>({operation,tenant,environment,location,resourceType,resourceId,field});
 const live={active:true,revoked:false,startsAt:0,expiresAt:now+100000};
 const state={evidenceRef:facts.evidenceRef,policyVersion:'v1',employee:{realm:'employee',id:o.actorId,tenant,active:true},session:{...live,id:'s1',actorId:o.actorId,tenant,deviceId:'d1',locked:false,method:'timeclock-pin',offsiteAllowed:false},device:{...live,id:'d1',tenant,kind:'personal',actorId:o.actorId},site:{...live,id:'site1',tenant,deviceId:'d1',sessionId:'s1',verified:true,networkClass:'trusted-store'},policy:{tenant,environment:'test',version:'v1',roles:[{id:'r',active:true,rules:all.map((e,i)=>({id:'r'+i,kind:'grant',effect:narrow(e),startsAt:0,expiresAt:live.expiresAt,revoked:false}))}],assignments:[{id:'a',actorId:o.actorId,roleId:'r',startsAt:0,expiresAt:live.expiresAt,revoked:false}],individual:[]},approval:{id:approval.reference,scopeDigest:security.executionScopeDigest({actor:authActor,executionDigest:hash(command),executionEffects:facts.executionEffects}),actorId:o.actorId,tenant,approved:true,revoked:false,reviewerAuthorized:true,reviewerId:approval.reviewerId,expiresAt:live.expiresAt},admittedScopes:all};
 const registry=['fixture.journal.write','fixture.journal.read','fixture.journal.inspect'].map((operation,i)=>({operation,mode:['execute','read','inspect'][i],required:[],approvalRequired:i===0,assurance:'business'}));
 const readPolicyVersion=async()=>'v1',clock=()=>now,evaluate=security.createOfflineAuthorization({registry,readTrustedState:async()=>state,readPolicyVersion,clock,decisionMaxMs:50});
 const decide=async q=>{if(denyRead&&q.stage==='projection')state.policy.roles[0].rules=state.policy.roles[0].rules.filter(r=>r.effect.operation!=='fixture.journal.read');return evaluate(q)};
 const authorityOptions={security,decide,readPolicyVersion,clock,deriveScope:async({command:c})=>{assert.equal(hash(c),hash(command));return facts}};
 return createInitialInventoryJournal({tenant,resolveActor:()=>actor,loadOriginal:()=>structuredClone(o),loadSnapshot:({headRow})=>{assert.deepEqual(headRow,prior);return structuredClone(snapshot)},loadApproval:({digest})=>{assert.equal(digest,approval.executionDigest);return approval},resolveEffects:()=>mapping,authorizationOptions:authorityOptions,transaction:loseAcknowledgement?async(work,options)=>{await f.transaction(work,options);throw Object.assign(Error('fictional commit acknowledgement lost'),{code:'CORE_COMMIT_UNKNOWN'})}:f.transaction,auditDenied:f.auditDenied,inspectCommitted:f.inspectCommitted,verifyAdmission:async()=>true,fence:async()=>fence});
}
const invoke=(e,o)=>e.run({context:{},request:o.request});
const read=async(f,targets)=>f.transaction(async tx=>{const rows=[];for(const t of targets)rows.push(await tx.lockDomain(t));return rows},{targets});
test('F06 actual M10 journal in disposable PostgreSQL: concurrent revision conflict, replay, atomic fence rollback and checkpoint',()=>withDisposableCorePg(async f=>{
 const o=original(req('create','create',{}),null,'e1'),p=planInitialInventoryJournal({original:o,headRow:null,state:null}),a=engine(f,o,null,null);
 assert.deepEqual(await invoke(a,o),{state:'verified',retryAllowed:false,replayed:false,result:{}});
 const [actual]=await read(f,[headTarget]);assert.deepEqual(actual,head(p));
 const x=add('a',actual,'e1'),y=add('b',actual,'e2'),ex=engine(f,x,actual,p.next),ey=engine(f,y,actual,p.next);
 const results=await Promise.all([invoke(ex,x),invoke(ey,y)]);assert.deepEqual(results.map(r=>r.state).sort(),['revision_conflict','verified']);
 const idx=results.findIndex(r=>r.state==='verified'),winner=idx===0?x:y,winningEngine=idx===0?ex:ey;
 const next=planInitialInventoryJournal({original:winner,headRow:actual,state:p.next}),event=journalEventTarget(tenant,outletId,sessionId,winner.request.command.requestId);
 const [committed,eventRow]=await read(f,[headTarget,event]);assert.deepEqual(committed,head(next));assert.deepEqual(eventRow.record,next.event);assert.equal((await invoke(winningEngine,winner)).replayed,true);
 const z=add('rollback',committed,'e2'),ez=engine(f,z,committed,next.next,{fence:false});assert.notEqual((await invoke(ez,z)).state,'verified');
 assert.deepEqual((await read(f,[headTarget]))[0],committed);assert.equal((await f.counts()).commands,2);assert.equal((await f.typedCounts()).typed_domain,3);
 const [createdEvent]=await read(f,[journalEventTarget(tenant,outletId,sessionId,o.request.command.requestId)]);
 assert.deepEqual(restoreInitialInventoryJournal({headRow:committed,events:[createdEvent.record,eventRow.record],maxEvents:2}),next.next);
 const cp=createInitialInventoryCheckpoint({committedHead:actual,state:p.next,maxRecords:100});
 assert.deepEqual(restoreInitialInventoryCheckpoint({checkpoint:cp,checkpointHead:actual,currentHead:committed,events:[eventRow.record],maxEvents:1,maxRecords:100}),next.next);
}));

test('F06 PG immutable typed parts staged and read back before manifest publication; suffix verifies',()=>withDisposableCorePg(async f=>{
 const o=original(req('create','create',{}),null,'e1'),p=planInitialInventoryJournal({original:o,headRow:null,state:null});
 assert.equal((await invoke(engine(f,o,null,null),o)).state,'verified');
 const [anchor]=await read(f,[headTarget]);assert.deepEqual(anchor,head(p));
 const limits={partBytes:256,maxParts:32,maxBytes:8192,maxRecords:100},packed=planInitialInventoryCheckpointParts({committedHead:anchor,state:p.next,...limits});
 const readTyped=async target=>{const [r]=await read(f,[target]);return r?{target,...r}:null};
 const stage=async r=>f.transaction(async tx=>{assert.equal(await tx.lockDomain(r.target),null);assert.equal(await tx.insertDomain({...r.target,record:r.record}),1)},{targets:[r.target]});
 // Test-only typed persistence. Actual service authorization and retention remain separate.
 for(const part of packed.parts.slice(0,-1))await stage(part);
 assert.equal(await readTyped(packed.manifest.target),null);
 assert.throws(()=>verifyInitialInventoryCheckpointParts({...packed,checkpointHead:anchor,...limits,parts:packed.parts.slice(0,-1)}));
 await stage(packed.parts.at(-1));const parts=await Promise.all(packed.parts.map(p=>readTyped(p.target)));
 assert.deepEqual(verifyInitialInventoryCheckpointParts({...packed,checkpointHead:anchor,...limits,parts}).state,p.next);
 await stage(packed.manifest);await assert.rejects(stage(packed.parts[0]));
 const x=add('suffix',anchor,'e2'),q=planInitialInventoryJournal({original:x,headRow:anchor,state:p.next});assert.equal((await invoke(engine(f,x,anchor,p.next),x)).state,'verified');
 const [current,event]=await read(f,[headTarget,journalEventTarget(tenant,outletId,sessionId,x.request.command.requestId)]);
 const stored={manifest:await readTyped(packed.manifest.target),parts:await Promise.all(packed.parts.map(p=>readTyped(p.target))),checkpointHead:anchor,currentHead:current,events:[event.record],maxEvents:1,...limits};
 assert.deepEqual(restoreInitialInventoryCheckpointParts(stored),q.next);
 const tampered=structuredClone(stored);tampered.parts[0].record.base64='A'+tampered.parts[0].record.base64.slice(1);assert.throws(()=>restoreInitialInventoryCheckpointParts(tampered));
}));
test('F06 existing M10 authorization denies readback after durable commit; no repeated write',()=>withDisposableCorePg(async f=>{
 const o=original(req('create','create',{}),null,'e1'),a=engine(f,o,null,null,{denyRead:true});
 assert.deepEqual(await invoke(a,o),{state:'undisclosed',retryAllowed:false});assert.equal((await f.counts()).commands,1);assert.equal((await f.typedCounts()).typed_domain,2);
 assert.deepEqual(await invoke(a,o),{state:'undisclosed',retryAllowed:false});assert.equal((await f.counts()).commands,1);
}));
test('F06 actual committed acknowledgement loss reconciles original exact receipt without replay effect',()=>withDisposableCorePg(async f=>{
 const o=original(req('create','create',{}),null,'e1'),a=engine(f,o,null,null,{loseAcknowledgement:true});
 const r=await invoke(a,o);assert.deepEqual(r,{state:'verified',retryAllowed:false,replayed:true,result:{}});
 assert.equal((await f.counts()).commands,1);assert.equal((await f.typedCounts()).typed_domain,2);
}));


import {createInventoryJournalWriterAdapter,createInventoryJournalReadback} from '../services/lightspeed/inventoryJournalPorts.mjs';
import {createSharedWriter} from '../services/lightspeed/sharedWriter.mjs';
test('R4 two independently scoped workstations use one shared writer and committed journal reopen port',()=>withDisposableCorePg(async f=>{
 const pc1={id:'e1'},pc2={id:'e2'},staged=new Map(),events=[],engines=new Map();
 const authorize=q=>q.context===pc1||q.context===pc2;
 const actor=q=>({type:'employee',realm:'employee',id:q.id,tenant,delegation:{kind:'none'}});
 let canRead=true,withdrawAfter=false;
 const adapter=createInventoryJournalWriterAdapter({tenant,resolveActor:actor,authorize,readStaged:q=>{const x=staged.get(q.requestId);return x?.actorId===q.actor.id?x.request:null},createJournalForRequest:q=>engines.get(q.requestId)});
 const writer=createSharedWriter({enabled:true,adapters:{inventory:adapter},authorize});
 const stage=(o,prior,state)=>{staged.set(o.request.command.requestId,o);engines.set(o.request.command.requestId,engine(f,o,prior,state));};
 const execute=(o,context)=>writer.execute({context,domain:'inventory',requestId:o.request.command.requestId});
 // Staged keys have the writer's existing >=8 character constraint.
 const create=original(req('create-session','create',{}),null,'e1'),p=planInitialInventoryJournal({original:create,headRow:null,state:null});stage(create,null,null);
 assert.equal((await execute(create,pc1)).state,'verified');events.push(journalEventTarget(tenant,outletId,sessionId,create.request.command.requestId));
 let committed=(await read(f,[headTarget]))[0];
 const x=add('scan-pc1',committed,'e1'),px=planInitialInventoryJournal({original:x,headRow:committed,state:p.next});stage(x,committed,p.next);assert.equal((await execute(x,pc1)).state,'verified');events.push(journalEventTarget(tenant,outletId,sessionId,x.request.command.requestId));
 committed=(await read(f,[headTarget]))[0];const y=add('scan-pc2',committed,'e2'),py=planInitialInventoryJournal({original:y,headRow:committed,state:px.next});stage(y,committed,px.next);
 assert.equal((await execute(y,pc2)).state,'verified');events.push(journalEventTarget(tenant,outletId,sessionId,y.request.command.requestId));
 const readPort=()=>createInventoryJournalReadback({tenant,resolveActor:actor,authorize:q=>authorize(q)&&canRead,readCommitted:async q=>{
  const [headRow,...rows]=await read(f,[headTarget,...events]);return {verified:true,complete:rows.every(Boolean),target:q.target,headRow,events:rows.map(r=>r.record),checkpoint:null};
 },readCurrentHead:async()=>withdrawAfter?{revision:999,record:{}}:(await read(f,[headTarget]))[0],journalHeadTarget,restoreInitialInventoryJournal,restoreInitialInventoryCheckpointParts,project:({state})=>({entries:state.entries.map(e=>e.entryId),state:state.state})});
 const q={context:pc2,outletId,sessionId};const reopened=await readPort()(q);assert.equal(reopened.state,'verified');assert.equal(reopened.revision,py.head.revision);assert.equal(reopened.result.entries.length,2);
 assert.deepEqual(await readPort()({...q,context:pc1}),reopened); // fresh reader, same durable head
 canRead=false;assert.equal((await readPort()(q)).state,'undisclosed');canRead=true;withdrawAfter=true;assert.equal((await readPort()(q)).state,'undisclosed');
 assert.equal((await f.counts()).commands,3);
}));
