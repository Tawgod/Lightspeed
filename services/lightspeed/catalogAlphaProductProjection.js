// Catalog-owned product.read admission callback. Test only; no transport or authority issuance.
import {inspectJanuaryProviderCodes} from './catalogJanuaryProviderCodes.js';
import {isDeepStrictEqual as equal} from 'node:util';
const keys=['tenant','environment','location','sourceRef','revision'];
const rawKeys=keys.slice(0,-1);
const fields=['name','sku','description','retail','wholesale','categoryId','brandId','tagIds','supplierLinks','identifiers'];
const nativeKinds=new Set(['CUSTOM','UPC','EAN','ISBN','ITF','JAN']);
const kinds=new Set([...nativeKinds,'STORE_TAG','SKU','GTIN','SUPPLIER_SKU','MANUFACTURER_PART','ALIAS']);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const literal=x=>typeof x==='string'&&x.length<=256&&x.trim().length>0&&!/[\u0000-\u001f\u007f]/u.test(x);
const text=x=>typeof x==='string'&&x.length<=16384&&!x.includes('\0');
const sameScope=(a,b,ks=keys)=>ks.every(k=>literal(a?.[k])&&a[k]===b?.[k]);
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const requireThat=x=>{if(!x)throw Error('INCOMPLETE_PRODUCT_EVIDENCE')};
const unique=xs=>new Set(xs).size===xs.length;
const array=x=>{requireThat(Array.isArray(x)&&x.length<=500);return x};
function money(v,supplierId,outletId){
 requireThat(object(v)&&typeof v.amount==='string'&&/^(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,8})?$/.test(v.amount)&&typeof v.currency==='string'&&/^[A-Z]{3}$/.test(v.currency)&&literal(v.basis)&&v.supplierId===supplierId&&v.outletId===outletId);
 return {amount:v.amount,currency:v.currency,basis:v.basis};
}
function refList(e,kind){const values=array(e.references?.[kind]);requireThat(values.every(id)&&unique(values));return new Set(values)}
function project(e,raw,scope,productId,variantId){
 requireThat(object(e.fields)&&Object.keys(e.fields).every(k=>fields.includes(k)));
 const data={productId,variantId};let complete=true;
 const f=e.fields;
 for(const k of fields){
  const entry=f[k];if(entry===undefined){complete=false;continue}
  requireThat(object(entry)&&['VERIFIED','UNKNOWN','MISSING','REDACTED'].includes(entry.state));
  if(entry.state!=='VERIFIED'){
   requireThat(!Object.hasOwn(entry,'value'));complete=false;
   if(entry.state==='UNKNOWN'&&['name','sku','description','retail','wholesale'].includes(k))data[k]=null;
   continue;
  }
  requireThat(Object.hasOwn(entry,'value'));const v=entry.value;
  if(k==='name'){requireThat(text(v)&&v.trim().length>0);data[k]=v}
  if(k==='sku'){
   requireThat(v===null||literal(v));
   requireThat(entry.source==='independent-sku'||entry.source==='legacy-sku'&&e.format==='legacy'&&Object.hasOwn(raw.data,'sku')&&v===raw.data.sku);
   if(e.format==='legacy'&&Object.hasOwn(raw.data,'sku'))requireThat(v===raw.data.sku);
   data[k]=v;
  }
  if(k==='description'){requireThat(v===null||text(v));data[k]=v}
  if(k==='retail'){requireThat(object(v)&&(v.outletId===null||v.outletId===scope.location));data[k]=money(v,null,v.outletId)}
  if(k==='wholesale')data[k]=money(v,null,null);
  if(k==='categoryId'||k==='brandId'){
   requireThat(v===null||id(v)&&refList(e,k==='categoryId'?'categories':'brands').has(v));data[k]=v;
  }
  if(k==='tagIds'){const refs=refList(e,'tags');requireThat(array(v).every(x=>id(x)&&refs.has(x))&&unique(v));data[k]=[...v]}
  if(k==='supplierLinks'){
   const refs=refList(e,'suppliers');
   data[k]=array(v).map(l=>{
    requireThat(object(l)&&l.productId===productId&&l.variantId===variantId&&refs.has(l.supplierId));
    const link={supplierId:l.supplierId};
    requireThat(['VERIFIED','UNKNOWN','MISSING','REDACTED'].includes(l.codeState)&&['VERIFIED','UNKNOWN','MISSING','REDACTED'].includes(l.costState));
    if(l.codeState==='VERIFIED'){requireThat(l.supplierCode===null||literal(l.supplierCode));link.supplierCode=l.supplierCode}else{requireThat(!Object.hasOwn(l,'supplierCode'));complete=false;if(l.codeState==='UNKNOWN')link.supplierCode=null}
    if(l.costState==='VERIFIED')link.cost=money(l.cost,l.supplierId,null);else{requireThat(!Object.hasOwn(l,'cost'));complete=false;if(l.costState==='UNKNOWN')link.cost=null}
    return link;
   });requireThat(unique(data[k].map(l=>l.supplierId)));
  }
  if(k==='identifiers'){
   const inspected=inspectJanuaryProviderCodes(raw.data,{providerId:raw.providerId,format:e.format});
   requireThat(inspected.status==='OBSERVED'&&!inspected.duplicatePairs);
   const pairs=array(v).map(i=>{requireThat(object(i)&&kinds.has(i.kind)&&literal(i.value));if(i.kind==='SKU')requireThat(i.source==='independent-sku'||i.source==='legacy-sku'&&e.format==='legacy'&&i.value===inspected.legacySku);return {kind:i.kind,value:i.value}});
   const key=i=>JSON.stringify([i.kind,i.value]);requireThat(unique(pairs.map(key)));
   const expected=inspected.codes.map(i=>key({kind:i.type,value:i.code})).sort();
   requireThat(equal(pairs.filter(i=>nativeKinds.has(i.kind)).map(key).sort(),expected));
   if(inspected.legacySku!==null)requireThat(pairs.some(i=>i.kind==='SKU'&&i.value===inspected.legacySku));
   if(typeof data.sku==='string')requireThat(pairs.some(i=>i.kind==='SKU'&&i.value===data.sku));
   // Core cannot express supplier/manufacturer namespace scope in this array.
   // Do not flatten scoped identifiers into apparently unscoped evidence.
   if(pairs.some(i=>['SUPPLIER_SKU','MANUFACTURER_PART'].includes(i.kind)))complete=false;
   data[k]=pairs.filter(i=>!['SUPPLIER_SKU','MANUFACTURER_PART'].includes(i.kind));
  }
 }
 // An admitted absence or redaction is never a complete record by itself.
 return {data,complete};
}
// readObservation independently verifies the exact raw provider observation,
// canonical mapping, immutable source revision and normalized field evidence.
// It must return {verified,scope,productId,variantId,providerId,raw,observedAt,
// format,fields,references}; no runtime tenant mappings are implemented here.
// mapTarget is the existing Catalog target mapping callback. authorizeProjection
// must be the approved whole-result/field decision, not a local policy evaluator.
export function createCatalogAlphaProductProjection({mapTarget,readObservation,authorizeProjection}={}){
 if([mapTarget,readObservation,authorizeProjection].some(f=>typeof f!=='function'))throw TypeError('Trusted Catalog product callbacks required');
 return async function admit({operation,input,raw,authority}={}){
  try{
   if(operation!=='product.read'||!id(input?.id)||!(input.variantId===null||id(input.variantId))||!literal(authority?.binding)||authority.scope?.environment!=='test'||!sameScope(authority.scope,authority.scope))return null;
   const scope=Object.fromEntries(keys.map(k=>[k,authority.scope[k]]));
   const q={operation,canonicalId:input.id,variantId:input.variantId,authority:{binding:authority.binding,scope}};
   const original=structuredClone(raw);
   requireThat(original?.status==='OBSERVED'&&original.kind==='product'&&sameScope(scope,original.scope,rawKeys)&&id(original.providerId)&&original.data?.id===original.providerId&&Number.isSafeInteger(original.observedAt));
   const observedAt=new Date(original.observedAt).toISOString();
   const mapped=async()=>{const m=await mapTarget(structuredClone(q));return m?.verified===true&&m.canonicalId===q.canonicalId&&m.variantId===q.variantId&&m.providerId===original.providerId&&m.revision===scope.revision};
   const read=async()=>{
    const e=structuredClone(await readObservation({scope:structuredClone(scope),productId:q.canonicalId,variantId:q.variantId,providerId:original.providerId,raw:structuredClone(original)}));
    requireThat(e?.verified===true&&sameScope(scope,e.scope)&&e.productId===q.canonicalId&&e.variantId===q.variantId&&e.providerId===original.providerId&&equal(e.raw,original)&&e.observedAt===observedAt&&['legacy','2026-10'].includes(e.format));
    return e;
   };
   if(!await mapped())return null;
   const e=await read(),{data,complete}=project(e,original,scope,q.canonicalId,q.variantId);
   const result={verified:true,revision:scope.revision,complete,observedAt,data};
   if(await authorizeProjection(structuredClone({operation,input:{id:q.canonicalId,variantId:q.variantId},authority:q.authority,...result}))!==true)return null;
   if(!await mapped()||!equal(e,await read()))return null;
   return result;
  }catch{return null}
 };
}
