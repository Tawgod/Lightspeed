// Bind the Catalog owner's restoration reader to the existing M8 ledger scope.
// The owner performs all reversal/relationship checks. No second proof validator,
// new policy, approval, receipt issuer, raw-key lookup or independent inspector.
import {fingerprintLightspeedPayload as hash} from './idempotency.js';
import {deriveCatalogIntentM12} from './productCatalogAdapterM12.js';
import {createAuthorizationM8} from './authorizationM8.js';
export function createCatalogRestorationReader({tenant,resolveActor,readOriginal,readFresh,authorizeInspection,authorizationOptions,store,createCatalogRestorationReaderM12,confirmProviderBinding,deriveIntent=deriveCatalogIntentM12}={}){
 if(!tenant||![resolveActor,readOriginal,readFresh,authorizeInspection,createCatalogRestorationReaderM12,confirmProviderBinding,deriveIntent].every(f=>typeof f==='function')||typeof store?.lookup!=='function'||!authorizationOptions)throw TypeError('Exact existing owner contracts required');
 return async({context,domain,requestId,originalRequestId}={})=>{
  try{
   if(domain!=='catalog'||requestId===originalRequestId)return null;
   const actor=await resolveActor(context);if(actor?.tenant!==tenant||actor.realm!=='employee')return null;
   const q={context,domain,requestId,originalRequestId,actor};
   if(await authorizeInspection({...q,stage:'before'})!==true)return null;
   let admitted=null;
   // Catalog reader asks for the raw execution digest. M8 persisted a distinct
   // scope-bound digest; independently rederive it from immutable original facts.
   const lookup=async meta=>{
    if(meta.tenant!==tenant||meta.key!==originalRequestId)return null;
    const r=await readOriginal({tenant,key:meta.key,actor});
    if(hash(r.actor)!==hash(actor)||r.request.requestId!==meta.key)return null;
    const d=deriveIntent({tenant,actor,request:r.request,evidence:r.evidence});
    if(hash(d.execution)!==meta.digest||hash(r.approval)!==meta.approvalDigest)return null;
    const authorization=createAuthorizationM8({...authorizationOptions,deriveScope:async()=>d.facts});
    const bound=await authorization.bindScope({command:d.execution,digest:meta.digest,approval:r.approval,reads:d.readEffects,inspects:d.inspectEffects});
    const stored=await store.lookup({...meta,digest:bound.persistenceDigest});
    if(stored?.state!=='verified'||stored.digest!==bound.persistenceDigest||stored.approvalDigest!==meta.approvalDigest||stored.eventId!==stored.receipt?.eventId)return null;
    const result={...stored,digest:meta.digest};
    if(admitted&&hash(admitted)!==hash(result))return null;
    admitted=structuredClone(result);return result;
   };
   const owner=createCatalogRestorationReaderM12({tenant,resolveActor,readOriginal,readFresh,deriveIntent,store:{lookup},clock:authorizationOptions.clock});
   const proof=await owner(q);
   if(!proof||!admitted)return null;
   if(await confirmProviderBinding({...q,proof,committed:admitted})!==true)return null;
   if(await authorizeInspection({...q,stage:'disclose',originalDigest:proof.originalDigest,restorationDigest:proof.restorationDigest})!==true)return null;
   return proof;
  }catch{return null}
 };
}
