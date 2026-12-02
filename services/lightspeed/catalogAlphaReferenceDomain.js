// Catalog owner: request-local admission over Core receipt and independent reviewed source.
// No provider, policy issuer, storage, route, or raw schema inference.
import {isDeepStrictEqual as equal} from 'node:util';
const ops=['catalog.categories','catalog.brands','catalog.tags','catalog.suppliers','catalog.customFields','catalog.productCustomFields'];
const values=ops[5],definitions=ops[4],categories=ops[0];
const keys=['tenant','environment','location','sourceRef','revision'];
const plain=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
const exact=(x,ks)=>plain(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const text=x=>typeof x==='string'&&x.length>0&&x.length<=16384&&!x.includes('\0');
const literal=x=>text(x)&&x.length<=256&&x.trim().length>0&&!/[\x00-\x1f\x7f]/.test(x);
const utc=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const scopeOK=x=>exact(x,keys)&&keys.every(k=>literal(x[k]))&&x.environment==='test';
const inputOK=(op,x)=>ops.includes(op)&&(op===values?exact(x,['id','variantId'])&&id(x.id)&&(x.variantId===null||id(x.variantId)):exact(x,[]));
const scalar=x=>x===null||typeof x==='boolean'||typeof x==='string'&&x.length<=16384&&!x.includes('\0');
function validData(op,data,complete){
 if(!Array.isArray(data)||data.length>500)return false;
 const seen=new Map();
 for(const r of data){
  const key=op===values||op===definitions?'definitionId':'id';
  if(!plain(r)||!id(r[key])||seen.has(r[key]))return false;
  if(op===values){if(!exact(r,[key,'value'])||!scalar(r.value))return false;}
  else if(op===definitions){if(!exact(r,[key,'name','title','type'])||!text(r.name)||!(r.title===null||text(r.title))||!text(r.type))return false;}
  else if(op===categories){if(!exact(r,[key,'name','parentId'])||!text(r.name)||!(r.parentId===null||id(r.parentId)))return false;}
  else if(!exact(r,[key,'name'])||!text(r.name))return false;
  seen.set(r[key],r);
 }
 if(op===categories)for(const r of data){
  const visited=new Set([r.id]);let next=r.parentId;
  while(next!==null){if(visited.has(next))return false;visited.add(next);const parent=seen.get(next);if(!parent){if(complete)return false;break}next=parent.parentId;}
 }
 return true;
}
// readReviewedReference is selected by exact operation/input/scope ONLY. It must
// independently establish normalized rows, coverage, mapping and expected retrieval
// digests. Never build proof by echoing the current response/receipt. Host owns
// currentness/withdrawal, provenance and independent source review.
export function createCatalogAlphaReferenceDomain({fingerprint,readRetrievalReceipt,readReviewedReference,readMapping,authorizeProjection,clock=Date.now,maxAgeMs=300000}={}){
 if([fingerprint,readRetrievalReceipt,readReviewedReference,readMapping,authorizeProjection,clock].some(f=>typeof f!=='function')||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<1)throw TypeError('Trusted reference proof callbacks required');
 let pending=null,closed=false,busy=false;
 const close=()=>{closed=true;pending=null};
 const snapshot=x=>{fingerprint(x);return structuredClone(x)};
 async function verify(q){
  const {operation,input,authority,rawDigest}=q,scope=authority.scope;
  if(!inputOK(operation,input)||!exact(authority,['binding','scope'])||!literal(authority.binding)||!scopeOK(scope)||!digest(rawDigest))return null;
  const selector={operation,input,scope};
  const proof=snapshot(await readReviewedReference(snapshot(selector)));
  const receipt=snapshot(await readRetrievalReceipt({...snapshot(selector),rawDigest}));
  const now=clock();
  if(!exact(proof,['verified','operation','input','scope','providerInput','rawDigest','attemptedPathDigests','evidenceId','observedAt','expiresAt','complete','data'])||proof.verified!==true||!equal({operation:proof.operation,input:proof.input,scope:proof.scope},selector)||proof.rawDigest!==rawDigest||!literal(proof.evidenceId)||typeof proof.complete!=='boolean'||!validData(operation,proof.data,proof.complete)||!utc(proof.observedAt)||!utc(proof.expiresAt)||!Number.isSafeInteger(now)||Date.parse(proof.observedAt)>now||now-Date.parse(proof.observedAt)>maxAgeMs||now>=Date.parse(proof.expiresAt))return null;
  if(!exact(receipt,['operation','input','providerInput','scope','binding','rawDigest','attemptedPathDigests','retrievedAt'])||!equal({operation:receipt.operation,input:receipt.input,scope:receipt.scope},selector)||receipt.binding!==authority.binding||receipt.rawDigest!==rawDigest||!equal(receipt.providerInput,proof.providerInput)||!Array.isArray(proof.attemptedPathDigests)||proof.attemptedPathDigests.length<1||proof.attemptedPathDigests.length>60||!proof.attemptedPathDigests.every(digest)||!equal(receipt.attemptedPathDigests,proof.attemptedPathDigests)||!utc(receipt.retrievedAt)||Date.parse(receipt.retrievedAt)<Date.parse(proof.observedAt)||Date.parse(receipt.retrievedAt)>now)return null;
  let mapping=null;
  if(operation===values){
   mapping=snapshot(await readMapping({scope:snapshot(scope),canonicalId:input.id,variantId:input.variantId}));
   if(mapping?.verified!==true||!equal(mapping.scope,scope)||mapping.canonicalId!==input.id||mapping.variantId!==input.variantId||!id(mapping.providerId)||!equal(proof.providerInput,{id:mapping.providerId,variantId:input.variantId}))return null;
  }else if(!equal(proof.providerInput,input))return null;
  if(closed||clock()>=Date.parse(proof.expiresAt))return null;
  return {proof,receipt,mapping};
 }
 async function admit(q){
  if(closed||busy||pending){close();return null}busy=true;
  try{
   const original=snapshot({operation:q.operation,input:q.input,authority:q.authority,rawDigest:fingerprint(q.raw)}),first=await verify(original);if(!first)return null;
   const p=first.proof,projection={revision:p.scope.revision,complete:p.complete,observedAt:p.observedAt,data:p.data};
   if(await authorizeProjection(snapshot({operation:original.operation,input:original.input,authority:original.authority,verified:true,...projection}))!==true)return null;
   const after=await verify(original);if(closed||!equal(first,after))return null;
   pending={original,first,projection};return snapshot({verified:true,...projection});
  }catch{return null}finally{busy=false;if(!pending)close()}
 }
 async function confirmDisclosure(q){
  if(closed||busy||!pending){close();return false}busy=true;
  try{const p=pending;if(!equal({operation:q.operation,input:q.input,authority:q.authority},{operation:p.original.operation,input:p.original.input,authority:p.original.authority})||!equal(q.projection,p.projection))return false;return !closed&&equal(p.first,await verify(p.original))&&!closed;}catch{return false}finally{close();busy=false}
 }
 return Object.freeze({admissions:Object.freeze(Object.fromEntries(ops.map(op=>[op,q=>q?.operation===op?admit(q):(close(),null)]))),mappings:Object.freeze({}),confirmDisclosure,close});
}
