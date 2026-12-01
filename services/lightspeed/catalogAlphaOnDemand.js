// Catalog on-demand admission of the one product observation already fetched by Core.
// No provider call, cache of raw detail, mutation, public route or permission evaluator.
import {isDeepStrictEqual as equal} from 'node:util';
import {catalogEvidenceDigest} from './catalogAlphaAdmission.js';
import {inspectJanuaryProviderCodes} from './catalogJanuaryProviderCodes.js';
const baseKeys=['tenant','environment','location','sourceRef'];
const keys=[...baseKeys,'revision'];
const native=new Set(['CUSTOM','UPC','EAN','ISBN','ITF','JAN']);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const literal=x=>typeof x==='string'&&x.length<=256&&x.trim().length>0&&!/[\u0000-\u001f\u007f]/u.test(x);
const same=(a,b,ks=keys)=>ks.every(k=>literal(a?.[k])&&a[k]===b?.[k]);
const instant=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const need=x=>{if(!x)throw Error('CATALOG_DETAIL_UNAVAILABLE')};
const pair=(p,v)=>JSON.stringify([p,v]);
const code=i=>JSON.stringify([i.kind,i.value,i.supplierId??null,i.manufacturerId??null]);
// readDetailProof is a trusted independently selected current, revision-bound
// per-member proof reader. It receives no raw observation or digest to approve.
// Core must authorize before provider I/O and run the existing whole-projection
// and final disclose authorization; this callback is only source admission.
export function createCatalogAlphaOnDemand({source,readDetailProof,maxRows,maxConcurrent,maxObservationAgeMs,clock=Date.now}={}){
 if(typeof source?.readCurrent!=='function'||typeof source?.readMapping!=='function'||typeof readDetailProof!=='function'||typeof clock!=='function'||!Number.isSafeInteger(maxRows)||maxRows<1||maxRows>50000||!Number.isSafeInteger(maxConcurrent)||maxConcurrent<1||maxConcurrent>64||!Number.isSafeInteger(maxObservationAgeMs)||maxObservationAgeMs<1)throw TypeError('Explicit trusted detail dependencies and limits required');
 let active=0,index=null;
 const currentTime=()=>{const t=clock();need(Number.isSafeInteger(t));return t};
 function fresh(at,now){return Number.isSafeInteger(at)&&at<=now&&now-at<=maxObservationAgeMs}
 async function target(scope,p,v,providerId){
  const c=await source.readCurrent(scope);need(c?.verified===true&&same(scope,c.snapshot)&&instant(c.observedAt)&&fresh(Date.parse(c.observedAt),currentTime())&&c.snapshot.coverage?.TARGET===true&&Object.isFrozen(c.snapshot)&&Object.isFrozen(c.snapshot.records)&&c.snapshot.records.length<=maxRows);
  if(index?.snapshot!==c.snapshot){
   const members=new Map();for(const r of c.snapshot.records){const k=pair(r.productId,r.variantId);need(!members.has(k)&&Object.isFrozen(r)&&r.variantVerified===true);members.set(k,r)}
   index={snapshot:c.snapshot,members};
  }
  const r=index.members.get(pair(p,v));need(r);
  const m=await source.readMapping({scope,canonicalId:p,variantId:v});need(m?.verified===true&&same(scope,m.scope)&&m.canonicalId===p&&m.variantId===v&&m.providerId===providerId);
  return {snapshot:c.snapshot,observedAt:c.observedAt,record:r};
 }
 return async function readObservation({scope:request,productId,variantId,providerId,raw}={}){
  if(request?.environment!=='test'||!same(request,request)||!id(productId)||!(variantId===null||id(variantId))||!id(providerId)||active>=maxConcurrent)return null;
  active++;
  try{
   const scope=Object.freeze(Object.fromEntries(keys.map(k=>[k,request[k]]))),received=structuredClone(raw),now=currentTime();
   need(received?.status==='OBSERVED'&&received.kind==='product'&&same(scope,received.scope,baseKeys)&&received.providerId===providerId&&received.data?.id===providerId&&fresh(received.observedAt,now));
   // Exact Core observation envelope, no request-supplied evidence or extra data.
   need(equal(received,{status:'OBSERVED',kind:'product',scope:Object.fromEntries(baseKeys.map(k=>[k,scope[k]])),providerId,observedAt:received.observedAt,data:received.data}));
   const rowDigest=catalogEvidenceDigest(received.data),first=await target(scope,productId,variantId,providerId);
   const q=Object.freeze({scope,productId,variantId,providerId});
   const proof=structuredClone(await readDetailProof(q));
   const validProof=p=>{
    const t=currentTime();return p?.verified===true&&same(scope,p.scope)&&p.productId===productId&&p.variantId===variantId&&p.providerId===providerId&&literal(p.evidenceId)&&instant(p.observedAt)&&instant(p.expiresAt)&&Date.parse(p.observedAt)<=received.observedAt&&t<Date.parse(p.expiresAt)&&fresh(Date.parse(p.observedAt),t)&&fresh(received.observedAt,t)&&received.observedAt>=Date.parse(first.observedAt)&&p.rowDigest===rowDigest&&['legacy','2026-10'].includes(p.format)&&p.fields&&p.references;
   };
   need(validProof(proof));catalogEvidenceDigest(proof);
   const r=first.record,codes=inspectJanuaryProviderCodes(received.data,{providerId,format:proof.format});
   need(codes.status==='OBSERVED'&&!codes.duplicatePairs&&Array.isArray(r.identifiers)&&r.identifiers.length<=500);
   const indexed=r.identifiers.filter(i=>native.has(i.kind));need(indexed.every(i=>i.verified===true)&&equal(indexed.map(code).sort(),codes.codes.map(i=>code({kind:i.type,value:i.code})).sort()));
   if(codes.legacySku!==null)need(r.identifiers.some(i=>i.kind==='SKU'&&i.verified===true&&i.value===codes.legacySku));
   if(proof.fields.name?.state==='VERIFIED')need(proof.fields.name.value===r.name);
   if(proof.fields.sku?.state==='VERIFIED'&&proof.fields.sku.value!==null)need(r.identifiers.some(i=>i.kind==='SKU'&&i.verified===true&&i.value===proof.fields.sku.value));
   if(proof.fields.identifiers?.state==='VERIFIED'){
    const list=proof.fields.identifiers.value;need(Array.isArray(list)&&list.length<=500&&r.identifiers.every(i=>i.verified===true)&&equal(list.map(code).sort(),r.identifiers.map(code).sort()));
   }
   const again=structuredClone(await readDetailProof(q));need(validProof(again)&&equal(proof,again));
   const after=await target(scope,productId,variantId,providerId);need(after.snapshot===first.snapshot&&after.observedAt===first.observedAt&&after.record===r&&validProof(proof));
   return structuredClone({verified:true,scope,productId,variantId,providerId,raw:received,observedAt:new Date(received.observedAt).toISOString(),format:proof.format,fields:proof.fields,references:proof.references});
  }catch{return null}finally{active--}
 };
}
