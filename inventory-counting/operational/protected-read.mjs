// Count read-only browser consumer of the existing Core hc.alpha.read/1 routes.
// Host selects released operations; no fallback, credentials, counting or authority.
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const literal=x=>typeof x==='string'&&x.length<=256&&x.trim().length>0&&!/[\x00-\x1f\x7f]/.test(x);
const pair=x=>x&&id(x.productId)&&Object.hasOwn(x,'variantId')&&(x.variantId===null||id(x.variantId));
const exactPair=x=>pair(x)&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===2;
const same=(a,b)=>a.productId===b.productId&&a.variantId===b.variantId;
const pick=x=>({productId:x.productId,variantId:x.variantId});
const need=(ok,code='INVALID_CORE_READ')=>{if(!ok)throw Error(code)};
const kinds=Object.freeze(['STORE_TAG','SKU','UPC','EAN','ISBN','GTIN','ALIAS','CUSTOM','ITF','JAN']);
export const protectedLookupKinds=kinds;
const path=(p,q)=>'/api/hc/v1/'+p+'?'+new URLSearchParams(q);
const targetQuery=t=>({productId:t.productId,variantId:t.variantId??''});
const statuses=new Set(['EXACT_UNIQUE','AMBIGUOUS','NO_MATCH','INCOMPLETE','UNAVAILABLE','CANDIDATES','VERIFIED_SELECTION']);
function envelope(r){
 need(r?.status===200,[401,403].includes(r?.status)?'SESSION_REQUIRED':'READ_UNAVAILABLE');
 const b=r.body;need(b?.version==='hc.alpha.read/1'&&b.readOnly===true&&literal(b.revision)&&typeof b.complete==='boolean'&&typeof b.observedAt==='string'&&Number.isFinite(Date.parse(b.observedAt))&&new Date(b.observedAt).toISOString()===b.observedAt&&Object.hasOwn(b,'data'));return b;
}
function candidates(b,mode){
 const d=b.data;need(d&&statuses.has(d.status)&&d.complete===b.complete&&Array.isArray(d.candidates)&&d.candidates.length<=100&&d.candidates.every(c=>pair(c)&&literal(c.name)&&(!Object.hasOwn(c,'active')||typeof c.active==='boolean'))&&new Set(d.candidates.map(c=>JSON.stringify([c.productId,c.variantId]))).size===d.candidates.length);
 need(!(d.status==='AMBIGUOUS'&&d.candidates.length<2)&&!(['EXACT_UNIQUE','VERIFIED_SELECTION'].includes(d.status)&&(!b.complete||d.candidates.length!==1))&&!(d.status==='NO_MATCH'&&(!b.complete||d.candidates.length))&&!(['INCOMPLETE','UNAVAILABLE'].includes(d.status)&&b.complete)&&!(mode==='name'&&['EXACT_UNIQUE','VERIFIED_SELECTION'].includes(d.status))&&!(mode!=='selection'&&d.status==='VERIFIED_SELECTION'));
 return {status:d.status,complete:b.complete,revision:b.revision,candidates:d.candidates.map(c=>({...pick(c),name:c.name,active:c.active??null}))};
}
function detail(b,t){const d=b.data;need(pair(d)&&same(d,t),'TARGET_MISMATCH');for(const k of ['name','sku'])need(!Object.hasOwn(d,k)||d[k]===null||typeof d[k]==='string');return {...pick(d),name:d.name??null,sku:d.sku??null,revision:b.revision,complete:b.complete,observedAt:b.observedAt};}
export function createProtectedCountRead({get,mode='pin-only',reviewedReadTarget}={}){
 need(typeof get==='function'&&['pin-only','reviewed','catalog'].includes(mode)&&(mode==='reviewed'?exactPair(reviewedReadTarget):reviewedReadTarget===undefined),'PROTECTED_HOST_REQUIRED');
 const target=mode==='reviewed'?Object.freeze(pick(reviewedReadTarget)):null;
 let closed=false,epoch=0,prior=null,attempted=false;
 const clear=()=>{epoch++;prior=null};
 const guard=e=>need(!closed&&e===epoch,'STALE_REQUEST');
 async function read(p,e){guard(e);const r=await get(p);guard(e);return envelope(r)}
 async function reviewed(){need(mode==='reviewed'&&!closed&&!attempted,'READ_UNAVAILABLE');attempted=true;const e=++epoch;return detail(await read(path('products/'+target.productId,{variantId:target.variantId??''}),e),target)}
 async function lookup({kind,value,namespace}={}){
  clear();need(mode==='catalog'&&!closed&&literal(value)&&['exact','name'].includes(kind)&&(kind==='exact'?kinds.includes(namespace):namespace===undefined),'LOOKUP_UNAVAILABLE');const e=epoch;
  const b=await read(kind==='exact'?path('catalog/lookup',{value,kind:namespace}):path('catalog/search',{q:value,limit:'100'}),e);prior=candidates(b,kind);return structuredClone(prior);
 }
 async function select(t){
  const p=prior;need(mode==='catalog'&&!closed&&exactPair(t)&&p&&['EXACT_UNIQUE','AMBIGUOUS','CANDIDATES'].includes(p.status)&&p.candidates.some(c=>same(c,t)&&c.active===true),'EXPLICIT_ACTIVE_CANDIDATE_REQUIRED');const e=++epoch;
  try{const b=await read(path('catalog/selection',targetQuery(t)),e),s=candidates(b,'selection');need(s.revision===p.revision&&['EXACT_UNIQUE','VERIFIED_SELECTION'].includes(s.status)&&same(s.candidates[0],t)&&s.candidates[0].active===true,'SELECTION_NOT_VERIFIED');const d=await read(path('products/'+t.productId,{variantId:t.variantId??''}),e);need(d.revision===s.revision,'STALE_REVISION');return detail(d,t)}catch(err){if(e===epoch)clear();throw err}
 }
 return Object.freeze({mode,target,reviewed,lookup,select,clear,dispose(){closed=true;clear()}});
}
