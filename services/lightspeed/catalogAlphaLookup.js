// Internal Catalog callbacks for Core Alpha reads. No transport, auth service or mount.
import {createJanuaryCatalogLookup} from './catalogJanuaryLookup.js';
const keys=['tenant','environment','location','sourceRef','revision'];
const text=v=>typeof v==='string'&&v.length<=256&&v.trim().length>0&&!/[\u0000-\u001f\u007f]/u.test(v);
const same=(a,b)=>keys.every(k=>text(a?.[k])&&a[k]===b?.[k]);
const instant=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const operations=new Set(['catalog.lookup','catalog.name','catalog.selection']);
const scopeOf=s=>Object.freeze(Object.fromEntries(keys.map(k=>[k,s[k]])));
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const frozenTree=x=>x===null||typeof x!=='object'||(Object.isFrozen(x)&&Object.values(x).every(frozenTree));
// Core constructs this adapter per request. Share ONLY the immutable resolver
// with other instances using the SAME stable trusted source callback. Weak keys
// isolate independent source readers and allow their caches to be collected.
// One current index per reader; use a stable reader per admitted base scope.
const resolverCaches=new WeakMap();
// readCurrent independently verifies an immutable current snapshot on each call.
// The SAME object and observation time must remain bound to a revision.
// authorizeProjection is the approved whole-set field/target authority.
export function createCatalogAlphaLookup({readCurrent,authorizeProjection}={}){
 if(typeof readCurrent!=='function'||typeof authorizeProjection!=='function')throw TypeError('Trusted source and projection callbacks required');
 let shared=resolverCaches.get(readCurrent);
 if(!shared){shared={entry:null};resolverCaches.set(readCurrent,shared)}
 async function current(scope){
  if(scope?.environment!=='test'||!same(scope,scope))return null;
  try{
   const e=await readCurrent(scopeOf(scope));
   if(e?.verified!==true||!same(scope,e.snapshot)||!instant(e.observedAt))return null;
   const cache=shared.entry;
   if(cache&&same(cache.scope,scope)){
    if(cache.snapshot!==e.snapshot||cache.observedAt!==e.observedAt)return null;
    return cache;
   }
   if(!frozenTree(e.snapshot))return null;
   const entry=Object.freeze({scope:scopeOf(scope),snapshot:e.snapshot,observedAt:e.observedAt,lookup:createJanuaryCatalogLookup(e.snapshot)});
   shared.entry=entry;
   return entry;
  }catch{return null}
 }
 async function getLookup(scope){return (await current(scope))?.lookup??null}
 async function admit({operation,input,raw,authority}={}){
  if(!operations.has(operation)||!text(authority?.binding))return null;
  const c=await current(authority.scope);if(!c)return null;
  try{
   const q={...input,...c.scope};
   const result=operation==='catalog.lookup'?c.lookup.resolve(q):operation==='catalog.name'?c.lookup.searchName({...c.scope,name:input.q,limit:input.limit,...(input.matchFields===undefined?{}:{matchFields:input.matchFields})}):c.lookup.verifySelection(q);
   if(!same(result.scope,raw?.scope)||!equal(result,raw))return null;
   const data={status:result.status,complete:result.complete,candidates:result.candidates};
   // Pass detached JSON-compatible values; no local permission or filtered fallback.
   const detached=JSON.parse(JSON.stringify({operation,input,authority,data}));
   if(await authorizeProjection(detached)!==true)return null;
   const after=await current(authority.scope);if(after!==c)return null;
   return {verified:true,revision:c.scope.revision,complete:data.complete,observedAt:c.observedAt,data:JSON.parse(JSON.stringify(data))};
  }catch{return null}
 }
 return Object.freeze({getLookup,admit});
}
