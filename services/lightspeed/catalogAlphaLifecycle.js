// Local publication gate for existing Catalog producer, admission, source and proof index.
// Independently reviewed manifests are supplied by a trusted host, never by product requests.
import {createCatalogAlphaAdmission} from './catalogAlphaAdmission.js';
import {createCatalogAlphaRefresh} from './catalogAlphaRefresh.js';
import {createCatalogAlphaSource} from './catalogAlphaSource.js';
import {createCatalogAlphaProofIndex} from './catalogAlphaProofIndex.js';
const base=['tenant','environment','location','sourceRef'];
const text=x=>typeof x==='string'&&x.length>0&&x.length<=256&&x.trim().length>0&&!/[\u0000-\u001f\u007f]/u.test(x);
const same=(a,b)=>base.every(k=>text(a?.[k])&&a[k]===b?.[k]);
const utc=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const unavailable=()=>({status:'UNAVAILABLE',revision:null,observedAt:null,expiresAt:null});
// Host guarantees plain deeply frozen JSON, stable identity per current reviewed manifest,
// independent provenance and a synchronous local current pointer (null on outage/revocation).
function frozenTree(x,ancestors=new Set()){
 if(x===null||typeof x==='string'||typeof x==='boolean'||typeof x==='number'&&Number.isFinite(x))return true;
 if(!x||typeof x!=='object'||!Object.isFrozen(x)||ancestors.has(x)||Object.getPrototypeOf(x)!==(Array.isArray(x)?Array.prototype:Object.prototype))return false;
 ancestors.add(x);const d=Object.getOwnPropertyDescriptors(x),keys=Reflect.ownKeys(d);
 const ok=(!Array.isArray(x)||keys.length===x.length+1)&&keys.every(k=>Array.isArray(x)&&k==='length'||typeof k==='string'&&d[k].enumerable&&Object.hasOwn(d[k],'value')&&frozenTree(d[k].value,ancestors));
 ancestors.delete(x);return ok;
}
export function createCatalogAlphaLifecycle({scope,provider,readReviewedManifest,maxRows,maxDetails,maxConcurrent,maxAgeMs,clock=Date.now}={}){
 if(scope?.environment!=='test'||!same(scope,scope)||typeof readReviewedManifest!=='function'||typeof clock!=='function')throw TypeError('Trusted local reviewed manifest pointer required');
 const bound=Object.freeze(Object.fromEntries(base.map(k=>[k,scope[k]])));
 let pending=null,published=null,flight=null,epoch=0;
 const ageOK=m=>{const now=clock(),at=Date.parse(m?.observedAt),until=Date.parse(m?.expiresAt);return Number.isSafeInteger(now)&&utc(m?.observedAt)&&utc(m?.expiresAt)&&at<=now&&now<until&&now-at<=maxAgeMs};
 function invalidate(){epoch++;pending=null;published=null;proofIndex.revoke()}
 function live(expected){
  if(!expected||expected!==(published??pending))return false;
  try{if(readReviewedManifest(bound)===expected.manifest&&ageOK(expected.manifest))return true}catch{}
  invalidate();return false;
 }
 const admission=createCatalogAlphaAdmission({scope:bound,maxRows,maxDetails,clock,readCurrentEvidence:()=>{const e=pending;return live(e)?e.manifest:null}});
 const producer=createCatalogAlphaRefresh({scope:bound,provider,...admission,maxRows,maxDetails,maxAgeMs,clock});
 const internal=createCatalogAlphaSource({scope:bound,maxObservationAgeMs:maxAgeMs,clock,readCurrentBundle:q=>{const e=published??pending;return live(e)?producer.readCurrentBundle(q):null}});
 const proofIndex=createCatalogAlphaProofIndex({scope:bound,source:internal,invalidateSource:producer.invalidate,maxRows,maxConcurrent,maxObservationAgeMs:maxAgeMs,clock});
 // Stable callback identities, shared across request factories. No partially published revision.
 function ready(e){
  if(!e||published!==e||!live(e))return false;
  const b=producer.readCurrentBundle(bound);if(b?.scope===e.scope)return true;
  invalidate();return false;
 }
 const gate=async(fn,q,requestScope)=>{const e=published;if(!ready(e)||!same(e.scope,requestScope)||e.scope.revision!==requestScope?.revision)return null;const result=await fn(q);return ready(e)?result:null};
 const source=Object.freeze({readCurrent:q=>gate(internal.readCurrent,q,q),readMapping:q=>gate(internal.readMapping,q,q?.scope),readObservation:q=>gate(internal.readObservation,q,q?.scope)});
 function currentScope(){const e=published;return ready(e)?e.scope:null}
 function bindRequest(){
  const e=published,g=proofIndex.bindRequest();let closed=false;
  const valid=()=>!closed&&ready(e);
  return Object.freeze({readObservation:async q=>{if(!valid())return null;const result=await g.readObservation(q);return valid()?result:null},confirmDisclosure:async q=>{if(!valid())return false;const ok=await g.confirmDisclosure(q);const result=ok===true&&valid();closed=true;return result}});
 }
 // Explicit host refresh only. No detail prefetch: reviewed member proof drives on-demand
 // admission of Core's existing product GET. No source exposed until both stages succeed.
 function refresh(){
  if(flight)return flight;
  invalidate();const generation=epoch;
  flight=Promise.resolve().then(async()=>{
   try{
    const m=readReviewedManifest(bound);
    if(epoch!==generation||m?.verified!==true||!same(bound,m.scope)||!ageOK(m)||!Array.isArray(m.members)||m.members.length>maxRows||!frozenTree(m))return unavailable();
    const e={manifest:m};pending=e;
    const r=await producer.refresh();
    if(r.status!=='PUBLISHED'||epoch!==generation||!live(e))return unavailable();
    const bundle=producer.readCurrentBundle(bound);if(!bundle||bundle.scope.revision!==r.revision)return unavailable();
    const expiry=new Date(Math.min(Date.parse(m.expiresAt),Date.parse(bundle.expiresAt))).toISOString();
    const proofs=m.members.filter(member=>member.detail!==null).map(member=>({verified:member.detail?.verified===true,scope:bundle.scope,productId:member.productId,variantId:member.variantId,providerId:member.providerId,evidenceId:m.evidenceId,observedAt:m.observedAt,expiresAt:expiry,rowDigest:member.detail?.rowDigest,format:member.detail?.format,fields:member.detail?.fields,references:member.detail?.references}));
    if(await proofIndex.publish({verified:true,scope:bundle.scope,evidenceId:m.evidenceId,observedAt:m.observedAt,expiresAt:expiry,proofs})!==true||epoch!==generation||!live(e)||producer.readCurrentBundle(bound)!==bundle)return unavailable();
    e.scope=bundle.scope;published=e;pending=null;return r;
   }catch{return unavailable()}finally{if(!published)invalidate();flight=null}
  });return flight;
 }
 return Object.freeze({source,catalogProofIndex:Object.freeze({bindRequest}),currentScope,refresh,invalidate});
}
