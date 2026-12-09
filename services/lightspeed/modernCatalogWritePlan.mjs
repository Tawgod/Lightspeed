// Exact pure modern planner extracted from existing sharedCatalogWriter.mjs @20c489c5; no second vendor contract.
import {fingerprintLightspeedPayload as hash} from './idempotency.js';
import {validCodes} from '../security/hcAlphaWriteContract.mjs';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const text=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=256&&!/[\x00-\x1f\x7f]/.test(x);
const canonical=x=>x.includes('.')?x.replace(/0+$/,'').replace(/\.$/,''):x;
const money=x=>typeof x==='string'&&/^(0|[1-9]\d{0,9})(\.\d{1,6})?$/.test(x)&&Number.isFinite(Number(x))&&String(Number(x))===canonical(x);
const exact=(o,k)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
const same=(a,b)=>hash(a)===hash(b);
function copy(x){hash(x);return structuredClone(x)}
// October member and family updates are distinct effects. Never silently
// dispatch two vendor writes under one remote-engine event.
export function planModernCatalogVendorWrite({command,digest,target}={}){
 if(command?.version!=='core.remote.v7'||command.environment!=='test'||hash(command)!==digest||!(exact(target,['verified','digest','tenant','target','predecessor','providerId','familyId','standalone','priceBasis'])||exact(target,['verified','digest','tenant','target','predecessor','providerId','familyId','standalone','priceBasis','codeBinding']))||target.verified!==true||target.digest!==digest||target.tenant!==command.tenant||!same(target.target,command.target)||target.predecessor!==command.predecessor||typeof target.standalone!=='boolean'||!id(command.target.productId))throw Error('Target not admitted');
 const v=command.values;if(!v||Object.getPrototypeOf(v)!==Object.prototype||!Object.keys(v).length||Object.keys(v).some(k=>!['name','sku','retail','description','brandId','categoryId','codes','suppliers','trackInventory'].includes(k)))throw Error('Unsupported modern product effect');
 const refs=x=>x===null||uuid(x);
 const description=x=>x===null||typeof x==='string'&&x.length>0&&x.length<=2000&&!x.includes('\0');
 const vendorCodes=x=>{if(!validCodes(x))throw Error('Invalid code collection');return x.map(c=>({type:c.kind,code:c.value}))};
 const vendorSuppliers=x=>{if(!Array.isArray(x)||x.length>8||x.some(c=>!exact(c,['supplierId','code','price'])||!uuid(c.supplierId)||!(c.code===null||text(c.code))||!(c.price===null||money(c.price)))||new Set(x.map(c=>c.supplierId)).size!==x.length)throw Error('Invalid supplier collection');return x.map(c=>({supplier_id:c.supplierId,code:c.code,price:c.price}))};
 const familyFields=()=>{const out={};for(const [k,n,validate] of [['description','description',description],['brandId','brand_id',refs],['categoryId','category_id',refs],['trackInventory','track_inventory',x=>typeof x==='boolean']])if(Object.hasOwn(v,k)){if(!validate(v[k]))throw Error('Invalid family field');out[n]=v[k]}return out};
 if(command.predecessor===null){
  if(target.providerId!==null||target.familyId!==null||target.standalone!==true||command.target.variantId!==null||!text(v.name)||!text(v.sku)||!money(v.retail)||!['excluding_tax','including_tax'].includes(target.priceBasis))throw Error('Complete standard product create required');
  const codes=Object.hasOwn(v,'codes')?vendorCodes(v.codes):[{type:'CUSTOM',code:v.sku}];if(codes.filter(x=>x.type==='CUSTOM'&&x.code===v.sku).length!==1)throw Error('Explicit SKU required');
  const product={codes,prices:{['price_'+target.priceBasis]:v.retail},...(Object.hasOwn(v,'suppliers')?{suppliers:vendorSuppliers(v.suppliers)}:{})};
  return {method:'POST',path:'/api/2026-10/product_families',body:{classification:'STANDARD',name:v.name,...familyFields(),products:[product]}};
 }
 if(!uuid(target.providerId)||!uuid(target.familyId))throw Error('Existing product mapping required');
 const family=familyFields();
 if(Object.hasOwn(v,'name')){if(!text(v.name))throw Error('Invalid family name');family.name=v.name}
 if(Object.keys(family).length){
  if(!target.standalone||command.target.variantId!==null||Object.keys(v).length!==Object.keys(family).length)throw Error('Separate family effect required');
  return {method:'PATCH',path:'/api/2026-10/product_families/'+target.familyId,body:family,ackId:target.familyId};
 }
 const body={};
 if(Object.hasOwn(v,'codes'))body.codes=vendorCodes(v.codes);
 if(Object.hasOwn(v,'suppliers'))body.suppliers=vendorSuppliers(v.suppliers);
 if(Object.hasOwn(v,'retail')){
  if(!money(v.retail)||!['excluding_tax','including_tax'].includes(target.priceBasis))throw Error('Price basis invalid');
  body.prices={['price_'+target.priceBasis]:v.retail};
 }
 if(Object.hasOwn(v,'sku')){
  if(Object.hasOwn(v,'codes'))throw Error('Conflicting code replacement');
  // October codes replaces the whole array. Change only the independently
  // identified prior CUSTOM code; never discard unrelated UPC/EAN/etc.
  const b=target.codeBinding;
  if(!text(v.sku)||!exact(b,['complete','oldSku','codes'])||b.complete!==true||!text(b.oldSku)||!Array.isArray(b.codes)||!b.codes.length||b.codes.length>1000||b.codes.some(x=>!exact(x,['type','code'])||!['CUSTOM','EAN','ISBN','ITF','JAN','UPC'].includes(x.type)||!text(x.code)))throw Error('Complete current code collection required');
  if(new Set(b.codes.map(x=>JSON.stringify([x.type,x.code]))).size!==b.codes.length||b.codes.filter(x=>x.type==='CUSTOM'&&x.code===b.oldSku).length!==1||b.codes.some(x=>x.type==='CUSTOM'&&x.code===v.sku&&x.code!==b.oldSku))throw Error('Ambiguous SKU replacement');
  body.codes=b.codes.map(x=>x.type==='CUSTOM'&&x.code===b.oldSku?{type:'CUSTOM',code:v.sku}:{...x});
 }
 if(!Object.keys(body).length)throw Error('Empty member effect');
 return {method:'PATCH',path:'/api/2026-10/products/'+target.providerId,body,ackId:target.providerId};
}
