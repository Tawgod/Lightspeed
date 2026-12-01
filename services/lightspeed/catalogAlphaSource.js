// Internal bridge from independently admitted Catalog evidence to existing Core callbacks.
// No provider client, persistence, identity, authorization or runtime mount.
import {isDeepStrictEqual as equal} from 'node:util';
import {inspectJanuaryProviderCodes} from './catalogJanuaryProviderCodes.js';
const baseKeys=['tenant','environment','location','sourceRef'];
const keys=[...baseKeys,'revision'];
const literal=x=>typeof x==='string'&&x.length<=256&&x.trim().length>0&&!/[\u0000-\u001f\u007f]/u.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const same=(a,b,ks=keys)=>ks.every(k=>literal(a?.[k])&&a[k]===b?.[k]);
const instant=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const pair=(p,v)=>JSON.stringify([p,v]);
const need=x=>{if(!x)throw Error('INVALID_CATALOG_SOURCE')};
// Require plain, deeply frozen JSON data, not mutable evidence or getters.
function frozenJson(x,path=new Set()){
 if(x===null||typeof x==='string'||typeof x==='boolean'||typeof x==='number'&&Number.isFinite(x))return true;
 if(!x||typeof x!=='object'||path.has(x)||!Object.isFrozen(x)||!(Array.isArray(x)?Object.getPrototypeOf(x)===Array.prototype:Object.getPrototypeOf(x)===Object.prototype))return false;
 path.add(x);
 const descriptors=Object.getOwnPropertyDescriptors(x);
 const ok=Reflect.ownKeys(descriptors).every(k=>Array.isArray(x)&&k==='length'||typeof k==='string'&&descriptors[k].enumerable&&Object.hasOwn(descriptors[k],'value')&&frozenJson(descriptors[k].value,path));
 path.delete(x);return ok&&(!Array.isArray(x)||Object.keys(x).length===x.length);
}
const nativeKinds=new Set(['CUSTOM','UPC','EAN','ISBN','ITF','JAN']);
const codeKey=(kind,value)=>JSON.stringify([kind,value]);
function build(bundle){
 need(frozenJson(bundle)&&bundle.verified===true&&same(bundle.scope,bundle.snapshot)&&Array.isArray(bundle.snapshot.records)&&Array.isArray(bundle.members));
 const records=new Map(),byTarget=new Map(),providers=new Set();
 for(const r of bundle.snapshot.records){
  need(id(r?.productId)&&(r.variantId===null||id(r.variantId))&&r.variantVerified===true&&literal(r.name)&&typeof r.active==='boolean'&&Array.isArray(r.identifiers));
  const k=pair(r.productId,r.variantId);need(!records.has(k));records.set(k,r);
 }
 for(const m of bundle.members){
  need(id(m?.productId)&&(m.variantId===null||id(m.variantId)));
  const k=pair(m.productId,m.variantId),r=records.get(k);
  need(r&&m.verified===true&&id(m.providerId)&&!byTarget.has(k)&&!providers.has(m.providerId));
  byTarget.set(k,m);providers.add(m.providerId);
  if(m.detail===null)continue; // Independently admitted mapping may lack detail.
  const d=m.detail;
  need(obj(d)&&obj(d.row)&&d.row.id===m.providerId&&obj(d.fields)&&obj(d.references));
  const codes=inspectJanuaryProviderCodes(d.row,{providerId:m.providerId,format:d.format});
  need(codes.status==='OBSERVED'&&!codes.duplicatePairs);
  const native=r.identifiers.filter(i=>nativeKinds.has(i?.kind));
  need(native.every(i=>i.verified===true)&&equal(native.map(i=>codeKey(i.kind,i.value)).sort(),codes.codes.map(i=>codeKey(i.type,i.code)).sort()));
  if(codes.legacySku!==null)need(r.identifiers.some(i=>i?.kind==='SKU'&&i.verified===true&&i.value===codes.legacySku));
  if(d.fields.name?.state==='VERIFIED')need(d.fields.name.value===r.name);
  if(d.fields.identifiers?.state==='VERIFIED'){
   const list=d.fields.identifiers.value;need(Array.isArray(list)&&r.identifiers.every(i=>i?.verified===true));
   const signature=i=>JSON.stringify([i.kind,i.value,i.supplierId??null,i.manufacturerId??null]);
   need(equal(list.map(signature).sort(),r.identifiers.map(signature).sort()));
  }
 }
 return byTarget;
}
// Host owns independent admission, immutable revisions, revocation and source
// freshness. readCurrentBundle receives ONLY the bound base scope, never the
// requested revision, and returns its current immutable bundle or null.
// This adapter verifies consistency, not the truth of the host's evidence.
export function createCatalogAlphaSource({scope,readCurrentBundle,maxObservationAgeMs,clock=Date.now}={}){
 if(scope?.environment!=='test'||!same(scope,scope,baseKeys)||typeof readCurrentBundle!=='function'||typeof clock!=='function'||!Number.isSafeInteger(maxObservationAgeMs)||maxObservationAgeMs<=0)throw TypeError('Trusted scoped source and freshness policy required');
 const bound=Object.freeze(Object.fromEntries(baseKeys.map(k=>[k,scope[k]])));
 let cached=null;
 async function current(request){
  if(!same(bound,request,baseKeys)||!literal(request.revision))return null;
  const revision=request.revision;
  try{
   const b=await readCurrentBundle(bound),now=clock();
   if(!b||b.verified!==true||!same({...bound,revision},b.scope)||!instant(b.observedAt)||!instant(b.expiresAt)||!Number.isSafeInteger(now)||Date.parse(b.observedAt)>now||now>=Date.parse(b.expiresAt)||now-Date.parse(b.observedAt)>maxObservationAgeMs)return null;
   if(cached?.revision===revision){if(cached.bundle!==b)return null;return cached}
   const members=build(b);
   cached=Object.freeze({revision,bundle:b,members});return cached;
  }catch{return null}
 }
 async function readCurrent(request){const c=await current(request);return c?{verified:true,snapshot:c.bundle.snapshot,observedAt:c.bundle.observedAt}:null}
 async function readMapping({scope:request,canonicalId,variantId}={}){
  if(!id(canonicalId)||!(variantId===null||id(variantId)))return null;
  const c=await current(request),m=c?.members.get(pair(canonicalId,variantId));
  return m?{verified:true,scope:{...c.bundle.scope},canonicalId,variantId,providerId:m.providerId}:null;
 }
 async function readObservation({scope:request,productId,variantId,providerId,raw}={}){
  if(!id(productId)||!(variantId===null||id(variantId))||!id(providerId))return null;
  try{
   const received=structuredClone(raw),c=await current(request),m=c?.members.get(pair(productId,variantId)),d=m?.detail;
   if(!d||m.providerId!==providerId||!Number.isSafeInteger(received?.observedAt))return null;
   const now=clock(),t=received.observedAt;
   if(!Number.isSafeInteger(now)||t<Date.parse(c.bundle.observedAt)||t>now||now>=Date.parse(c.bundle.expiresAt)||now-t>maxObservationAgeMs||now-Date.parse(c.bundle.observedAt)>maxObservationAgeMs)return null;
   const expected={status:'OBSERVED',kind:'product',scope:{...bound},providerId,observedAt:t,data:d.row};
   if(!equal(received,expected))return null;
   return structuredClone({verified:true,scope:c.bundle.scope,productId,variantId,providerId,raw:expected,observedAt:new Date(t).toISOString(),format:d.format,fields:d.fields,references:d.references});
  }catch{return null}
 }
 return Object.freeze({readCurrent,readMapping,readObservation});
}
