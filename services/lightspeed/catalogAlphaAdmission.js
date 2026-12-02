// Catalog-owned admission adapter over independently reviewed source evidence.
// Test-only: no provider client, policy evaluator, or manifest issuance.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual as equal} from 'node:util';
import {validateCatalogMatchText} from './catalogJanuaryLookup.js';
const baseKeys=['tenant','environment','location','sourceRef'];
const coverageKeys=['CUSTOM','UPC','EAN','ISBN','ITF','JAN','STORE_TAG','SKU','GTIN','SUPPLIER_SKU','MANUFACTURER_PART','ALIAS','NAME','TARGET'];
const literal=x=>typeof x==='string'&&x.length<=256&&x.trim().length>0&&!/[\u0000-\u001f\u007f]/u.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const same=(a,b)=>baseKeys.every(k=>literal(a?.[k])&&a[k]===b?.[k]);
const instant=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const need=x=>{if(!x)throw Error('CATALOG_EVIDENCE_UNAVAILABLE')};
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
// Deterministic JSON row fingerprint; object key ordering is not evidence of a
// change. Array order and exact strings are preserved. Never hash normalized codes.
export function catalogEvidenceDigest(value){
 let nodes=0;const ancestors=new Set();
 function encode(x,depth){
  need(++nodes<=20000&&depth<=64);
  if(x===null||typeof x==='string'||typeof x==='boolean'||typeof x==='number'&&Number.isFinite(x))return JSON.stringify(x);
  need(x&&typeof x==='object'&&!ancestors.has(x));ancestors.add(x);
  const d=Object.getOwnPropertyDescriptors(x),keys=Reflect.ownKeys(d);let out;
  if(Array.isArray(x)){
   need(Object.getPrototypeOf(x)===Array.prototype&&keys.length===x.length+1);
   out='['+Array.from({length:x.length},(_,i)=>{const p=d[i];need(p?.enumerable&&Object.hasOwn(p,'value'));return encode(p.value,depth+1)}).join(',')+']';
  }else{
   need(Object.getPrototypeOf(x)===Object.prototype&&keys.every(k=>typeof k==='string'&&d[k].enumerable&&Object.hasOwn(d[k],'value')));
   out='{'+keys.sort().map(k=>JSON.stringify(k)+':'+encode(d[k].value,depth+1)).join(',')+'}';
  }
  ancestors.delete(x);return out;
 }
 const json=encode(value,0);need(Buffer.byteLength(json,'utf8')<=1024*1024);
 return createHash('sha256').update(json).digest('hex');
}
// readCurrentEvidence receives only base scope, not incoming rows/digests.
// The host owns evidence provenance, independent review, and currentness.
// A matching digest proves consistency with the manifest, not vendor authenticity.
export function createCatalogAlphaAdmission({scope,readCurrentEvidence,clock=Date.now,maxRows,maxDetails}={}){
 if(scope?.environment!=='test'||!same(scope,scope)||typeof readCurrentEvidence!=='function'||typeof clock!=='function'||!Number.isSafeInteger(maxRows)||maxRows<1||maxRows>50000||!Number.isSafeInteger(maxDetails)||maxDetails<1||maxDetails>500)throw TypeError('Explicit independent evidence source and limits required');
 const bound=Object.freeze(Object.fromEntries(baseKeys.map(k=>[k,scope[k]])));
 const now=()=>{const t=clock();need(Number.isSafeInteger(t));return t};
 function observation(o,kind,providerId,t,from){need(o?.status==='OBSERVED'&&o.kind===kind&&o.providerId===providerId&&same(bound,o.scope)&&Number.isSafeInteger(o.observedAt)&&o.observedAt>=from&&o.observedAt<=t)}
 async function evaluate(input){
  need(same(bound,input?.scope));
  const m=structuredClone(await readCurrentEvidence(bound)),t=now();
  need(m?.verified===true&&same(bound,m.scope)&&literal(m.evidenceId)&&literal(m.provenance)&&['legacy','2026-10'].includes(m.format)&&instant(m.observedAt)&&instant(m.expiresAt));
  const from=Date.parse(m.observedAt),until=Date.parse(m.expiresAt);need(from<=t&&t<until);
  need(m.coverage&&Object.keys(m.coverage).length===coverageKeys.length&&coverageKeys.every(k=>typeof m.coverage[k]==='boolean'));
  const {catalog,details}=input;observation(catalog,'catalog',null,t,from);
  need(catalog.traversalFinished===true&&Array.isArray(catalog.data)&&catalog.data.length<=maxRows&&Array.isArray(details)&&details.length<=maxDetails&&Array.isArray(m.members)&&m.members.length===catalog.data.length);
  const map=new Map(),targets=new Set();
  for(const member of m.members){
   need(member?.verified===true&&id(member.providerId)&&id(member.productId)&&(member.variantId===null||id(member.variantId))&&literal(member.name)&&typeof member.active==='boolean'&&digest(member.collectionDigest)&&Array.isArray(member.supplementalIdentifiers)&&!map.has(member.providerId));
   need(member.matchText===undefined||validateCatalogMatchText(member.matchText));
   const target=JSON.stringify([member.productId,member.variantId]);need(!targets.has(target));targets.add(target);
   // Hash each manifest member too, including normalized field evidence; a
   // changed member under the same evidenceId cannot pass confirmation.
   catalogEvidenceDigest(member);map.set(member.providerId,member);
  }
  const byDetail=new Map();for(const d of details){need(id(d?.providerId)&&map.has(d.providerId)&&!byDetail.has(d.providerId));observation(d,'product',d.providerId,t,catalog.observedAt);need(d.data?.id===d.providerId);byDetail.set(d.providerId,d)}
  const seen=new Set(),members=[],fingerprints=[];
  for(const row of catalog.data){
   const member=map.get(row?.id);need(member&&!seen.has(row.id)&&catalogEvidenceDigest(row)===member.collectionDigest);seen.add(row.id);
   const d=byDetail.get(row.id),proof=member.detail;let detail=null;
   if(d){need(proof?.verified===true&&digest(proof.rowDigest)&&catalogEvidenceDigest(d.data)===proof.rowDigest&&['legacy','2026-10'].includes(proof.format)&&proof.fields&&proof.references);detail={verified:true,observation:d,format:proof.format,fields:proof.fields,references:proof.references}}
   members.push({verified:true,providerId:member.providerId,productId:member.productId,variantId:member.variantId,name:member.name,active:member.active,supplementalIdentifiers:member.supplementalIdentifiers,...(member.matchText===undefined?{}:{matchText:member.matchText}),detail});
   fingerprints.push([row.id,catalogEvidenceDigest(member)]);
  }
  // Keep one compact token over the evidence header + sorted member digests.
  // Stream the member digests rather than apply a single-row size limit to the catalog.
  const hash=createHash('sha256').update(catalogEvidenceDigest({scope:bound,evidenceId:m.evidenceId,provenance:m.provenance,format:m.format,coverage:m.coverage,observedAt:m.observedAt,expiresAt:m.expiresAt}));
  for(const [providerId,fingerprint] of fingerprints.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0))hash.update(JSON.stringify([providerId,fingerprint]));
  need(now()<until);
  return {verified:true,scope:bound,catalog,details,format:m.format,provenance:m.provenance,coverage:m.coverage,members,evidenceId:m.evidenceId,evidenceDigest:hash.digest('hex'),evidenceExpiresAt:m.expiresAt};
 }
 async function admitSource(input){try{return structuredClone(await evaluate(structuredClone(input)))}catch{return null}}
 async function confirmCurrent({input,admission,bundle}={}){
  try{
   const actual=await evaluate(structuredClone(input));
   return equal(actual,admission)&&same(bound,bundle?.scope)&&instant(bundle.expiresAt)&&Date.parse(bundle.expiresAt)<=Date.parse(actual.evidenceExpiresAt)&&now()<Date.parse(bundle.expiresAt);
  }catch{return false}
 }
 return Object.freeze({admitSource,confirmCurrent});
}
