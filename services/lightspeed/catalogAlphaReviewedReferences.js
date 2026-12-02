// Bind independently reviewed references in the existing immutable manifest to
// the revision published by the paired Catalog lifecycle. No evidence issuance,
// provider, persistence, policy grant or client-supplied revision authority.
import {isDeepStrictEqual as equal} from 'node:util';
const baseKeys=['tenant','environment','location','sourceRef'];
const scopeKeys=[...baseKeys,'revision'];
const ops=['catalog.categories','catalog.brands','catalog.tags','catalog.suppliers','catalog.customFields','catalog.productCustomFields'];
const values=ops[5];
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const literal=x=>typeof x==='string'&&x.length<=256&&x.trim().length>0&&!/[\x00-\x1f\x7f]/u.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const utc=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const inputOK=(op,x)=>ops.includes(op)&&(op===values?exact(x,['id','variantId'])&&id(x.id)&&(x.variantId===null||id(x.variantId)):exact(x,[]));
const key=(op,x)=>JSON.stringify([op,...(op===values?[x.id,x.variantId]:[])]);
const scopeOK=x=>exact(x,scopeKeys)&&scopeKeys.every(k=>literal(x[k]))&&x.environment==='test';
const proofKeys=['verified','operation','input','providerInput','rawDigest','attemptedPathDigests','evidenceId','observedAt','expiresAt','complete','data'];
// Supply the SAME readReviewedManifest callback used by lifecycle, and its
// currentScope. Pointer guarantees recursively frozen independently reviewed JSON.
export function createCatalogAlphaReviewedReferences({readReviewedManifest,currentScope,maxProofs,clock=Date.now}={}){
 if([readReviewedManifest,currentScope,clock].some(f=>typeof f!=='function')||!Number.isSafeInteger(maxProofs)||maxProofs<1||maxProofs>50005)throw TypeError('Explicit paired manifest/lifecycle and proof limit required');
 let cached=null,index=null;
 const clear=()=>{cached=null;index=null;return null};
 function selectManifest(scope){
  const base=Object.fromEntries(baseKeys.map(k=>[k,scope[k]]));
  const m=readReviewedManifest(base);
  return m?.verified===true&&Object.isFrozen(m)&&equal(m.scope,base)&&utc(m.observedAt)&&utc(m.expiresAt)?m:null;
 }
 function readReviewedReference(q){
  try{
   if(!exact(q,['operation','input','scope'])||!inputOK(q.operation,q.input)||!scopeOK(q.scope))return null;
   // The server lifecycle owns the revision; never accept a caller's scope alone.
   const scope=currentScope();if(!scopeOK(scope)||!equal(q.scope,scope))return clear();
   const m=selectManifest(scope);if(!m||!equal(currentScope(),scope))return clear();
   const t=clock();if(!Number.isSafeInteger(t)||t<Date.parse(m.observedAt)||t>=Date.parse(m.expiresAt))return clear();
   if(m!==cached){
    const rows=m.referenceProofs;
    if(!Array.isArray(rows)||!Object.isFrozen(rows)||rows.length>maxProofs)return clear();
    const next=new Map();
    for(const p of rows){
     if(!exact(p,proofKeys)||!Object.isFrozen(p)||p.verified!==true||!inputOK(p.operation,p.input)||!inputOK(p.operation,p.providerInput)||!digest(p.rawDigest)||!Array.isArray(p.attemptedPathDigests)||p.attemptedPathDigests.length<1||p.attemptedPathDigests.length>60||!p.attemptedPathDigests.every(digest)||!literal(p.evidenceId)||!utc(p.observedAt)||!utc(p.expiresAt)||Date.parse(p.observedAt)>=Date.parse(p.expiresAt)||Date.parse(p.expiresAt)>Date.parse(m.expiresAt)||typeof p.complete!=='boolean'||!Array.isArray(p.data)||p.data.length>500)return clear();
     const k=key(p.operation,p.input);if(next.has(k))return clear();next.set(k,p);
    }
    cached=m;index=next;
   }
   const p=index.get(key(q.operation,q.input));if(!p||!equal(p.input,q.input)||t<Date.parse(p.observedAt)||t>=Date.parse(p.expiresAt))return null;
   const result=structuredClone({...p,scope});
   if(!equal(currentScope(),scope)||selectManifest(scope)!==m||!equal(currentScope(),scope))return clear();
   const after=clock();if(!Number.isSafeInteger(after)||after<t||after>=Date.parse(p.expiresAt)||after>=Date.parse(m.expiresAt))return clear();
   return result;
  }catch{return clear()}
 }
 return Object.freeze({readReviewedReference});
}
