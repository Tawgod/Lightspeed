// Exact browser-to-Secure-to-Core Alpha mutation vocabulary. Pure validation,
// not an identity/authorization issuer; the trusted owner supplies actor.
const roots=Object.freeze({'product-manager':'products','product-scanner':'scanner','special-orders':'orders'});
const catalogTools=Object.freeze(['products','scanner','orders']);
export const alphaWriteOperations=Object.freeze({'product.create':catalogTools,'product.retail':catalogTools,'product.name':catalogTools,'product.sku':catalogTools,'product.codes':catalogTools,'product.description':catalogTools,'product.brand':catalogTools,'product.category':catalogTools,'product.supplier':catalogTools,'customer.create':Object.freeze(['orders']),'customer.update':Object.freeze(['orders'])});
export const alphaWriteUuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
export const alphaEmployee=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x);
const text=(x,n=256)=>typeof x==='string'&&x.length>0&&x.length<=n&&x.trim()===x&&!/[\x00-\x1f\x7f]/.test(x);
const money=x=>typeof x==='string'&&/^(0|[1-9]\d{0,9})(\.\d{1,6})?$/.test(x);
const canon=x=>money(x)?x.includes('.')?x.replace(/0+$/,'').replace(/\.$/,''):x:null;
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const optionalText=x=>x===null||text(x);
const desc=x=>x===null||typeof x==='string'&&x.length>0&&x.length<=2000&&x.trim()===x&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(x);
const reference=x=>x===null||alphaWriteUuid(x);
const kinds=new Set(['CUSTOM','UPC','EAN','ISBN','ITF','JAN']);
const customerFields=new Set(['first_name','last_name','company_name','email','phone','mobile','physical_address_1','physical_address_2','physical_city','physical_state','physical_postcode','physical_country_id','postal_address_1','postal_address_2','postal_city','postal_state','postal_postcode','postal_country_id','note']);
export const validCodes=x=>Array.isArray(x)&&x.length>0&&x.length<=16&&x.every(c=>exact(c,['kind','value'])&&kinds.has(c.kind)&&text(c.value))&&new Set(x.map(c=>JSON.stringify([c.kind,c.value]))).size===x.length;
const supplierValue=x=>exact(x,['code','price'])&&optionalText(x.code)&&(x.price===null||money(x.price));
const createSupplier=x=>exact(x,['supplierId','code','price'])&&alphaWriteUuid(x.supplierId)&&supplierValue({code:x.code,price:x.price});
const createKeys=new Set(['name','sku','retail','description','brandId','categoryId','codes','suppliers','trackInventory']);
const target=v=>alphaWriteUuid(v?.productId)&&(v.variantId===null||v.variantId===v.productId);
const changed=(a,b)=>JSON.stringify(a)!==JSON.stringify(b);
export function validAlphaIntent(tool,op,v){
 if(!Object.hasOwn(alphaWriteOperations,op)||!alphaWriteOperations[op].includes(tool))return false;
 if(op==='product.create'){
  if(!v||Object.getPrototypeOf(v)!==Object.prototype||Object.keys(v).some(k=>!createKeys.has(k))||!text(v.name)||!text(v.sku)||!money(v.retail))return false;
  if(Object.hasOwn(v,'description')&&!desc(v.description)||Object.hasOwn(v,'brandId')&&!reference(v.brandId)||Object.hasOwn(v,'categoryId')&&!reference(v.categoryId)||Object.hasOwn(v,'trackInventory')&&typeof v.trackInventory!=='boolean')return false;
  if(Object.hasOwn(v,'codes')&&(!validCodes(v.codes)||v.codes.filter(c=>c.kind==='CUSTOM'&&c.value===v.sku).length!==1))return false;
  if(Object.hasOwn(v,'suppliers')&&(!Array.isArray(v.suppliers)||v.suppliers.length>8||!v.suppliers.every(createSupplier)||new Set(v.suppliers.map(x=>x.supplierId)).size!==v.suppliers.length))return false;
  return true;
 }
 if(op==='product.supplier')return exact(v,['productId','variantId','supplierId','before','value'])&&target(v)&&alphaWriteUuid(v.supplierId)&&(v.before===null||supplierValue(v.before))&&supplierValue(v.value)&&changed(v.before,v.value);
 if(op.startsWith('product.')){
  if(!exact(v,['productId','variantId','before','value'])||!target(v)||!changed(v.before,v.value))return false;
  if(op==='product.retail')return money(v.before)&&money(v.value)&&canon(v.before)!==canon(v.value);
  if(op==='product.name')return v.variantId===null&&text(v.before)&&text(v.value);
  if(op==='product.sku')return text(v.before)&&text(v.value);
  if(op==='product.codes')return validCodes(v.before)&&validCodes(v.value);
  if(op==='product.description')return v.variantId===null&&desc(v.before)&&desc(v.value);
  if(op==='product.brand'||op==='product.category')return v.variantId===null&&reference(v.before)&&reference(v.value);
 }
 if(op==='customer.create')return exact(v,['first_name','last_name','email','phone'])&&text(v.first_name,128)&&text(v.last_name,128)&&(v.email===null||text(v.email,256)&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email))&&(v.phone===null||text(v.phone,64));
 if(op==='customer.update'){
  if(!exact(v,['customerId','before','value'])||!alphaWriteUuid(v.customerId)||!v.before||!v.value||Object.getPrototypeOf(v.before)!==Object.prototype||Object.getPrototypeOf(v.value)!==Object.prototype)return false;
  const keys=Object.keys(v.value);
  if(!keys.length||keys.length>customerFields.size||keys.some(k=>!customerFields.has(k)||!Object.hasOwn(v.before,k)||!(v.value[k]===null||typeof v.value[k]==='string'&&v.value[k].length<=512&&!/[\x00-\x1f\x7f]/.test(v.value[k]))||!(v.before[k]===null||typeof v.before[k]==='string'&&v.before[k].length<=512&&!/[\x00-\x1f\x7f]/.test(v.before[k]))||!changed(v.before[k],v.value[k])))return false;
  if(Object.keys(v.before).length!==keys.length||Object.keys(v.before).some(k=>!Object.hasOwn(v.value,k)))return false;
  if(Object.hasOwn(v.value,'first_name')&&!text(v.value.first_name,128)||Object.hasOwn(v.value,'last_name')&&!text(v.value.last_name,128))return false;
  if(Object.hasOwn(v.value,'email')&&v.value.email!==null&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.value.email))return false;
  return true;
 }
 return false;
}
export function decodeAlphaWrite(q){
 return exact(q,['actor','tool','operation','requestId','input'])&&alphaEmployee(q.actor)&&alphaWriteUuid(q.requestId)&&validAlphaIntent(q.tool,q.operation,q.input)?structuredClone(q):null;
}
export function classifyAlphaWrite(path,query){
 if(typeof path!=='string'||query!=='')return null;
 const m=path.match(/^\/HobbyCorner\/tools\/(product-manager|product-scanner|special-orders)\/api\/hc\/v1\/mutations(?:\/([0-9a-fA-F-]{36}))?$/);
 if(!m||m[2]&&!alphaWriteUuid(m[2]))return null;
 return {tool:roots[m[1]],method:m[2]?'GET':'POST',requestId:m[2]??null};
}
export function decodeBrowserAlphaWrite(route,body){
 if(!route||typeof body!=='string'||body.length>4096)return null;
 if(route.method==='GET')return body===''?{tool:route.tool,operation:'status',requestId:route.requestId}:null;
 try{const q=JSON.parse(body);return exact(q,['operation','requestId','input'])&&alphaWriteUuid(q.requestId)&&validAlphaIntent(route.tool,q.operation,q.input)?{tool:route.tool,...q}:null}catch{return null}
}
export function validAlphaWriteResult(r,requestId){
 if(r?.retryAllowed!==false)return false;
 if(r.state==='verified')return exact(r,['state','retryAllowed','result'])&&exact(r.result,['requestId','providerId','revision'])&&r.result.requestId===requestId&&alphaWriteUuid(r.result.providerId)&&typeof r.result.revision==='string'&&/^alpha2-[a-f0-9]{64}$/.test(r.result.revision);
 return exact(r,['state','retryAllowed'])&&['unknown','undisclosed','conflict','revision_conflict'].includes(r.state);
}
