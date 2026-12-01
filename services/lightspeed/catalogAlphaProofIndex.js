// Catalog-owned in-memory index of independently reviewed detail proofs.
// No manifest issuer, provider client, employee checks or permission evaluator.
import {isDeepStrictEqual as equal} from 'node:util';
import {catalogEvidenceDigest} from './catalogAlphaAdmission.js';
import {createCatalogAlphaOnDemand} from './catalogAlphaOnDemand.js';
const base=['tenant','environment','location','sourceRef'],keys=[...base,'revision'];
const literal=x=>typeof x==='string'&&x.length<=256&&x.trim().length>0&&!/[\u0000-\u001f\u007f]/u.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const same=(a,b,ks=keys)=>ks.every(k=>literal(a?.[k])&&a[k]===b?.[k]);
const instant=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const need=x=>{if(!x)throw Error('CATALOG_PROOF_UNAVAILABLE')};
const pair=(p,v)=>JSON.stringify([p,v]);
function freeze(x){if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x)}return x}
export function createCatalogAlphaProofIndex({scope,source,invalidateSource,maxRows,maxConcurrent,maxObservationAgeMs,clock=Date.now}={}){
 if(scope?.environment!=='test'||!same(scope,scope,base)||typeof source?.readCurrent!=='function'||typeof source?.readMapping!=='function'||typeof invalidateSource!=='function'||typeof clock!=='function'||!Number.isSafeInteger(maxRows)||maxRows<1||maxRows>50000)throw TypeError('Explicit test source and proof limits required');
 const bound=freeze(Object.fromEntries(base.map(k=>[k,scope[k]])));
 let current=null,epoch=0,installing=false,lastRevision=null;
 const now=()=>{const t=clock();need(Number.isSafeInteger(t));return t};
 const fresh=(at,until,t)=>instant(at)&&instant(until)&&Date.parse(at)<=t&&t<Date.parse(until)&&t-Date.parse(at)<=maxObservationAgeMs;
 // Host calls on independent evidence withdrawal/change; source invalidation is
 // synchronous and owned by the existing source producer. No new grant store.
 function revoke(){epoch++;current=null;invalidateSource()}
 // Only a trusted host may install an independently reviewed manifest. Never
 // construct this manifest from the raw product request or its digest.
 async function publish(manifest){
  if(installing)return false;installing=true;const generation=epoch;
  try{
   const m=structuredClone(manifest);need(m?.verified===true&&same(bound,m.scope,base)&&same(m.scope,m.scope)&&literal(m.evidenceId)&&fresh(m.observedAt,m.expiresAt,now())&&Array.isArray(m.proofs)&&m.proofs.length<=maxRows&&m.scope.revision!==lastRevision);
   const c=await source.readCurrent(m.scope);need(c?.verified===true&&same(m.scope,c.snapshot)&&Object.isFrozen(c.snapshot)&&c.snapshot.coverage?.TARGET===true&&Array.isArray(c.snapshot.records)&&c.snapshot.records.length<=maxRows);
   const targets=new Set(c.snapshot.records.map(r=>pair(r.productId,r.variantId))),proofs=new Map(),providers=new Set();
   for(const p of m.proofs){
    const k=pair(p?.productId,p?.variantId);
    need(p?.verified===true&&same(m.scope,p.scope)&&id(p.productId)&&(p.variantId===null||id(p.variantId))&&id(p.providerId)&&targets.has(k)&&!proofs.has(k)&&!providers.has(p.providerId)&&literal(p.evidenceId)&&fresh(p.observedAt,p.expiresAt,now())&&Date.parse(p.observedAt)>=Date.parse(m.observedAt)&&Date.parse(p.expiresAt)<=Date.parse(m.expiresAt)&&/^[a-f0-9]{64}$/.test(p.rowDigest)&&['legacy','2026-10'].includes(p.format)&&p.fields&&p.references);
    catalogEvidenceDigest(p);proofs.set(k,freeze(p));providers.add(p.providerId);
   }
   const after=await source.readCurrent(m.scope);need(epoch===generation&&after?.verified===true&&after.snapshot===c.snapshot&&after.observedAt===c.observedAt&&fresh(m.observedAt,m.expiresAt,now()));
   current={scope:freeze(m.scope),snapshot:c.snapshot,observedAt:m.observedAt,expiresAt:m.expiresAt,proofs};lastRevision=m.scope.revision;epoch++;return true;
  }catch{return false}finally{installing=false}
 }
 function liveProof(q,p){
  const e=current,t=now();return !!e&&same(e.scope,q.scope)&&e.proofs.get(pair(q.productId,q.variantId))===p&&fresh(e.observedAt,e.expiresAt,t)&&fresh(p.observedAt,p.expiresAt,t);
 }
 async function readDetailProof(q){
  try{
   const e=current,g=epoch;need(e&&same(e.scope,q?.scope)&&id(q.productId)&&(q.variantId===null||id(q.variantId))&&id(q.providerId));
   const p=e.proofs.get(pair(q.productId,q.variantId));need(p?.providerId===q.providerId&&fresh(e.observedAt,e.expiresAt,now())&&fresh(p.observedAt,p.expiresAt,now()));
   const c=await source.readCurrent(e.scope);need(epoch===g&&current===e&&c?.verified===true&&c.snapshot===e.snapshot&&fresh(e.observedAt,e.expiresAt,now())&&fresh(p.observedAt,p.expiresAt,now()));return p;
  }catch{return null}
 }
 const onDemand=createCatalogAlphaOnDemand({source,readDetailProof,maxRows,maxConcurrent,maxObservationAgeMs,clock});
 // Core creates ONE guard per already-bound request. Existing Security owns
 // authorization; this guard checks evidence only, after final authorization.
 function bindRequest(){
  let saved=null,closed=false,busy=false;
  async function readObservation(q){
   if(closed||busy){closed=true;return null}busy=true;
   try{
    const request=structuredClone(q),proof=await readDetailProof(request);need(proof);
    const result=await onDemand(request);need(result&&await readDetailProof(request)===proof&&liveProof(request,proof)&&!closed);
    if(saved)need(saved.proof===proof&&equal(saved.result,result));
    else saved={proof,result:structuredClone(result),request:{scope:request.scope,productId:request.productId,variantId:request.variantId,providerId:request.providerId}};
    return result;
   }catch{closed=true;return null}finally{busy=false}
  }
  async function confirmDisclosure({operation,input,authority,projection}={}){
   if(closed||busy||!saved){closed=true;return false}closed=true;
   try{
    const s=saved,r=s.result;need(operation==='product.read'&&literal(authority?.binding)&&same(r.scope,authority.scope)&&input?.id===r.productId&&input.variantId===r.variantId&&projection?.revision===r.scope.revision&&projection.observedAt===r.observedAt&&projection.data?.productId===r.productId&&projection.data.variantId===r.variantId);
    need(await readDetailProof(s.request)===s.proof&&liveProof(s.request,s.proof));
    const t=now(),at=Date.parse(r.observedAt);need(at<=t&&t-at<=maxObservationAgeMs);return true;
   }catch{return false}
  }
  return Object.freeze({readObservation,confirmDisclosure});
 }
 return Object.freeze({publish,revoke,readDetailProof,bindRequest});
}
