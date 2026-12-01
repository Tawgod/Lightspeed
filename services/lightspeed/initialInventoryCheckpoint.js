// Inventory-owned bounded suffix recovery. Storage, committed-head admission and read authority remain Core/host owned.
import {fingerprintLightspeedPayload as hash} from './idempotency.js';
import {VERSION as COUNT_VERSION} from './initialInventoryCount.js';
import {VERSION as JOURNAL_VERSION,journalStateDigest,planInitialInventoryJournal} from './initialInventoryJournal.js';
export const VERSION='HC-INITIAL-CHECKPOINT/0.1';
// Host must verify these actual source blobs before use; a string in a record is not executable attestation.
export const REDUCER=Object.freeze({count:'c0804db913288fc8712d0d6165ed86265ac4a80e',journal:'18b3f3c7030914e2a8122e88459200544d7be5c4'});
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const need=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const pos=v=>Number.isSafeInteger(v)&&v>0;
const identity=v=>typeof v==='string'&&v.length>0&&v.length<=512&&v.trim()===v&&!/[\u0000-\u001f\u007f]/.test(v);
const instant=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const copy=structuredClone;
function head(h){
 need(exact(h,['revision','record'])&&pos(h.revision),'CHECKPOINT_HEAD');
 const r=h.record;
 need(exact(r,['version','countVersion','tenant','outletId','sessionId','revision','eventDigest','stateDigest','state','lastAt'])&&r.version===JOURNAL_VERSION&&r.countVersion===COUNT_VERSION&&r.revision===h.revision&&[r.tenant,r.outletId,r.sessionId].every(identity)&&digest(r.eventDigest)&&digest(r.stateDigest)&&['open','finalized'].includes(r.state)&&instant(r.lastAt),'CHECKPOINT_HEAD');
 return r;
}
function bounded(state,maxRecords){
 need(pos(maxRecords)&&state&&[state.entries,state.imports,state.receipts,state.audit].every(Array.isArray),'CHECKPOINT_RECORD_LIMIT');
 let n=0;const add=v=>{n+=v;need(Number.isSafeInteger(n)&&n<=maxRecords,'CHECKPOINT_RECORD_LIMIT');};
 for(const a of [state.entries,state.imports,state.receipts,state.audit])add(a.length);
 for(const e of state.entries){need(Array.isArray(e?.corrections),'CHECKPOINT_RECORD_LIMIT');add(e.corrections.length);}
 if(state.finalization!==null){need(Array.isArray(state.finalization?.manifest?.items),'CHECKPOINT_RECORD_LIMIT');add(state.finalization.manifest.items.length);}
}
function validateState(h,state,maxRecords){
 const r=head(h);bounded(state,maxRecords);
 need(state.version===COUNT_VERSION&&state.tenant===r.tenant&&state.outletId===r.outletId&&state.sessionId===r.sessionId&&state.revision+1===h.revision&&state.state===r.state&&journalStateDigest(state)===r.stateDigest,'CHECKPOINT_STATE_MISMATCH');
}
// Only call with an independently admitted committed head, never a proposed write or browser snapshot.
export function createInitialInventoryCheckpoint({committedHead,state,maxRecords}={}){
 validateState(committedHead,state,maxRecords);
 return {version:VERSION,reducer:{...REDUCER},headDigest:hash(committedHead),state:copy(state)};
}
// checkpointHead and currentHead must be independently admitted committed rows of the same session.
// No provider calls, write replays, automatic fallback or implicit migration. Host bounds bytes/page reads separately.
export function restoreInitialInventoryCheckpoint({checkpoint,checkpointHead,currentHead,events,maxEvents,maxRecords}={}){
 const a=head(checkpointHead),z=head(currentHead);
 need(exact(checkpoint,['version','reducer','headDigest','state'])&&checkpoint.version===VERSION&&exact(checkpoint.reducer,['count','journal'])&&checkpoint.reducer.count===REDUCER.count&&checkpoint.reducer.journal===REDUCER.journal&&checkpoint.headDigest===hash(checkpointHead),'CHECKPOINT_ANCHOR');
 need(['tenant','outletId','sessionId'].every(k=>a[k]===z[k])&&currentHead.revision>=checkpointHead.revision,'CHECKPOINT_SCOPE');
 need(Number.isSafeInteger(maxEvents)&&maxEvents>=0&&Array.isArray(events)&&events.length<=maxEvents&&events.length===currentHead.revision-checkpointHead.revision,'CHECKPOINT_SUFFIX_LIMIT');
 validateState(checkpointHead,checkpoint.state,maxRecords);
 let prior=copy(checkpointHead),state=copy(checkpoint.state);const seen=new Set();
 for(const e of events){
  need(e?.revision===prior.revision+1&&e.previousEventDigest===prior.record.eventDigest,'CHECKPOINT_CHAIN');
  const p=planInitialInventoryJournal({original:e.original,headRow:prior,state});
  need(!seen.has(p.eventTarget.id)&&hash(e)===hash(p.event),'CHECKPOINT_CHAIN');seen.add(p.eventTarget.id);
  bounded(p.next,maxRecords);prior={revision:p.head.revision,record:p.head};state=p.next;
 }
 need(hash(prior)===hash(currentHead),'CHECKPOINT_HEAD_MISMATCH');
 validateState(currentHead,state,maxRecords);return state;
}
