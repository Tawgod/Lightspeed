// Scanner consumer of Core hc.alpha.read/1. Request is injected by shared session owner.
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const literal=v=>typeof v==='string'&&v.length<=256&&v.trim().length>0&&!/[\u0000-\u001f\u007f]/u.test(v);
const rankedFields=new Set(['name','description','supplierDescription','brand','manufacturer','identifier']);
const kinds=new Set(['STORE_TAG','SKU','UPC','EAN','ISBN','GTIN','SUPPLIER_SKU','MANUFACTURER_PART','ALIAS','CUSTOM','ITF','JAN']);
const same=(a,b)=>!!a&&!!b&&a.productId===b.productId&&a.variantId===b.variantId;
const valid=x=>x&&id(x.productId)&&Object.hasOwn(x,'variantId')&&(x.variantId===null||id(x.variantId))&&typeof x.name==='string'&&(!Object.hasOwn(x,'active')||typeof x.active==='boolean');
const project=x=>Object.freeze({productId:x.productId,variantId:x.variantId,name:x.name,...(typeof x.active==='boolean'?{active:x.active}:{})});
function decode(r){
 if(r?.version!=='hc.alpha.read/1'||r.readOnly!==true)throw Error('UNAVAILABLE');
 if(r.error)throw Error(r.error.code==='FORBIDDEN'?'DENIED':'UNAVAILABLE');
 const d=r.data;
 if(!literal(r.revision)||typeof r.complete!=='boolean'||typeof r.observedAt!=='string'||!Number.isFinite(Date.parse(r.observedAt))||new Date(r.observedAt).toISOString()!==r.observedAt||!d||typeof d.complete!=='boolean'||!Array.isArray(d.candidates)||d.candidates.length>500||!d.candidates.every(valid))throw Error('UNAVAILABLE');
 const candidates=d.candidates.map(project);
 if(new Set(candidates.map(x=>JSON.stringify([x.productId,x.variantId]))).size!==candidates.length)throw Error('UNAVAILABLE');
 return {revision:r.revision,complete:r.complete&&d.complete,status:d.status,candidates};
}
export function createPublicScannerLookup({request}){
 if(typeof request!=='function')throw Error('Missing shared request');
 let generation=0,state;
 const set=(status,candidates=[],selected=null,revision=null)=>state=Object.freeze({status,candidates:Object.freeze([...candidates]),selected,revision});
 const reset=()=>{generation++;return set('IDLE')};reset();
 const fail=e=>set(e?.message==='DENIED'?'DENIED':'UNAVAILABLE');
 async function search(value,{mode='identifier',kind=null,supplierId,manufacturerId,matchFields}={}){
  const g=++generation;set('LOADING');
  if(matchFields!==undefined&&(mode!=='name'||!Array.isArray(matchFields)||!matchFields.includes('name')||new Set(matchFields).size!==matchFields.length||matchFields.some(f=>!rankedFields.has(f))))return set('INVALID');
  if(!literal(value)||!['identifier','name'].includes(mode)||kind!==null&&!kinds.has(kind)||mode==='name'&&(kind!==null||supplierId!==undefined||manufacturerId!==undefined)||supplierId!==undefined&&(kind!=='SUPPLIER_SKU'||!id(supplierId))||manufacturerId!==undefined&&(kind!=='MANUFACTURER_PART'||!id(manufacturerId)))return set('INVALID');
  try{
   const r=decode(await request(mode==='name'?'catalog.name':'catalog.lookup',mode==='name'?{q:value,limit:100,...(matchFields===undefined?{}:{matchFields:matchFields.join(',')})}:{value,...(kind?{kind}:{}),...(supplierId!==undefined?{supplierId}:{}),...(manufacturerId!==undefined?{manufacturerId}:{})}));
   if(g!==generation)return null;
   if(r.status==='UNAVAILABLE')return set('UNAVAILABLE');
   if(!r.complete||r.status==='INCOMPLETE')return set('INCOMPLETE');
   if(r.status==='NO_MATCH'&&!r.candidates.length)return set('NO_MATCH');
   if(mode==='identifier'&&r.status==='EXACT_UNIQUE'&&r.candidates.length===1){set('EXACT_UNIQUE',r.candidates,null,r.revision);return select(r.candidates[0]);}
   if((mode==='identifier'&&r.status==='AMBIGUOUS'&&r.candidates.length>1)||(mode==='name'&&r.status==='CANDIDATES'&&r.candidates.length))return set('AMBIGUOUS',r.candidates,null,r.revision);
   return set('INCOMPLETE');
  }catch(e){return g===generation?fail(e):null;}
 }
 async function select(target){
  if(!['EXACT_UNIQUE','AMBIGUOUS','SELECTED','INACTIVE','ACTIVE_UNKNOWN'].includes(state.status)||!state.candidates.some(x=>same(x,target)))return null;
  const g=++generation,previous=state,chosen=previous.candidates.find(x=>same(x,target));set('VERIFYING');
  try{
   const r=decode(await request('catalog.selection',{productId:chosen.productId,variantId:chosen.variantId===null?'':chosen.variantId}));
   if(g!==generation)return null;
   if(r.status==='UNAVAILABLE')return set('UNAVAILABLE');
   if(!r.complete||r.revision!==previous.revision||!['VERIFIED_SELECTION','EXACT_UNIQUE'].includes(r.status)||r.candidates.length!==1||!same(chosen,r.candidates[0]))return set('INCOMPLETE');
   const selected=r.candidates[0];return set(selected.active===true?'SELECTED':selected.active===false?'INACTIVE':'ACTIVE_UNKNOWN',previous.candidates,selected.active===true?selected:null,r.revision);
  }catch(e){return g===generation?fail(e):null;}
 }
 async function details(){
  if(state.status!=='SELECTED'||!state.selected)return {status:'NOT_SELECTED'};
  const g=generation,previous=state,target=state.selected;
  try{
   const r=await request('product.read',{productId:target.productId,variantId:target.variantId===null?'':target.variantId});
   if(g!==generation||state!==previous)return null;
   if(r?.version!=='hc.alpha.read/1'||r.readOnly!==true)return {status:'UNAVAILABLE'};
   if(r.error)return {status:r.error.code==='FORBIDDEN'?'DENIED':'UNAVAILABLE'};
   if(typeof r.complete!=='boolean'||r.revision!==previous.revision||!same(target,r.data))return {status:'INCOMPLETE'};
   if(typeof r.observedAt!=='string'||!Number.isFinite(Date.parse(r.observedAt))||new Date(r.observedAt).toISOString()!==r.observedAt)return {status:'UNAVAILABLE'};
   const d=r.data,fields={};
   for(const k of ['name','sku','description'])if(typeof d[k]==='string')fields[k]=d[k];
   for(const k of ['retail','wholesale']){
    const m=d[k];if(m&&typeof m.amount==='string'&&/^\d+(?:\.\d+)?$/.test(m.amount)&&typeof m.currency==='string'&&/^[A-Z]{3}$/.test(m.currency)&&typeof m.basis==='string')fields[k]=Object.freeze({amount:m.amount,currency:m.currency,basis:m.basis});
   }
   if(Array.isArray(d.identifiers)&&d.identifiers.length<=500&&d.identifiers.every(x=>x&&kinds.has(x.kind)&&literal(x.value)))fields.identifiers=Object.freeze(d.identifiers.map(x=>Object.freeze({kind:x.kind,value:x.value})));
   // A partial, authorized projection is display-only, never a complete record or a staging input.
   if(!r.complete&&!Object.keys(fields).length)return {status:'INCOMPLETE'};
   return Object.freeze({status:r.complete?'DETAIL':'DETAIL_PARTIAL',fields:Object.freeze(fields)});
  }catch{return g===generation&&state===previous?{status:'UNAVAILABLE'}:null;}
 }
 return Object.freeze({search,select,reset,details});
}
