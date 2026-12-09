// Exact pure modern planner extracted from existing sharedCatalogWriter.mjs @20c489c5; no second vendor contract.
import {fingerprintLightspeedPayload as hash} from './idempotency.js';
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
 const v=command.values;if(!v||Object.getPrototypeOf(v)!==Object.prototype||!Object.keys(v).length||Object.keys(v).some(k=>!['name','sku','retail'].includes(k)))throw Error('Unsupported modern product effect');
 if(command.predecessor===null){
  if(target.providerId!==null||target.familyId!==null||target.standalone!==true||command.target.variantId!==null||!text(v.name)||!text(v.sku)||!money(v.retail)||!['excluding_tax','including_tax'].includes(target.priceBasis))throw Error('Complete standard product create required');
  return {method:'POST',path:'/api/2026-10/product_families',body:{classification:'STANDARD',name:v.name,products:[{codes:[{type:'CUSTOM',code:v.sku}],prices:{['price_'+target.priceBasis]:v.retail}}]}};
 }
 if(!uuid(target.providerId)||!uuid(target.familyId))throw Error('Existing product mapping required');
 if(Object.hasOwn(v,'name')){
  if(!target.standalone||command.target.variantId!==null||Object.keys(v).length!==1||!text(v.name))throw Error('Separate family effect required');
  return {method:'PATCH',path:'/api/2026-10/product_families/'+target.familyId,body:{name:v.name},ackId:target.familyId};
 }
 const body={};
 if(Object.hasOwn(v,'retail')){
  if(!money(v.retail)||!['excluding_tax','including_tax'].includes(target.priceBasis))throw Error('Price basis invalid');
  body.prices={['price_'+target.priceBasis]:v.retail};
 }
 if(Object.hasOwn(v,'sku')){
  // October codes replaces the whole array. Change only the independently
  // identified prior CUSTOM code; never discard unrelated UPC/EAN/etc.
  const b=target.codeBinding;
  if(!text(v.sku)||!exact(b,['complete','oldSku','codes'])||b.complete!==true||!text(b.oldSku)||!Array.isArray(b.codes)||!b.codes.length||b.codes.length>1000||b.codes.some(x=>!exact(x,['type','code'])||!['CUSTOM','EAN','ISBN','ITF','JAN','UPC'].includes(x.type)||!text(x.code)))throw Error('Complete current code collection required');
  if(new Set(b.codes.map(x=>JSON.stringify([x.type,x.code]))).size!==b.codes.length||b.codes.filter(x=>x.type==='CUSTOM'&&x.code===b.oldSku).length!==1||b.codes.some(x=>x.type==='CUSTOM'&&x.code===v.sku&&x.code!==b.oldSku))throw Error('Ambiguous SKU replacement');
  body.codes=b.codes.map(x=>x.type==='CUSTOM'&&x.code===b.oldSku?{type:'CUSTOM',code:v.sku}:{...x});
 }
 return {method:'PATCH',path:'/api/2026-10/products/'+target.providerId,body,ackId:target.providerId};
}
