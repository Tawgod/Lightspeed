// Actual owner Security writer binding. Callable on a trusted private server
// only; no HTTP route, fixture fallback, credential discovery or permission issue.
import {fingerprintLightspeedPayload as hash} from './idempotency.js';
import {createSharedWriter} from './sharedWriter.mjs';
import {createCatalogVendorCallbacks} from './sharedCatalogWriter.mjs';
import {createCatalogRestorationReader} from './catalogRestorationReader.mjs';
import {createAuthorizationM8} from './authorizationM8.js';
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const denied=()=>({state:'undisclosed',retryAllowed:false});
export function createAuthorizedCatalogWriter({enabled=false,environment='test',tenant,session,resolveTool,bindHcSharedWriterAuthority,deriveIntent,createCatalogAdapter,createCatalogRestorationReaderM12,readOriginal,readFresh,readReviewedUsage,readBatch,verifyEvidence,readGrant,confirmProviderBinding,store,vendor,clock=Date.now}={}){
 if(environment!=='test'||typeof enabled!=='boolean')throw TypeError('Isolated development only');
 if(!enabled)return async()=>denied();
 if(!tenant||typeof session?.beginRequest!=='function'||![resolveTool,bindHcSharedWriterAuthority,deriveIntent,createCatalogAdapter,createCatalogRestorationReaderM12,readOriginal,readFresh,readReviewedUsage,readBatch,verifyEvidence,readGrant,confirmProviderBinding,clock].every(f=>typeof f==='function')||!['reserve','beginDispatch','lookup','mark','appendAudit','recordBoundAcknowledgement','readBoundAcknowledgement'].every(k=>typeof store?.[k]==='function')||!vendor||Object.hasOwn(vendor,'confirmDispatch')||Object.hasOwn(vendor,'confirmInspection')||Object.hasOwn(vendor,'recordAcknowledgement'))throw TypeError('Exact reviewed owner adapters required');
 async function readIntent({actor,scope,tool,requestId}){
  if(scope.tenant!==tenant||actor.tenant!==tenant||tool!=='products')return null;
  const a={realm:actor.realm,id:actor.id,tenant};
  const o=await readOriginal({tenant,key:requestId,actor:a});
  const u=await readReviewedUsage({actor,scope,tool,requestId});
  if(!exact(u,['usage','batchId','originalRequestId'])||!o||o.request.requestId!==requestId||hash(o.actor)!==hash(a))return null;
  const d=deriveIntent({tenant,actor:a,request:o.request,evidence:o.evidence});
  return {requestId,...u,actor,evidenceRef:d.facts.evidenceRef,executionDigest:hash(d.execution),approval:o.approval,executionEffects:d.facts.executionEffects,readEffects:d.facts.readEffects,inspectEffects:d.facts.inspectEffects};
 }
 return async({request,token,invocation}={})=>{
  try{
   const call=structuredClone(invocation);
   if(!exact(call,['mode','requestId','batchId','originalRequestId']))return denied();
   let authority=null;
   const readRestoration=async({context,domain,requestId,originalRequestId,authorizeInspection,resolveActor})=>{
    // Security invokes this during binding, before returning its bound ports.
    // The owner's inspection capability is explicit and scoped to this proof.
    // The decision contract is provided by the host's exact Security module.
    const r=createCatalogRestorationReader({tenant,resolveActor,readOriginal,readFresh,authorizeInspection,authorizationOptions:{security:vendor.securityContract,clock,readPolicyVersion:async()=>null,decide:async()=>({allowed:false})},store,createCatalogRestorationReaderM12,confirmProviderBinding,deriveIntent});
    return r({context,domain,requestId,originalRequestId});
   };
   authority=await bindHcSharedWriterAuthority({enabled:true,environment:'test',session,request,token,invocation:call,resolveTool,fingerprint:hash,readIntent,readBatch,readRestoration,verifyEvidence,readGrant,clock});
   if(!authority)return denied();
   if(authority.security!==vendor.securityContract)return denied();
   const {securityContract,...connectionOptions}=vendor;
   // Reuse M8's exact scope binding, not the raw execution digest. Capture
   // immutable metadata before sending; no post-send authority lookup is
   // required merely to durably record an acknowledgement of a sent effect.
   const pending=new Map();
   const bindAcknowledgement=async q=>{
    const command=q.command,actor=command.actor;
    if(command.tenant!==tenant||actor?.tenant!==tenant||actor.realm!=='employee'||hash(command)!==q.digest)return null;
    const original=await readOriginal({tenant,key:command.key,actor});
    if(!original||hash(original.actor)!==hash(actor)||original.request.requestId!==command.key||original.approval.executionDigest!==q.digest)return null;
    const d=deriveIntent({tenant,actor,request:original.request,evidence:original.evidence});
    if(hash(d.execution)!==q.digest)return null;
    const auth=createAuthorizationM8({security:authority.security,clock,decide:authority.decide,readPolicyVersion:authority.readPolicyVersion,deriveScope:async()=>d.facts});
    const bound=await auth.bindScope({command,digest:q.digest,approval:original.approval,reads:d.readEffects,inspects:d.inspectEffects});
    return {persistenceDigest:bound.persistenceDigest,approvalDigest:hash(original.approval)};
   };
   const callbacks=createCatalogVendorCallbacks({...connectionOptions,enabled:true,environment:'test',
    confirmDispatch:async q=>{
     const b=await bindAcknowledgement(q);
     if(!b||pending.has(q.eventId)||await authority.confirmDispatch(q)!==true)return false;
     pending.set(q.eventId,{binding:b,digest:q.digest,planDigest:q.planDigest});return true;
    },
    recordAcknowledgement:async q=>{
     const p=pending.get(q.eventId);
     if(!p||p.digest!==q.digest||p.planDigest!==q.planDigest)return false;
     return store.recordBoundAcknowledgement({...q,...p.binding});
    },
    readInspectionTarget:async q=>{
     const b=await bindAcknowledgement(q);if(!b)return null;
     const receipt=await store.readBoundAcknowledgement({...q,...b});
     if(!receipt||!['absent','acknowledged'].includes(receipt.state))return null;
     const target=await connectionOptions.readInspectionTarget(q);
     return receipt.state==='acknowledged'&&target?.providerId!==receipt.acknowledgement.providerId?null:target;
    },
    confirmInspection:authority.confirmInspection});
   const adapter=createCatalogAdapter({tenant,resolveActor:authority.resolveActor,readOriginal,readFresh,authorizationOptions:{security:authority.security,decide:authority.decide,readPolicyVersion:authority.readPolicyVersion,clock},store,...callbacks,clock});
   const writer=createSharedWriter({enabled:true,adapters:{catalog:adapter},authorize:authority.authorize,readBatch:authority.readBatch,readRestoration:authority.readRestoration});
   const input={context:authority.context,domain:'catalog'};
   switch(call.mode){
    case 'execute':return await writer.execute({...input,requestId:call.requestId});
    case 'reconcile':return await writer.reconcile({...input,requestId:call.requestId});
    case 'bulk':return await writer.bulk({...input,batchId:call.batchId});
    case 'restore':return await writer.restore({...input,requestId:call.requestId,originalRequestId:call.originalRequestId});
    default:return denied();
   }
  }catch{return {state:'unknown',retryAllowed:false}}
 };
}
