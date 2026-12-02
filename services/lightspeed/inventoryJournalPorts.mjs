// R4 staged-key consumer and read-only committed journal recovery. Reuses the
// Inventory owner's reducer/journal/checkpoint, never writes stock or owns a DB.
import {fingerprintLightspeedPayload as hash} from './idempotency.js';
const copy=x=>{hash(x);return structuredClone(x)};
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(x);
const denied=()=>({state:'undisclosed',retryAllowed:false});
export function createInventoryJournalWriterAdapter({tenant,resolveActor,readStaged,createJournalForRequest,authorize}={}){
 if(!id(tenant)||![resolveActor,readStaged,createJournalForRequest,authorize].every(f=>typeof f==='function'))throw TypeError('Existing journal and stage admission required');
 return Object.freeze({async run({context,request}={}){
  try{
   if(!exact(request,['requestId'])||!id(request.requestId))return denied();
   const actor=await resolveActor(context);if(actor?.realm!=='employee'||actor.tenant!==tenant)return denied();
   const q={context,tenant,actor,requestId:request.requestId};
   if(await authorize({...q,stage:'before'})!==true)return denied();
   const staged=copy(await readStaged(q));
   if(!exact(staged,['sessionId','outletId','command'])||!id(staged.sessionId)||!id(staged.outletId)||staged.command?.requestId!==request.requestId)return denied();
   const digest=hash(staged);
   if(await authorize({...q,stage:'dispatch',staged:copy(staged),digest})!==true||hash(await readStaged(q))!==digest)return denied();
   const journal=await createJournalForRequest({...q,staged:copy(staged)});
   if(typeof journal?.run!=='function')return denied();
   // Each request constructs an owner journal; no shared mutable prepared state.
   const result=await journal.run({context,request:staged});
   if(await authorize({...q,stage:'disclose',staged:copy(staged),digest})!==true)return denied();
   return result;
  }catch{return {state:'unknown',retryAllowed:false}}
 }});
}
// Load a complete committed head + history/checkpoint in a trusted read-only
// snapshot. The host's readers must independently admit scope/coverage and
// bound storage reads before materialization. No client-supplied history.
export function createInventoryJournalReadback({tenant,resolveActor,authorize,readCommitted,readCurrentHead,journalHeadTarget,restoreInitialInventoryJournal,restoreInitialInventoryCheckpointParts,project,maxEvents=5000,checkpointLimits}={}){
 if(!id(tenant)||![resolveActor,authorize,readCommitted,readCurrentHead,journalHeadTarget,restoreInitialInventoryJournal,restoreInitialInventoryCheckpointParts,project].every(f=>typeof f==='function')||!Number.isSafeInteger(maxEvents)||maxEvents<1||maxEvents>20000)throw TypeError('Exact journal readback dependencies required');
 return async({context,sessionId,outletId}={})=>{
  try{
   if(!id(sessionId)||!id(outletId))return denied();
   const actor=await resolveActor(context);if(actor?.realm!=='employee'||actor.tenant!==tenant)return denied();
   const target=journalHeadTarget(tenant,outletId,sessionId),q={context,tenant,actor,sessionId,outletId,target};
   if(await authorize({...q,stage:'before'})!==true)return denied();
   const bundle=await readCommitted(q);
   if(!bundle||bundle.verified!==true||bundle.complete!==true||hash(bundle.target)!==hash(target)||!Array.isArray(bundle.events)||bundle.events.length>maxEvents)return denied();
   const h=copy(bundle.headRow),r=h.record;
   if(r.tenant!==tenant||r.sessionId!==sessionId||r.outletId!==outletId||h.revision!==r.revision)return denied();
   const state=bundle.checkpoint===null?restoreInitialInventoryJournal({headRow:h,events:bundle.events,maxEvents}):restoreInitialInventoryCheckpointParts({...bundle.checkpoint,...checkpointLimits,currentHead:h,events:bundle.events,maxEvents});
   if(await authorize({...q,stage:'projection',revision:h.revision})!==true)return denied();
   const data=await project({actor,tenant,sessionId,outletId,state,revision:h.revision});
   // Projection is owner-controlled; verify current committed head after
   // asynchronous reconstruction/authorization, fail closed on concurrent edit.
   if(hash(await readCurrentHead(q))!==hash(h)||await authorize({...q,stage:'disclose',revision:h.revision})!==true||hash(await readCurrentHead(q))!==hash(h))return denied();
   return {state:'verified',retryAllowed:false,revision:h.revision,result:data};
  }catch{return denied()}
 };
}
