// HC-INITIAL-SESSION/0.1: bounded isolated Core M10 composition, never a live endpoint.
import {fingerprintLightspeedPayload as hash} from './idempotency.js';
import {VERSION as COUNT_VERSION,createSession,transition} from './initialInventoryCount.js';
export const VERSION='HC-INITIAL-SESSION/0.1';
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const id=v=>typeof v==='string'&&v.length>0&&v.length<=512&&v.trim()===v&&!/[\u0000-\u001f\u007f]/u.test(v);
const time=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const need=(v,code='SESSION_ADMISSION')=>{if(!v)throw Object.assign(new Error(code),{code});};
const copy=v=>{hash(v);return structuredClone(v);};
const kinds=['create','add','import','correct','finalize'];
const receiptFields=['id','revision','outcome'];
export const initialSessionTarget=(tenant,outletId,sessionId)=>({type:'inventory.initial-session',id:hash([tenant,outletId,sessionId])});
function validateRequest(r){
 need(exact(r,['sessionId','outletId','command'])&&id(r.sessionId)&&id(r.outletId));
 const c=r.command;
 need(exact(c,['requestId','type','data'])&&id(c.requestId)&&kinds.includes(c.type));
 if(c.type==='create')need(exact(c.data,[]));
 hash(r);
}
export const initialSessionKey=(tenant,r)=>{validateRequest(r);return hash([tenant,r.outletId,r.sessionId,r.command.requestId]);};
// The immutable original comes from trusted admission, not the browser. This is not a new grant issuer.
export function admitInitialSessionOriginal({tenant,actor,request,original}){
 validateRequest(request);
 need(id(tenant)&&actor?.tenant===tenant&&actor.realm==='employee'&&id(actor.id));
 need(exact(original,['tenant','actorId','request','at','expectedRevision','recordDigest','trusted','approvalRef'])&&original.tenant===tenant&&original.actorId===actor.id&&hash(original.request)===hash(request)&&time(original.at)&&id(original.approvalRef));
 const {expectedRevision,recordDigest,trusted}=original;
 need((expectedRevision===null||Number.isSafeInteger(expectedRevision)&&expectedRevision>0)&&typeof recordDigest==='string'&&/^[a-f0-9]{64}$/.test(recordDigest));
 need(trusted&&typeof trusted==='object'&&!Array.isArray(trusted));
 const allowed=['catalogScope','sourceId','sourceKind','resolution','lookupBinding','fileDigest','resolutions','lookupBindings'];
 need(Object.keys(trusted).every(k=>allowed.includes(k)));
 if(request.command.type==='create')need(expectedRevision===null&&recordDigest===hash(null)&&exact(trusted,[]));
 else need(expectedRevision!==null);
 if(trusted.catalogScope!=null)need(trusted.catalogScope.tenant===tenant&&trusted.catalogScope.location===request.outletId&&trusted.catalogScope.environment==='test');
 return copy(original);
}
function sortedImportFingerprint(state,batch){
 const ids=new Set(batch.entryIds),rows=state.entries.filter(e=>ids.has(e.entryId));
 need(rows.length===ids.size&&ids.size===batch.entryIds.length,'IMPORT_HISTORY');
 return hash(rows.map(e=>hash([e.original.identifier,e.original.selection,e.original.quantity])).sort());
}
// Pure plan against the exact locked row. Row revision is storage revision = count revision + 1.
// Never put the entire old record in the prepared command; the Core lock still has a bounded hash budget.
export function planInitialInventorySession({tenant,actor,original,row}){
 const o=admitInitialSessionOriginal({tenant,actor,request:original.request,original});
 const r=o.request,c=r.command,target=initialSessionTarget(tenant,r.outletId,r.sessionId);
 need((row?.revision??null)===o.expectedRevision&&hash(row?.record??null)===o.recordDigest,'SESSION_REVISION_CONFLICT');
 let next;
 if(c.type==='create'){
  need(row===null,'SESSION_EXISTS');
  next=createSession({tenant,sessionId:r.sessionId,outletId:r.outletId,actorId:actor.id,at:o.at});
 }else{
  const s=row.record;
  need(s?.version===COUNT_VERSION&&s.tenant===tenant&&s.outletId===r.outletId&&s.sessionId===r.sessionId&&s.revision+1===row.revision,'SESSION_SCOPE');
  need(o.at>=(s.audit.at(-1)?.recordedAt??s.openedAt),'NONMONOTONIC_AUDIT');
  const result=transition(s,c,{...o.trusted,tenant,sessionId:r.sessionId,outletId:r.outletId,actorId:actor.id,at:o.at});
  // Exact successful replay is handled by Core's original command receipt, not a second domain write.
  need(!result.replayed,'CORE_RECEIPT_REQUIRED');
  next=result.state;
  if(c.type==='import'){
   const batch=next.imports.at(-1),digest=sortedImportFingerprint(next,batch);
   need(!s.imports.some(b=>b.sourceId===batch.sourceId&&sortedImportFingerprint(s,b)===digest),'DUPLICATE_IMPORT');
  }
 }
 const revision=next.revision+1;
 // Keep existing Core fingerprint safety limits; reject oversized states before a write.
 hash([{target,row:{revision,record:next}}]);
 return {target,expectedRevision:o.expectedRevision,record:next,receipt:{id:c.requestId,revision,outcome:next.state}};
}
export async function applyInitialSessionPlan(tx,p){
 if(p.expectedRevision===null)await tx.insertDomain({...p.target,record:p.record});
 else await tx.replaceDomain({...p.target,expectedRevision:p.expectedRevision,record:p.record});
 return p.receipt;
}
// All callbacks are server-owned. resolveEffects and authorizationOptions are allocated Security Operations/Core seams.
// verifyAdmission must independently check exact original Catalog/source evidence; fence must hold any required
// admitted revision/origin lock through the actual durable commit. Neither is supplied by the client.
export function createInitialInventorySession({tenant,resolveActor,loadOriginal,loadApproval,resolveEffects,authorizationOptions,transaction,auditDenied,inspectCommitted,verifyAdmission,fence}={}){
 need(id(tenant)&&[resolveActor,loadOriginal,loadApproval,resolveEffects,transaction,auditDenied,inspectCommitted,verifyAdmission,fence].every(f=>typeof f==='function')&&typeof authorizationOptions?.deriveScope==='function');
 return Object.freeze({async run({context,request}={}){
  const undisclosed=()=>Object.freeze({state:'undisclosed',retryAllowed:false});
  let prepared=null,fresh=false;
  try{
   const [{createLocalDomainAdapterM10},{prepareExecutionM7}]=await Promise.all([import('./domainAdapterM10.js'),import('./localTransactionM7.js')]);
   const adapter=createLocalDomainAdapterM10({tenant,resolveActor,authorizationOptions,auditDenied,inspectCommitted,
    resolvePrepared:async({context,request,actor})=>{
     const key=initialSessionKey(tenant,request),original=admitInitialSessionOriginal({tenant,actor,request,original:await loadOriginal({context,actor,request,key})});
     const target=initialSessionTarget(tenant,request.outletId,request.sessionId);
     const mapping=copy(await resolveEffects({actor,request,target}));
     need(exact(mapping,['effects','readEffects','reconcileEffects']));
     for(const es of Object.values(mapping))need(Array.isArray(es)&&es.length>0&&es.every(e=>hash(e.target)===hash(target)&&e.location===request.outletId));
     const execution=prepareExecutionM7({tenant,scope:'test.inventory.initial-session',key,actor,targets:[target],effects:mapping.effects,expectedRevisions:[{target,revision:original.expectedRevision}],payload:original});
     const approval=await loadApproval({context,actor,key,digest:hash(execution)});
     need(approval?.reference===original.approvalRef);
     return {execution,approval,readEffects:mapping.readEffects,reconcileEffects:mapping.reconcileEffects};
    },
    verifyExecution:async({command,evidence})=>{
     try{
      need(evidence.length===1&&hash(evidence[0].target)===hash(command.targets[0]));
      const p=planInitialInventorySession({tenant,actor:command.actor,original:command.payload,row:evidence[0].row});
      need(await verifyAdmission({command,evidence})===true);
      prepared={command,plan:p};fresh=true;return true;
     }catch{return false;}
    },
    apply:async(tx,command)=>{
     need(prepared&&hash(prepared.command)===hash(command));
     return applyInitialSessionPlan(tx,prepared.plan);
    },
    transaction:(work,options)=>transaction(async tx=>{
     const result=await work(tx);
     // Core has completed its precommit authorization check; the server-owned fence runs before commit.
     // A replay does not acquire a new source fence or repeat a business mutation.
     if(fresh)need(await fence({tx,command:prepared.command})===true,'ADMISSION_FENCE');
     return result;
    },options),
    receiptSchema:{version:'inventory.initial-session.receipt',fields:receiptFields},
    projectResult:(receipt,{readEffects})=>Object.fromEntries(receiptFields.filter(k=>readEffects.some(e=>e.fields.includes(k))).map(k=>[k,receipt[k]]))
   });
   return await adapter.run({context,request});
  }catch{return undisclosed();}
 }});
}
