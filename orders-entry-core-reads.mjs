// Browser adapter to exact current Core GET paths. No new session, token,
// direct provider fetch, generic proxy or inferred operation grants.
const definitions=Object.freeze({customerSearch:'customer.search',productLookup:'catalog.lookup',productSearch:'catalog.name',productSelection:'catalog.selection',productDetail:'product.read'});
const exact=(o,ks)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).every(k=>ks.includes(k));
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const text=x=>typeof x==='string'&&x.length>0&&x.length<=256&&x.trim().length>0&&!/[\x00-\x1f\x7f]/.test(x);
const utc=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const kinds=['STORE_TAG','SKU','UPC','EAN','ISBN','GTIN','SUPPLIER_SKU','MANUFACTURER_PART','ALIAS','CUSTOM','ITF','JAN'];
const matchFields=['name','description','supplierDescription','brand','manufacturer','identifier'];
export function ordersEntryCorePath(operation,i){
 const prefix='/api/hc/v1',p=new URLSearchParams();
 if(operation==='customerSearch'||operation==='productSearch'){
  if(!exact(i,operation==='customerSearch'?['q']:['q','matchFields'])||!text(i.q))throw Error('Invalid search');
  p.set('q',i.q);
  if(i.matchFields!==undefined){
   if(!Array.isArray(i.matchFields)||!i.matchFields.includes('name')||new Set(i.matchFields).size!==i.matchFields.length||i.matchFields.some(x=>!matchFields.includes(x)))throw Error('Invalid fields');
   p.set('matchFields',i.matchFields.join(','));
  }
  return prefix+(operation==='customerSearch'?'/customers/search':'/catalog/search')+'?'+p;
 }
 if(operation==='productLookup'){
  if(!exact(i,['value','kind','supplierId','manufacturerId'])||!text(i.value)||(i.kind!==undefined&&!kinds.includes(i.kind))||(i.supplierId!==undefined&&(i.kind!=='SUPPLIER_SKU'||!id(i.supplierId)))||(i.manufacturerId!==undefined&&(i.kind!=='MANUFACTURER_PART'||!id(i.manufacturerId))))throw Error('Invalid lookup');
  p.set('value',i.value);for(const k of ['kind','supplierId','manufacturerId'])if(i[k]!==undefined)p.set(k,i[k]);
  return prefix+'/catalog/lookup?'+p;
 }
 if(operation==='productSelection'||operation==='productDetail'){
  if(!exact(i,['productId','variantId'])||!id(i.productId)||!(i.variantId===null||id(i.variantId)))throw Error('Invalid product identity');
  if(operation==='productSelection')p.set('productId',i.productId);
  p.set('variantId',i.variantId??'');
  return prefix+(operation==='productSelection'?'/catalog/selection':'/products/'+i.productId)+'?'+p;
 }
 throw Error('Unsupported read');
}
export function createOrdersEntryReadDispatch({client,releasedOperations,clock=Date.now}={}){
 if(typeof client?.get!=='function'||typeof client?.getStatus!=='function'||!Array.isArray(releasedOperations)||new Set(releasedOperations).size!==releasedOperations.length||releasedOperations.some(x=>!Object.values(definitions).includes(x))||typeof clock!=='function')throw TypeError('Exact shared read capabilities required');
 const allowed=new Set(releasedOperations);let revision=null;
 return async function dispatch({operation,method,input}={}){
  if(method!=='GET'||!Object.hasOwn(definitions,operation)||!allowed.has(definitions[operation]))return {status:403};
  let path;try{path=ordersEntryCorePath(operation,input)}catch{return {status:400}}
  if(client.getStatus()!=='READY')return {status:401};
  try{
   const r=await client.get(path);
   if(r.status!==200)return {status:r.status};
   const b=r.body,age=utc(b?.observedAt)?clock()-Date.parse(b.observedAt):NaN;
   if(b?.version!=='hc.alpha.read/1'||b.readOnly!==true||!text(b.revision)||typeof b.complete!=='boolean'||!Object.hasOwn(b,'data')||!Number.isFinite(age)||age<0||age>60000)return {status:502};
   if(revision!==null&&revision!==b.revision){client.invalidate?.('UNAVAILABLE');return {status:401}}
   revision=b.revision;
   return {status:200,body:{revision:b.revision,observedAt:b.observedAt,coverage:b.complete?'COMPLETE':'INCOMPLETE',value:structuredClone(b.data)}};
  }catch{return {status:client.getStatus()==='READY'?503:401}}
 };
}
