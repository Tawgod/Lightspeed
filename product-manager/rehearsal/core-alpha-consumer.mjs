// Product Manager consumer of Core hc.alpha.read/1. No provider, session issuer,
// endpoint mount, credentials, production URL, or mutation. Inject approved GET port.
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const literal=x=>typeof x==='string'&&x.length<=256&&x.trim().length>0&&!/[\x00-\x1f\x7f]/.test(x);
const member=x=>x&&id(x.productId)&&Object.hasOwn(x,'variantId')&&(x.variantId===null||id(x.variantId));
const same=(a,b)=>a.productId===b.productId&&a.variantId===b.variantId;
const clone=structuredClone;
const namespaces=new Set(['STORE_TAG','SKU','UPC','EAN','ISBN','GTIN','SUPPLIER_SKU','MANUFACTURER_PART','ALIAS','CUSTOM','ITF','JAN']);
// Current protected Core exact lookup only admits explicit unscoped namespaces.
const lookupNamespaces=new Set([...namespaces].filter(k=>k!=='SUPPLIER_SKU'&&k!=='MANUFACTURER_PART'));
const statuses=new Set(['EXACT_UNIQUE','AMBIGUOUS','NO_MATCH','INCOMPLETE','UNAVAILABLE','CANDIDATES','VERIFIED_SELECTION']);
const path=(p,q={})=>'/api/hc/v1/'+p+(Object.keys(q).length?'?'+new URLSearchParams(q):'');
const targetParams=t=>({productId:t.productId,variantId:t.variantId??''});
const decimal=x=>typeof x==='string'&&/^-?\d+(?:\.\d+)?$/.test(x);
function envelope(r){if(r?.status!==200){throw Error(r?.status===403?'DENIED':r?.status===401?'SESSION_REQUIRED':'UNAVAILABLE');}const b=r.body;if(b?.version!=='hc.alpha.read/1'||b.readOnly!==true||!literal(b.revision)||typeof b.complete!=='boolean'||typeof b.observedAt!=='string'||!Number.isFinite(Date.parse(b.observedAt))||new Date(b.observedAt).toISOString()!==b.observedAt||!Object.hasOwn(b,'data'))throw Error('INVALID_ENVELOPE');return b;}
function candidates(b,kind){const d=b.data;if(!d||!statuses.has(d.status)||d.complete!==b.complete||!Array.isArray(d.candidates)||d.candidates.some(c=>!member(c)||!literal(c.name)||('active'in c&&typeof c.active!=='boolean'))||new Set(d.candidates.map(c=>JSON.stringify([c.productId,c.variantId]))).size!==d.candidates.length)throw Error('INVALID_LOOKUP');if(d.status==='AMBIGUOUS'&&d.candidates.length<2||(d.status==='EXACT_UNIQUE'||d.status==='VERIFIED_SELECTION')&&(!b.complete||d.candidates.length!==1)||d.status==='NO_MATCH'&&(!b.complete||d.candidates.length)||['INCOMPLETE','UNAVAILABLE'].includes(d.status)&&b.complete||kind==='name'&&['EXACT_UNIQUE','VERIFIED_SELECTION'].includes(d.status)||kind!=='selection'&&d.status==='VERIFIED_SELECTION')throw Error('INVALID_LOOKUP');return {status:d.status,complete:b.complete,revision:b.revision,candidates:d.candidates.map(c=>({productId:c.productId,variantId:c.variantId,name:c.name,...('active'in c?{active:c.active}:{})}))};}
function money(v){if(v==null)return null;if(!decimal(v.amount)||!/^[A-Z]{3}$/.test(v.currency)||!literal(v.basis))throw Error('INVALID_MONEY');return {amount:v.amount,currency:v.currency,basis:v.basis};}
function product(b,t){const d=b.data;if(!member(d)||!same(d,t))throw Error('TARGET_MISMATCH');const out={productId:d.productId,variantId:d.variantId,revision:b.revision,complete:b.complete,observedAt:b.observedAt};for(const k of ['name','sku','description','categoryId','brandId'])if(Object.hasOwn(d,k)){if(d[k]!==null&&typeof d[k]!=='string')throw Error('INVALID_PRODUCT');out[k]=d[k];}for(const k of ['retail','wholesale'])if(Object.hasOwn(d,k))out[k]=money(d[k]);if(Object.hasOwn(d,'identifiers')){if(!Array.isArray(d.identifiers)||d.identifiers.some(x=>!x||!namespaces.has(x.kind)||!literal(x.value)))throw Error('INVALID_IDENTIFIERS');out.identifiers=d.identifiers.map(x=>({kind:x.kind,value:x.value}));}if(Object.hasOwn(d,'supplierLinks')){if(!Array.isArray(d.supplierLinks)||d.supplierLinks.some(x=>!id(x?.supplierId)))throw Error('INVALID_SUPPLIERS');out.supplierLinks=d.supplierLinks.map(x=>({supplierId:x.supplierId,...(typeof x.supplierCode==='string'?{supplierCode:x.supplierCode}:{}),...(Object.hasOwn(x,'cost')?{cost:money(x.cost)}:{})}));}if(Object.hasOwn(d,'tagIds')){if(!Array.isArray(d.tagIds)||!d.tagIds.every(id))throw Error('INVALID_TAGS');out.tagIds=[...d.tagIds];}return out;}
// First CR-05 product.read only. Host independently admits this target;
// this consumer does not confer lookup membership, edit or label authority.
export function createReviewedProductReadConsumer({get,target}={}){
 if(typeof get!=='function'||!target||Object.getPrototypeOf(target)!==Object.prototype||Reflect.ownKeys(target).length!==2||!['productId','variantId'].every(k=>Object.hasOwn(Object.getOwnPropertyDescriptor(target,k)??{},'value'))||!member(target))throw Error('REVIEWED_TARGET_REQUIRED');
 const admitted=Object.freeze({productId:target.productId,variantId:target.variantId});
 let closed=false,attempted=false;
 async function read(){
  if(closed||attempted)throw Error('REVIEWED_READ_NOT_AVAILABLE');
  attempted=true;
  const response=await get(path('products/'+admitted.productId,{variantId:admitted.variantId??''}));
  if(closed)throw Error('STALE_REQUEST');
  return clone(product(envelope(response),admitted));
 }
 return Object.freeze({target:admitted,read,dispose(){closed=true;}});
}
export function createCoreAlphaConsumer({get,environment}={}){
 if(environment!=='test')throw Error('APPROVED_TEST_PORT_REQUIRED');
 return createProductManagerReadConsumer({get});
}
// Host injects an already protected shared GET port. This does not establish
// authorization, session admission, actual source coverage or write capability.
export function createProductManagerReadConsumer({get}={}){
 if(typeof get!=='function')throw Error('PROTECTED_READ_PORT_REQUIRED');
 let generation=0,search=null,selected=null,draft=null,categoryProof=null;
 const clear=()=>{generation++;search=selected=draft=categoryProof=null;};
 async function read(p,epoch){const b=envelope(await get(p));if(epoch!==generation)throw Error('STALE_REQUEST');return b;}
 async function lookup({kind,value,namespace}={}){clear();const epoch=generation;if(!literal(value)||!['exact','name'].includes(kind)||(kind==='exact'?!lookupNamespaces.has(namespace):namespace!==undefined))throw Error('INVALID_QUERY');const b=await read(kind==='exact'?path('catalog/lookup',{value,...(namespace?{kind:namespace}:{})}):path('catalog/search',{q:value,limit:'100'}),epoch);search=candidates(b,kind);return clone(search);}
 async function select(t){const prior=search;selected=draft=categoryProof=null;const epoch=++generation;if(!member(t)||!prior||!prior.candidates.some(c=>same(c,t))||!['EXACT_UNIQUE','CANDIDATES','AMBIGUOUS'].includes(prior.status))throw Error('EXPLICIT_CANDIDATE_REQUIRED');try{const v=await read(path('catalog/selection',targetParams(t)),epoch),result=candidates(v,'selection');if(v.revision!==prior.revision||!['EXACT_UNIQUE','VERIFIED_SELECTION'].includes(result.status)||!same(result.candidates[0],t))throw Error('SELECTION_NOT_VERIFIED');const b=await read(path('products/'+t.productId,{variantId:t.variantId??''}),epoch);if(b.revision!==v.revision)throw Error('STALE_REVISION');selected=product(b,t);return clone(selected);}catch(e){if(epoch===generation)clear();throw e;}}
 function parseReferences(b){
  if(!Array.isArray(b.data)||b.data.some(x=>!id(x?.id)||!literal(x.name))||new Set(b.data.map(x=>x.id)).size!==b.data.length)throw Error('INVALID_REFERENCE');
  return {revision:b.revision,complete:b.complete,items:b.data.map(x=>({id:x.id,name:x.name,...(id(x.parentId)?{parentId:x.parentId}:{})}))};
 }
 async function references(kind){
  if(!['categories','brands','tags','suppliers'].includes(kind))throw Error('INVALID_REFERENCE');
  const epoch=generation;if(kind==='categories')categoryProof=null;
  try{const b=await read(path(kind),epoch);if(epoch!==generation)throw Error('STALE_REQUEST');if((selected&&selected.revision!==b.revision)||(search&&search.revision!==b.revision))throw Error('STALE_REVISION');const r=parseReferences(b);
   if(kind==='categories'&&selected?.complete&&r.complete)categoryProof={epoch,revision:r.revision,productId:selected.productId,variantId:selected.variantId,ids:r.items.map(i=>i.id)};
   return r;
  }catch(e){if(epoch===generation)clear();throw e;}
 }
 async function confirmCategoryIds(proposals,revision,epoch){
  const ids=proposals.filter(p=>p.field==='categoryId').map(p=>p.proposed);
  const b=await read(path('categories'),epoch),r=parseReferences(b);
  if(epoch!==generation)throw Error('STALE_REQUEST');
  if(!r.complete||r.revision!==revision||ids.some(x=>!id(x)||!r.items.some(i=>i.id===x)))throw Error('STALE_REVISION');
 }
 // Existing Core C2 custom-field routes. Values are independently authorized and
 // must never be inferred from definitions or absent values. No field writes here.
 async function customFields(kind){
  if(!['definitions','values'].includes(kind)||kind==='values'&&!selected)throw Error('EXPLICIT_SELECTION_REQUIRED');
  const target=selected,epoch=generation;
  try{const b=await read(kind==='definitions'?path('catalog/custom-fields'):path('products/'+target.productId+'/custom-fields',{variantId:target.variantId??''}),epoch);
   if((target&&target.revision!==b.revision)||(search&&search.revision!==b.revision))throw Error('STALE_REVISION');
   if(!Array.isArray(b.data)||b.data.some(x=>!id(x?.definitionId))||new Set(b.data.map(x=>x.definitionId)).size!==b.data.length)throw Error('INVALID_CUSTOM_FIELDS');
   const items=b.data.map(x=>{
    if(kind==='values'){if(!Object.hasOwn(x,'value')||!(x.value===null||typeof x.value==='boolean'||typeof x.value==='string'&&x.value.length<=16384&&!x.value.includes('\0')))throw Error('INVALID_CUSTOM_FIELDS');return {definitionId:x.definitionId,value:x.value};}
    const out={definitionId:x.definitionId};for(const k of ['name','title','type'])if(Object.hasOwn(x,k)){if(typeof x[k]!=='string'||x[k].length>16384||x[k].includes('\0'))throw Error('INVALID_CUSTOM_FIELDS');out[k]=x[k];}return out;
   });return {revision:b.revision,complete:b.complete,observedAt:b.observedAt,...(kind==='values'?{productId:target.productId,variantId:target.variantId}:{}),items};
  }catch(e){if(epoch===generation)clear();throw e;}
 }
 // Refresh the exact selected target and original monetary observation immediately
 // before review. This is a read-only evidence check, not a writer admission or token.
 async function revalidate(){
  if(!draft||!selected)throw Error('PREVIEW_NOT_AVAILABLE');
  const prior=selected,proposal=clone(draft);selected=draft=categoryProof=null;const epoch=++generation;
  try{const v=await read(path('catalog/selection',targetParams(prior)),epoch),r=candidates(v,'selection');
   if(v.revision!==prior.revision||!['EXACT_UNIQUE','VERIFIED_SELECTION'].includes(r.status)||!same(r.candidates[0],prior))throw Error('STALE_REVISION');
   const b=await read(path('products/'+prior.productId,{variantId:prior.variantId??''}),epoch),d=product(b,prior);
   if(!d.complete||d.revision!==prior.revision||d.observedAt<prior.observedAt||JSON.stringify(d[proposal.field])!==JSON.stringify(proposal.original)||proposal.field==='wholesale'&&JSON.stringify(d.supplierLinks)!==JSON.stringify(prior.supplierLinks))throw Error('STALE_REVISION');
   if(proposal.field==='categoryId'){await confirmCategoryIds([proposal],d.revision,epoch);if(epoch!==generation)throw Error('STALE_REQUEST');}selected=d;draft={...proposal,revalidatedAt:d.observedAt};return clone(draft);
  }catch(e){if(epoch===generation)clear();throw e;}
 }
 // Read-only whole-shelf check. Each explicitly staged canonical target is read
 // once via selection/detail. No partial success, no execution authority, no retry.
 async function revalidateShelf(entries){
  const prior=search;
  if(!prior||!Array.isArray(entries)||!entries.length||entries.length>50)throw Error('PREVIEW_NOT_AVAILABLE');
  const proposals=clone(entries),groups=new Map(),keys=new Set();
  for(const p of proposals){
   if(!member(p)||p.status!=='PREVIEW_ONLY'||p.executionEnabled!==false||!['retail','wholesale','identifiers','name','sku','description','categoryId'].includes(p.field)||p.revision!==prior.revision||!prior.candidates.some(c=>same(c,p))||typeof p.observedAt!=='string'||!Number.isFinite(Date.parse(p.observedAt))||new Date(p.observedAt).toISOString()!==p.observedAt||!Object.hasOwn(p,'original'))throw Error('PREVIEW_NOT_AVAILABLE');
   const k=JSON.stringify([p.productId,p.variantId]),f=JSON.stringify([p.productId,p.variantId,p.field]);if(keys.has(f))throw Error('PREVIEW_NOT_AVAILABLE');keys.add(f);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(p);
  }
  const epoch=++generation;selected=draft=categoryProof=null;
  try{const checked=[];
   if(proposals.some(p=>p.field==='categoryId')){await confirmCategoryIds(proposals,prior.revision,epoch);if(epoch!==generation)throw Error('STALE_REQUEST');}
   for(const group of groups.values()){
    const t=group[0],v=await read(path('catalog/selection',targetParams(t)),epoch),r=candidates(v,'selection');
    if(v.revision!==prior.revision||!['EXACT_UNIQUE','VERIFIED_SELECTION'].includes(r.status)||!same(r.candidates[0],t))throw Error('STALE_REVISION');
    const b=await read(path('products/'+t.productId,{variantId:t.variantId??''}),epoch),d=product(b,t);
    if(!d.complete||d.revision!==prior.revision)throw Error('STALE_REVISION');
    for(const p of group){if(d.observedAt<p.observedAt||JSON.stringify(d[p.field])!==JSON.stringify(p.original)||p.field==='wholesale'&&JSON.stringify(d.supplierLinks)!==JSON.stringify(p.originalSupplierLinks))throw Error('STALE_REVISION');checked.push({...p,revalidatedAt:d.observedAt});}
   }
   return clone(checked);
  }catch(e){if(epoch===generation)clear();throw e;}
 }
 // Label queue entries are explicit prior selected observations, not lookup
 // candidates. Recheck each selected identity and saved label fields through Core.
 async function revalidateLabelTargets(entries){
  const prior=search;
  if(!prior||!Array.isArray(entries)||!entries.length||entries.length>50)throw Error('PREVIEW_NOT_AVAILABLE');
  const queue=clone(entries),keys=new Set();
  for(const t of queue){const k=JSON.stringify([t?.productId,t?.variantId]);if(!member(t)||keys.has(k)||t.revision!==prior.revision||!prior.candidates.some(c=>same(c,t))||!t.complete||typeof t.observedAt!=='string'||!Number.isFinite(Date.parse(t.observedAt))||!literal(t.sku)||!literal(t.name)||!t.retail)throw Error('PREVIEW_NOT_AVAILABLE');keys.add(k);}
  const epoch=++generation;selected=draft=categoryProof=null;
  try{const checked=[];for(const t of queue){
   const v=await read(path('catalog/selection',targetParams(t)),epoch),r=candidates(v,'selection');
   if(v.revision!==prior.revision||!['EXACT_UNIQUE','VERIFIED_SELECTION'].includes(r.status)||!same(r.candidates[0],t))throw Error('STALE_REVISION');
   const b=await read(path('products/'+t.productId,{variantId:t.variantId??''}),epoch),d=product(b,t);
   if(!d.complete||d.revision!==t.revision||d.observedAt<t.observedAt||d.sku!==t.sku||d.name!==t.name||JSON.stringify(d.retail)!==JSON.stringify(t.retail))throw Error('STALE_REVISION');
   checked.push({...d,quantity:t.quantity});
  }return clone(checked);}catch(e){if(epoch===generation)clear();throw e;}
 }
 function buildProposal(selected,field,value){
  // Description/category effects have not been released by the shared writer.
  if(['description','categoryId'].includes(field)){
   if(!selected?.complete||selected.variantId!==null||typeof selected[field]!=='string'||typeof value!=='string')throw Error('FIELD_PREVIEW_NOT_AVAILABLE');
   if(field==='description'&&(value.length>16384||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)))throw Error('INVALID_DESCRIPTION');
   if(field==='categoryId'&&!id(value))throw Error('CATEGORY_REFERENCE_REQUIRED');
   if(value===selected[field])throw Error('NO_CHANGE');
   return {status:'PREVIEW_ONLY',executionEnabled:false,capability:'UNSUPPORTED_EFFECT_PREVIEW_ONLY',authorization:'NOT_ESTABLISHED',productId:selected.productId,variantId:null,revision:selected.revision,observedAt:selected.observedAt,field,original:selected[field],proposed:value,restoration:{value:selected[field],requiresSeparateApproval:true}};
  }
  if(['name','sku'].includes(field)){
   if(!selected?.complete||selected.variantId!==null||!literal(selected[field])||!literal(value)||value.trim()!==value||selected[field].trim()!==selected[field])throw Error('STANDALONE_TEXT_REQUIRED');
   if(value===selected[field])throw Error('NO_CHANGE');
   return {status:'PREVIEW_ONLY',executionEnabled:false,capability:'STANDALONE_CANDIDATE',authorization:'NOT_ESTABLISHED',productId:selected.productId,variantId:null,revision:selected.revision,observedAt:selected.observedAt,field,original:selected[field],proposed:value,restoration:{value:selected[field],requiresSeparateApproval:true}};
  }
  if(!selected||!selected.complete||!['retail','wholesale'].includes(field)||!/^\d{1,12}(?:\.\d{1,2})?$/.test(value)||typeof value!=='string'||!selected[field]||!decimal(selected[field].amount))throw Error('PREVIEW_NOT_AVAILABLE');const old=selected[field];if(!/^\d{1,12}(?:\.\d{1,2})?$/.test(old.amount))throw Error('UNSUPPORTED_MONEY_PRECISION');const cents=x=>{let [a,b='']=x.split('.');return BigInt(a)*100n+BigInt(b.padEnd(2,'0'));};if(cents(value)===cents(old.amount))throw Error('NO_CHANGE');return {status:'PREVIEW_ONLY',executionEnabled:false,capability:'UNVERIFIED',authorization:'NOT_ESTABLISHED',productId:selected.productId,variantId:selected.variantId,revision:selected.revision,observedAt:selected.observedAt,field,original:clone(old),proposed:{...old,amount:value},restoration:{amount:old.amount,requiresSeparateApproval:true},...(field==='wholesale'?{supplierBinding:'UNVERIFIED',originalSupplierLinks:clone(selected.supplierLinks)}:{})};}
 // Bulk preview is a bounded read-only observation of explicitly checked
 // canonical candidates. It is not a shared writer batch or an authorization.
 async function previewBulk({targets,field,value}={}){
  const prior=search;
  if(!prior||!Array.isArray(targets)||!targets.length||targets.length>20||!['retail','wholesale'].includes(field)||typeof value!=='string'||!/^\d{1,12}(?:\.\d{1,2})?$/.test(value))throw Error('INVALID_BULK_PREVIEW');
  const seen=new Set(),list=clone(targets);
  for(const t of list){const k=JSON.stringify([t?.productId,t?.variantId]);if(!member(t)||seen.has(k)||!prior.candidates.some(x=>same(x,t))||!['EXACT_UNIQUE','AMBIGUOUS','CANDIDATES'].includes(prior.status))throw Error('EXPLICIT_CANDIDATE_REQUIRED');seen.add(k);}
  const epoch=++generation;selected=draft=categoryProof=null;
  try{
   const items=[];
   for(const t of list){
    const v=await read(path('catalog/selection',targetParams(t)),epoch),r=candidates(v,'selection');
    if(v.revision!==prior.revision||!['EXACT_UNIQUE','VERIFIED_SELECTION'].includes(r.status)||!same(r.candidates[0],t))throw Error('STALE_REVISION');
    const b=await read(path('products/'+t.productId,{variantId:t.variantId??''}),epoch),d=product(b,t);
    if(!d.complete||d.revision!==prior.revision)throw Error('STALE_REVISION');
    let p;try{p=buildProposal(d,field,value);}catch(e){if(e?.message!=='NO_CHANGE')throw e;}
    const name=prior.candidates.find(x=>same(x,t)).name;
    items.push(p?{...p,name}:{status:'UNCHANGED',executionEnabled:false,productId:d.productId,variantId:d.variantId,revision:d.revision,observedAt:d.observedAt,field,original:clone(d[field]),proposed:clone(d[field]),name,...(field==='wholesale'?{supplierBinding:'UNVERIFIED',originalSupplierLinks:clone(d.supplierLinks)}:{})});
   }
   // A common numeric amount is only meaningful with a common monetary basis.
   if(items.some(p=>p.original.currency!==items[0].original.currency||p.original.basis!==items[0].original.basis))throw Error('MIXED_PRICE_BASIS');
   return {status:'BULK_PREVIEW_ONLY',executionEnabled:false,field,value,revision:prior.revision,items};
  }catch(e){if(epoch===generation)clear();throw e;}
 }
 async function revalidateBulk(review){
  if(review?.status!=='BULK_PREVIEW_ONLY'||review.executionEnabled!==false||!Array.isArray(review.items))throw Error('INVALID_BULK_PREVIEW');
  const before=clone(review),after=await previewBulk({targets:before.items.map(({productId,variantId})=>({productId,variantId})),field:before.field,value:before.value});
  if(after.revision!==before.revision||after.items.length!==before.items.length||after.items.some((p,i)=>{const old=before.items[i];return !same(p,old)||p.field!==old.field||p.status!==old.status||p.revision!==old.revision||p.observedAt<old.observedAt||JSON.stringify(p.original)!==JSON.stringify(old.original)||JSON.stringify(p.proposed)!==JSON.stringify(old.proposed)||JSON.stringify(p.originalSupplierLinks)!==JSON.stringify(old.originalSupplierLinks)})){clear();throw Error('STALE_REVISION');}
  return after;
 }
 function stage(field,value){
  if(field==='categoryId'&&(!categoryProof||categoryProof.epoch!==generation||categoryProof.revision!==selected?.revision||!same(categoryProof,selected)||!categoryProof.ids.includes(value)))throw Error('CATEGORY_REFERENCE_REQUIRED');
  draft=buildProposal(selected,field,value);return clone(draft);
 }
 return Object.freeze({lookup,select,references,customFields,revalidate,revalidateShelf,revalidateLabelTargets,previewBulk,revalidateBulk,stage,currentDetail:()=>clone(selected),review:()=>clone(draft),undo:()=>{if(!selected){clear();return;}draft=null;},clear});
}
