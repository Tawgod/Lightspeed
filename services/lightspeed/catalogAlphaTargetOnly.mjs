// Optional first-product commissioning adapter. Never register with lookup/search,
// inventory, reference or mutation releases. No global TARGET/namespace assertion.
// The host supplies one independently reviewed, immutable, current proof BEFORE
// the request, and the existing Catalog fingerprint and Security authority.
import {isDeepStrictEqual as equal} from 'node:util';
const base=['tenant','environment','location','sourceRef'],keys=[...base,'revision'];
const literal=x=>typeof x==='string'&&x.length<=256&&x.trim().length>0&&!/[\u0000-\u001f\u007f]/u.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const instant=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const same=(a,b,ks=keys)=>ks.every(k=>literal(a?.[k])&&a[k]===b?.[k]);
const need=x=>{if(!x)throw Error('CATALOG_TARGET_UNAVAILABLE')};
const object=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
// Pin one revision for the lifetime of the adapter. Withdrawal or proof drift
// permanently disables it; a fresh independently reviewed revision needs a new
// host-owned instance. No refresh, evidence issuance or provider I/O here.
export function createCatalogAlphaTargetOnly({scope,readReviewedTarget,fingerprint,maxAgeMs,clock=Date.now}={}){
 if(scope?.environment!=='test'||!same(scope,scope)||typeof readReviewedTarget!=='function'||typeof fingerprint!=='function'||typeof clock!=='function'||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<1)throw TypeError('Explicit reviewed target scope and limits required');
 const bound=Object.freeze(Object.fromEntries(keys.map(k=>[k,scope[k]])));
 const baseScope=Object.freeze(Object.fromEntries(base.map(k=>[k,bound[k]])));
 const now=()=>{const n=clock();need(Number.isSafeInteger(n));return n};
 const fresh=(at,t)=>Number.isSafeInteger(at)&&at<=t&&t-at<=maxAgeMs;
 const proof=readReviewedTarget(bound);
 const saved=structuredClone(proof);
 need(object(saved)&&saved.verified===true&&saved.profile==='hc.catalog.target-only/1'&&same(bound,saved.scope)&&id(saved.productId)&&(saved.variantId===null||id(saved.variantId))&&id(saved.providerId)&&literal(saved.evidenceId)&&literal(saved.provenance)&&instant(saved.observedAt)&&instant(saved.expiresAt)&&digest(saved.rowDigest)&&['legacy','2026-10'].includes(saved.format)&&object(saved.fields)&&object(saved.references)&&!Object.hasOwn(saved,'coverage')&&!Object.hasOwn(saved,'members'));
 // Independently reviewed exact canonical association and field evidence, not a
 // request digest. An actual reviewer must establish provenance and mapping.
 const proofDigest=fingerprint(saved);need(digest(proofDigest));
 let revoked=false;
 function current(){
  if(revoked)return false;
  try{
   const t=now(),p=readReviewedTarget(bound);
   need(p===proof&&fresh(Date.parse(saved.observedAt),t)&&t<Date.parse(saved.expiresAt)&&fingerprint(p)===proofDigest);
   return true;
  }catch{revoked=true;return false}
 }
 need(current());
 const target=(p,v)=>p===saved.productId&&v===saved.variantId;
 const currentScope=()=>current()?bound:null;
 function revoke(){revoked=true}
 async function mapTarget({operation,canonicalId,variantId,authority}={}){
  if(operation!=='product.read'||!literal(authority?.binding)||!same(bound,authority.scope)||!target(canonicalId,variantId)||!current())return null;
  return {verified:true,canonicalId,variantId,providerId:saved.providerId,revision:bound.revision};
 }
 // Internal evidence-only reader for the Core connection fence. This is not
 // an authorization decision and is never exposed to a browser.
 async function readMapping({scope:requestScope,canonicalId,variantId}={}){
  if(!same(bound,requestScope)||!target(canonicalId,variantId)||!current())return null;
  return {verified:true,scope:bound,canonicalId,variantId,providerId:saved.providerId};
 }
 function bindRequest(){
  let closed=false,accepted=null;
  const deny=()=>{closed=true;return null};
  async function readObservation(q){
   if(closed)return null;
   try{
    need(current()&&same(bound,q?.scope)&&target(q.productId,q.variantId)&&q.providerId===saved.providerId);
    const raw=structuredClone(q.raw),t=now();
    need(raw?.status==='OBSERVED'&&raw.kind==='product'&&same(baseScope,raw.scope,base)&&raw.providerId===saved.providerId&&raw.data?.id===saved.providerId&&fresh(raw.observedAt,t)&&raw.observedAt>=Date.parse(saved.observedAt));
    need(equal(raw,{status:'OBSERVED',kind:'product',scope:baseScope,providerId:saved.providerId,observedAt:raw.observedAt,data:raw.data}));
    need(fingerprint(raw.data)===saved.rowDigest&&current());
    const result={verified:true,scope:bound,productId:saved.productId,variantId:saved.variantId,providerId:saved.providerId,raw,observedAt:new Date(raw.observedAt).toISOString(),format:saved.format,fields:saved.fields,references:saved.references};
    if(accepted)need(equal(accepted,result));else accepted=structuredClone(result);
    return structuredClone(result);
   }catch{return deny()}
  }
  async function confirmDisclosure({operation,input,authority,projection}={}){
   if(closed)return false;closed=true;
   try{
    need(accepted&&current()&&operation==='product.read'&&literal(authority?.binding)&&same(bound,authority.scope)&&target(input?.id,input?.variantId)&&projection?.revision===bound.revision&&projection.observedAt===accepted.observedAt&&typeof projection.complete==='boolean'&&target(projection.data?.productId,projection.data?.variantId)&&fresh(accepted.raw.observedAt,now()));
    return true;
   }catch{return false}
  }
  return Object.freeze({readObservation,confirmDisclosure});
 }
 // No source snapshot, lookup or coverage flag. Core must explicitly select this
 // mapping ONLY for product.read and use existing Catalog product projection and
 // final Security authority. Do not substitute it into the general catalog index.
 return Object.freeze({currentScope,mapTarget,readMapping,catalogProofIndex:Object.freeze({bindRequest}),revoke});
}
