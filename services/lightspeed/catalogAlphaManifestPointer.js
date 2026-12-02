// Host-only local adapter for independently reviewed manifest events. No issuer,
// grant, transport, durable event store or public endpoint is introduced here.
import {isDeepStrictEqual as equal} from 'node:util';
const keys=['tenant','environment','location','sourceRef'];
const text=x=>typeof x==='string'&&x.length<=256&&x.trim().length>0&&!/[\u0000-\u001f\u007f]/u.test(x);
const same=(a,b)=>keys.every(k=>text(a?.[k])&&a[k]===b?.[k]);
const utc=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const positive=x=>Number.isSafeInteger(x)&&x>0;
// Validate a bounded immutable plain-JSON tree once per event, not per scan.
function immutable(x,maxNodes,maxBytes){
 let nodes=0,bytes=0;const ancestors=new Set();
 function visit(v,depth){
  if(++nodes>maxNodes||depth>64)return false;
  if(v===null||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v)||typeof v==='string'){
   bytes+=Buffer.byteLength(JSON.stringify(v));return bytes<=maxBytes;
  }
  if(!v||typeof v!=='object'||ancestors.has(v)||!Object.isFrozen(v)||Object.getPrototypeOf(v)!==(Array.isArray(v)?Array.prototype:Object.prototype))return false;
  ancestors.add(v);const ds=Object.getOwnPropertyDescriptors(v),ks=Reflect.ownKeys(ds);
  const ok=(!Array.isArray(v)||ks.length===v.length+1&&Object.keys(v).every((k,i)=>k===String(i)))&&ks.every(k=>{
   if(Array.isArray(v)&&k==='length')return true;
   if(typeof k!=='string'||!ds[k].enumerable||!Object.hasOwn(ds[k],'value'))return false;
   bytes+=Buffer.byteLength(JSON.stringify(k))+2;return bytes<=maxBytes&&visit(ds[k].value,depth+1);
  });ancestors.delete(v);return ok;
 }
 return visit(x,0);
}
export function createCatalogAlphaManifestPointer({scope,invalidateSource,clock=Date.now,initialSequence=0,maxEvents,maxRows,maxNodes,maxBytes,maxAgeMs}={}){
 if(scope?.environment!=='test'||!same(scope,scope)||typeof invalidateSource!=='function'||typeof clock!=='function'||!Number.isSafeInteger(initialSequence)||initialSequence<0||![maxEvents,maxRows,maxNodes,maxBytes,maxAgeMs].every(positive)||maxRows>50000)throw TypeError('Explicit test scope, ordered event bounds and source invalidation required');
 const bound=Object.freeze(Object.fromEntries(keys.map(k=>[k,scope[k]])));
 let sequence=initialSequence,watermark=initialSequence,current=null,last=null,events=0,busy=false,epoch=0,lastTime=-Infinity;
 const retired=new Set();
 const result=status=>Object.freeze({status,sequence,watermark});
 function now(){const t=clock();if(!Number.isSafeInteger(t)||t<lastTime)throw Error('CLOCK_UNAVAILABLE');lastTime=t;return t}
 const validTime=(m,t)=>utc(m?.observedAt)&&utc(m?.expiresAt)&&Date.parse(m.observedAt)<=t&&Date.parse(m.observedAt)<Date.parse(m.expiresAt);
 const fresh=m=>{const t=now();return validTime(m,t)&&t<Date.parse(m.expiresAt)&&t-Date.parse(m.observedAt)<=maxAgeMs};
 function suspend(){epoch++;current=null;try{const r=invalidateSource();return r===undefined||r===true}catch{return false}}
 function readReviewedManifest(q){
  if(!same(bound,q)||!current)return null;
  try{if(fresh(current))return current}catch{}
  suspend();return null;
 }
 // The trusted host supplies the independently reviewed, immutable event; this
 // function validates ordering and consistency, NOT provenance or authenticity.
 function applyEvent(e){
  if(busy||!same(bound,e?.scope)||e?.verified!==true||!positive(e.sequence))return result('INVALID_EVENT');
  busy=true;
  try{
   if(e.sequence<sequence)return result('STALE');
   if(!immutable(e,maxNodes,maxBytes)){suspend();return result('INVALID_EVENT')}
   if(e.sequence>sequence+1){watermark=Math.max(watermark,e.sequence);suspend();return result('GAP')}
   if(e.sequence===sequence){if(last&&equal(e,last))return result('DUPLICATE');suspend();return result('CONFLICT')}
   if(events>=maxEvents){suspend();return result('LIMIT')}
   const m=e.manifest,catchingUp=e.sequence<watermark;
   if(e.kind==='PUBLISH'){
    if(m?.verified!==true||!same(bound,m.scope)||!text(m.evidenceId)||retired.has(m.evidenceId)||!(catchingUp?validTime(m,now()):fresh(m))||!Array.isArray(m.members)||m.members.length>maxRows){suspend();return result('INVALID_EVENT')}
   }else if(e.kind!=='WITHDRAW'||m!==null){suspend();return result('INVALID_EVENT')}
   // Withdraw before advancing the cursor. No late publication if the trusted
   // invalidation callback failed or re-entered suspension.
   const generation=epoch+1;if(!suspend()||epoch!==generation)return result('UNAVAILABLE');
   if(m&&!catchingUp&&!fresh(m))return result('UNAVAILABLE');
   sequence=e.sequence;watermark=Math.max(watermark,sequence);events++;last=e;
   if(m)retired.add(m.evidenceId);
   if(sequence<watermark)return result('CATCHING_UP');
   current=m;return result(m?'PUBLISHED':'WITHDRAWN');
  }catch{suspend();return result('UNAVAILABLE')}finally{busy=false}
 }
 return Object.freeze({applyEvent,readReviewedManifest,suspend});
}
