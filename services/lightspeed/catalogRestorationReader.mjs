// Catalog-owned reversal proof + existing M8 persistence binding. Server-only.
// No new policy, approval, receipt issuer, direct mutation or independent inspector.
import {fingerprintLightspeedPayload as hash} from './idempotency.js';
import {deriveCatalogIntentM12} from './productCatalogAdapterM12.js';
import {createAuthorizationM8} from './authorizationM8.js';
const same=(a,b)=>hash(a)===hash(b);
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
export function createCatalogRestorationReader({tenant,resolveActor,readOriginal,readFresh,authorizeInspection,authorizationOptions,store,deriveCatalogRestorationProofM12,confirmProviderBinding}={}){
 if(!tenant||![resolveActor,readOriginal,readFresh,authorizeInspection,deriveCatalogRestorationProofM12,confirmProviderBinding].every(f=>typeof f==='function')||typeof store?.lookup!=='function'||!authorizationOptions)throw TypeError('Exact existing owner contracts required');
 return async({context,domain,requestId,originalRequestId}={})=>{
  try{
   if(domain!=='catalog'||requestId===originalRequestId)return null;
   const actor=await resolveActor(context);if(actor?.tenant!==tenant||actor.realm!=='employee')return null;
   const q={context,domain,requestId,originalRequestId,actor};
   if(await authorizeInspection({...q,stage:'before'})!==true)return null;
   const original=structuredClone(await readOriginal({tenant,key:originalRequestId,actor})),restoration=structuredClone(await readOriginal({tenant,key:requestId,actor}));
   if(![original,restoration].every(r=>exact(r,['request','evidence','approval','actor'])&&same(r.actor,actor))||original.request.requestId!==originalRequestId||restoration.request.requestId!==requestId)return null;
   const a=deriveCatalogIntentM12({tenant,actor,request:original.request,evidence:original.evidence}),b=deriveCatalogIntentM12({tenant,actor,request:restoration.request,evidence:restoration.evidence});
   const fresh=deriveCatalogIntentM12({tenant,actor,request:restoration.request,evidence:await readFresh({tenant,key:requestId,target:b.execution.target,actor})});
   // M8 deliberately uses a different persisted digest than the raw execution.
   // Reuse its existing scope binder; never query by key alone or compare the wrong digest.
   const authorization=createAuthorizationM8({...authorizationOptions,deriveScope:async()=>a.facts});
   const executionDigest=hash(a.execution),approvalDigest=hash(original.approval);
   const bound=await authorization.bindScope({command:a.execution,digest:executionDigest,approval:original.approval,reads:a.readEffects,inspects:a.inspectEffects});
   const meta={tenant,key:originalRequestId,digest:bound.persistenceDigest,approvalDigest};
   const row=await store.lookup(meta);
   if(row?.state!=='verified'||row.digest!==meta.digest||row.approvalDigest!==approvalDigest||row.eventId!==row.receipt?.eventId)return null;
   // Normalize only after exact independently bound lookup. Catalog's owner
   // proof expects the original M7 execution digest, not M8's ledger digest.
   const committed={tenant,key:originalRequestId,digest:executionDigest,approvalDigest,state:row.state,eventId:row.eventId,receipt:structuredClone(row.receipt)};
   const proof=deriveCatalogRestorationProofM12({original:a,originalApproval:original.approval,committed,restoration:b,restorationApproval:restoration.approval,fresh});
   if(!proof||await confirmProviderBinding({original:a,restoration:b,fresh,committed,actor})!==true)return null;
   if(!same(row,await store.lookup(meta))||await authorizeInspection({...q,stage:'disclose',originalDigest:executionDigest,restorationDigest:hash(b.execution)})!==true)return null;
   return proof;
  }catch{return null}
 };
}
