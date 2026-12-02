// Actual owner Security writer binding. Callable on a trusted private server
// only; no HTTP route, fixture fallback, credential discovery or permission issue.
import {fingerprintLightspeedPayload as hash} from './idempotency.js';
import {createSharedWriter} from './sharedWriter.mjs';
import {createCatalogVendorCallbacks} from './sharedCatalogWriter.mjs';
import {createCatalogRestorationReader} from './catalogRestorationReader.mjs';
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const denied=()=>({state:'undisclosed',retryAllowed:false});
export function createAuthorizedCatalogWriter({enabled=false,environment='test',tenant,session,resolveTool,bindHcSharedWriterAuthority,deriveIntent,createCatalogAdapter,createCatalogRestorationReaderM12,readOriginal,readFresh,readReviewedUsage,readBatch,verifyEvidence,readGrant,confirmProviderBinding,store,vendor,clock=Date.now}={}){
 if(environment!=='test'||typeof enabled!=='boolean')throw TypeError('Isolated development only');
 if(!enabled)return async()=>denied();
 if(!tenant||typeof session?.beginRequest!=='function'||![resolveTool,bindHcSharedWriterAuthority,deriveIntent,createCatalogAdapter,createCatalogRestorationReaderM12,readOriginal,readFresh,readReviewedUsage,readBatch,verifyEvidence,readGrant,confirmProviderBinding,clock].every(f=>typeof f==='function')||!['reserve','beginDispatch','lookup','mark','appendAudit','recordAcknowledgement'].every(k=>typeof store?.[k]==='function')||!vendor||Object.hasOwn(vendor,'confirmDispatch')||Object.hasOwn(vendor,'confirmInspection')||Object.hasOwn(vendor,'recordAcknowledgement'))throw TypeError('Exact reviewed owner adapters required');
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
   const callbacks=createCatalogVendorCallbacks({...connectionOptions,enabled:true,environment:'test',confirmDispatch:authority.confirmDispatch,confirmInspection:authority.confirmInspection,recordAcknowledgement:store.recordAcknowledgement.bind(store)});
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
