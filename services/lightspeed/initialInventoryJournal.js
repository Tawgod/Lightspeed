// Inventory-owned append-only count journal; existing Core M10 owns transactions and authorization.
import {fingerprintLightspeedPayload as hash} from './idempotency.js';
import {VERSION as COUNT_VERSION,createSession,transition} from './initialInventoryCount.js';
export const VERSION='HC-INITIAL-JOURNAL/0.1';
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const id=v=>typeof v==='string'&&v.length>0&&v.length<=512&&v.trim()===v&&!/[\u0000-\u001f\u007f]/u.test(v);
const time=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const need=(v,code='JOURNAL_ADMISSION')=>{if(!v)throw Object.assign(Error(code),{code});};
const copy=structuredClone;
const target=(kind,...parts)=>({type:'inventory.initial-journal-'+kind,id:hash(parts)});
const fold=(xs,fn=hash)=>xs.reduce((d,x)=>hash([d,fn(x)]),hash([]));
const scopeOf=o=>[o.tenant,o.request.outletId,o.request.sessionId];
export const journalHeadTarget=(tenant,outletId,sessionId)=>target('head',tenant,outletId,sessionId);
export const journalEventTarget=(tenant,outletId,sessionId,requestId)=>target('event',tenant,outletId,sessionId,requestId);
// Fingerprint every retained record, including removed entries and all audit/receipt history.
// This removes the whole-record hash limit, not the cost of full in-memory materialization.
export function journalStateDigest(state){
 need(exact(state,['version','tenant','sessionId','outletId','revision','state','openedBy','openedAt','entries','imports','receipts','audit','finalization']));
 const {entries,imports,receipts,audit,finalization,...meta}=state;
 need([entries,imports,receipts,audit].every(Array.isArray));
 const entry=e=>{const {corrections,...rest}=e;need(Array.isArray(corrections));return hash([hash(rest),fold(corrections)]);};
 let final=null;
 if(finalization!==null){const {manifest,...f}=finalization,{items,...m}=manifest;need(Array.isArray(items));final=hash([hash(f),hash(m),fold(items)]);}
 return hash([VERSION,hash(meta),fold(entries,entry),fold(imports),fold(receipts),fold(audit),final]);
}
function validateOriginal(o){
 need(exact(o,['tenant','actorId','request','at','expectedRevision','headDigest','trusted','approvalRef'])&&id(o.tenant)&&id(o.actorId)&&id(o.approvalRef)&&time(o.at)&&digest(o.headDigest));
 const r=o.request,c=r?.command;
 need(exact(r,['sessionId','outletId','command'])&&id(r.sessionId)&&id(r.outletId)&&exact(c,['requestId','type','data'])&&id(c.requestId)&&['create','add','import','correct','finalize'].includes(c.type));
 need(o.trusted&&typeof o.trusted==='object'&&!Array.isArray(o.trusted)&&Object.keys(o.trusted).every(k=>['catalogScope','sourceId','sourceKind','resolution','lookupBinding','fileDigest','resolutions','lookupBindings'].includes(k)));
 if(c.type==='create')need(o.expectedRevision===null&&o.headDigest===hash(null)&&exact(c.data,[])&&exact(o.trusted,[]));
 else need(Number.isSafeInteger(o.expectedRevision)&&o.expectedRevision>0);
 if(o.trusted.catalogScope!=null)need(o.trusted.catalogScope.tenant===o.tenant&&o.trusted.catalogScope.location===r.outletId&&o.trusted.catalogScope.environment==='test');
 hash(o); // Existing per-operation safety bounds remain in effect.
 return o;
}
export function journalOperationKey(tenant,request){return hash([tenant,request.outletId,request.sessionId,request.command.requestId]);}
function importFingerprint(state,batch){
 const ids=new Set(batch.entryIds),rows=state.entries.filter(e=>ids.has(e.entryId));
 need(rows.length===ids.size&&ids.size===batch.entryIds.length,'IMPORT_HISTORY');
 return hash(rows.map(e=>hash([e.original.identifier,e.original.selection,e.original.quantity])).sort());
}
export function planInitialInventoryJournal({original,headRow,state,eventRow=null}){
 const o=validateOriginal(original),[tenant,outletId,sessionId]=scopeOf(o),c=o.request.command;
 const headTarget=journalHeadTarget(tenant,outletId,sessionId),eventTarget=journalEventTarget(tenant,outletId,sessionId,c.requestId);
 need(eventRow===null,'CORE_RECEIPT_REQUIRED');
 need((headRow?.revision??null)===o.expectedRevision&&hash(headRow?.record??null)===o.headDigest,'JOURNAL_REVISION_CONFLICT');
 let next;
 if(c.type==='create'){
  need(headRow===null&&state===null,'JOURNAL_EXISTS');
  next=createSession({tenant,outletId,sessionId,actorId:o.actorId,at:o.at});
 }else{
  const h=headRow.record;
  need(h.version===VERSION&&h.tenant===tenant&&h.outletId===outletId&&h.sessionId===sessionId&&h.countVersion===COUNT_VERSION&&h.revision===headRow.revision&&digest(h.eventDigest)&&digest(h.stateDigest),'JOURNAL_SCOPE');
  need(state?.version===COUNT_VERSION&&state.tenant===tenant&&state.outletId===outletId&&state.sessionId===sessionId&&state.revision+1===h.revision&&state.state===h.state&&journalStateDigest(state)===h.stateDigest,'JOURNAL_STATE_MISMATCH');
  need(o.at>=h.lastAt,'NONMONOTONIC_AUDIT');
  const result=transition(state,c,{...o.trusted,tenant,outletId,sessionId,actorId:o.actorId,at:o.at});
  need(!result.replayed,'CORE_RECEIPT_REQUIRED');next=result.state;
  if(c.type==='import'){
   const b=next.imports.at(-1),d=importFingerprint(next,b);
   need(!state.imports.some(x=>x.sourceId===b.sourceId&&importFingerprint(state,x)===d),'DUPLICATE_IMPORT');
  }
 }
 const revision=next.revision+1,stateDigest=journalStateDigest(next);
 const event={version:VERSION,revision,previousEventDigest:headRow?.record.eventDigest??null,original:copy(o),stateDigest};
 const eventDigest=hash(event); // A single oversized command still fails closed; never split a batch implicitly.
 const head={version:VERSION,countVersion:COUNT_VERSION,tenant,outletId,sessionId,revision,eventDigest,stateDigest,state:next.state,lastAt:o.at};
 const receipt={id:c.requestId,revision,outcome:next.state};
 return {headTarget,eventTarget,expectedRevision:o.expectedRevision,head,event,receipt,next};
}
// Called only from Core's apply callback after declared typed targets were locked and verified.
export async function applyInitialInventoryJournalPlan(tx,p){
 await tx.insertDomain({...p.eventTarget,record:p.event});
 if(p.expectedRevision===null)await tx.insertDomain({...p.headTarget,record:p.head});
 else await tx.replaceDomain({...p.headTarget,expectedRevision:p.expectedRevision,record:p.head});
 return copy(p.receipt);
}
// Recovery verifies the complete ordered history against the durable head. No provider/auth calls,
// no replayed writes. Host supplies a bounded trusted stream/page collection and read authority.
export function restoreInitialInventoryJournal({headRow,events,maxEvents}){
 need(Number.isSafeInteger(maxEvents)&&maxEvents>0&&Array.isArray(events)&&events.length>0&&events.length<=maxEvents,'JOURNAL_RECOVERY_LIMIT');
 let head=null,state=null;const seen=new Set();
 for(const e of events){
  const p=planInitialInventoryJournal({original:e.original,headRow:head,state});
  need(!seen.has(p.eventTarget.id)&&hash(e)===hash(p.event),'JOURNAL_CHAIN_MISMATCH');seen.add(p.eventTarget.id);
  head={revision:p.head.revision,record:p.head};state=p.next;
 }
 need(hash(head)===hash(headRow),'JOURNAL_HEAD_MISMATCH');return state;
}
// M10 composition stays test-only. No new generic store, evaluator, approval or session issuer.
export function createInitialInventoryJournal({tenant,resolveActor,loadOriginal,loadSnapshot,loadApproval,resolveEffects,authorizationOptions,transaction,auditDenied,inspectCommitted,verifyAdmission,fence}={}){
 need(id(tenant)&&[resolveActor,loadOriginal,loadSnapshot,loadApproval,resolveEffects,transaction,auditDenied,inspectCommitted,verifyAdmission,fence].every(f=>typeof f==='function')&&typeof authorizationOptions?.deriveScope==='function');
 return Object.freeze({async run({context,request}={}){
  let prepared=null;
  try{
   const [{createLocalDomainAdapterM10},{prepareExecutionM7}]=await Promise.all([import('./domainAdapterM10.js'),import('./localTransactionM7.js')]);
   const adapter=createLocalDomainAdapterM10({tenant,resolveActor,authorizationOptions,auditDenied,inspectCommitted,
    resolvePrepared:async({context,request,actor})=>{
     const key=journalOperationKey(tenant,request),o=copy(validateOriginal(await loadOriginal({context,request,actor,key})));
     need(o.tenant===tenant&&o.actorId===actor.id&&hash(o.request)===hash(request));
     const head=journalHeadTarget(...scopeOf(o)),event=journalEventTarget(...scopeOf(o),request.command.requestId);
     const mapping=copy(await resolveEffects({actor,request,head,event}));
     need(exact(mapping,['effects','readEffects','reconcileEffects'])&&Object.values(mapping).every(es=>Array.isArray(es)&&es.length>0&&es.every(e=>[hash(head),hash(event)].includes(hash(e.target))&&e.location===request.outletId)));
     need([head,event].every(t=>mapping.effects.some(e=>hash(e.target)===hash(t))));
     const execution=prepareExecutionM7({tenant,scope:'test.inventory.initial-journal',key,actor,targets:[head,event],effects:mapping.effects,expectedRevisions:[{target:head,revision:o.expectedRevision},{target:event,revision:null}],payload:o});
     const approval=await loadApproval({context,actor,key,digest:hash(execution)});need(approval?.reference===o.approvalRef);
     return {execution,approval,readEffects:mapping.readEffects,reconcileEffects:mapping.reconcileEffects};
    },
    verifyExecution:async({command,evidence})=>{
     try{
      const o=command.payload,head=journalHeadTarget(...scopeOf(o)),event=journalEventTarget(...scopeOf(o),o.request.command.requestId);
      need(evidence.length===2&&evidence.some(x=>hash(x.target)===hash(head))&&evidence.some(x=>hash(x.target)===hash(event)));
      const headRow=evidence.find(x=>hash(x.target)===hash(head)).row,eventRow=evidence.find(x=>hash(x.target)===hash(event)).row;
      const state=headRow===null?null:await loadSnapshot({headRow:copy(headRow),target:head});
      const plan=planInitialInventoryJournal({original:o,headRow,eventRow,state});
      need(await verifyAdmission({command,evidence})===true);prepared={command,plan};return true;
     }catch{return false;}
    },
    apply:async(tx,command)=>{need(prepared&&hash(prepared.command)===hash(command));return applyInitialInventoryJournalPlan(tx,prepared.plan);},
    transaction:(work,options)=>transaction(async tx=>{const result=await work(tx);if(prepared)need(await fence({tx,command:prepared.command})===true,'ADMISSION_FENCE');return result;},options),
    // Existing M8 deliberately refuses nonempty multi-target receipt projections.
    receiptSchema:{version:'inventory.initial-journal.receipt',fields:['id','revision','outcome']},projectResult:()=>({})
   });
   return await adapter.run({context,request});
  }catch{return Object.freeze({state:'undisclosed',retryAllowed:false});}
 }});
}
