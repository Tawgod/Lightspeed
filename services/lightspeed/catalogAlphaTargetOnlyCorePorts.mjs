// CR-05 only. Bind the target-only Catalog owner to the existing Core ports.
// No general source snapshot or fallback. The Core release must be product.read
// only and use its existing egress fence, projection authorization and final gate.
import {isDeepStrictEqual as equal} from 'node:util';
import {createCatalogAlphaTargetOnly} from './catalogAlphaTargetOnly.mjs';
import {catalogEvidenceDigest} from './catalogAlphaAdmission.js';
import {createCatalogAlphaLookup} from './catalogAlphaLookup.js';
import {createCatalogAlphaProductProjection} from './catalogAlphaProductProjection.js';

export function createCatalogAlphaTargetOnlyCorePorts({scope,readReviewedTarget,maxAgeMs,clock=Date.now}={}){
 const adapter=createCatalogAlphaTargetOnly({scope,readReviewedTarget,maxAgeMs,clock,fingerprint:catalogEvidenceDigest});
 // Core's generic composition requires the source interface. Unreleased reads
 // deliberately have no source; only the independently reviewed mapping exists.
 // The request-local proof guard is the only permitted detail evidence reader.
 const unavailable=async()=>null;
 const source=Object.freeze({readCurrent:unavailable,readMapping:adapter.readMapping,readObservation:unavailable});
 function createCatalogAlphaTargetMapping({readMapping}={}){
  if(typeof readMapping!=='function')throw TypeError('Core mapping fence required');
  return async q=>{
   try{
    const first=await adapter.mapTarget(q);if(!first)return null;
    const bound=q.authority.scope;
    const mapped=await readMapping({scope:bound,canonicalId:q.canonicalId,variantId:q.variantId});
    if(mapped?.verified!==true||!equal(mapped.scope,bound)||mapped.canonicalId!==first.canonicalId||mapped.variantId!==first.variantId||mapped.providerId!==first.providerId)return null;
    const after=await adapter.mapTarget(q);
    return equal(first,after)?after:null;
   }catch{return null}
  };
 }
 return Object.freeze({currentScope:adapter.currentScope,source,catalogProofIndex:adapter.catalogProofIndex,createCatalogAlphaLookup,createCatalogAlphaTargetMapping,createCatalogAlphaProductProjection,revoke:adapter.revoke});
}
