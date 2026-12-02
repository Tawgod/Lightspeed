// Exact query scope descriptor, not a grant issuer or source coverage proof.
const kinds=Object.freeze(['STORE_TAG','SKU','UPC','EAN','ISBN','GTIN','SUPPLIER_SKU','MANUFACTURER_PART','ALIAS','CUSTOM','ITF','JAN']);
const ranked=['name','description','supplierDescription','brand','manufacturer','identifier'];
const plain=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const text=x=>typeof x==='string'&&x.length<=256&&x.trim().length>0&&!/[\u0000-\u001f\u007f]/u.test(x);
const keys=(x,allowed)=>plain(x)&&Object.keys(x).every(k=>allowed.includes(k));
const all=()=>({mode:'ALL'});
const relation=(enabled,value)=>!enabled?null:value===undefined?all():{mode:'EXACT',id:value};
// Match Core buildCustomerSearchPath classification (trim then email, phone, name).
// Do not normalize or replace the exact input bound in the grant.
export function describeHcSearchScope(route,input){
 if(route==='catalog.lookup'){
  if(!keys(input,['value','kind','supplierId','manufacturerId'])||!text(input.value)||Object.hasOwn(input,'kind')&&!kinds.includes(input.kind)||Object.hasOwn(input,'supplierId')&&(input.kind!=='SUPPLIER_SKU'||!id(input.supplierId))||Object.hasOwn(input,'manufacturerId')&&(input.kind!=='MANUFACTURER_PART'||!id(input.manufacturerId)))return null;
  const identifierKinds=input.kind===undefined?[...kinds]:[input.kind];
  return {identifierKinds,matchFields:[],supplierScope:relation(identifierKinds.includes('SUPPLIER_SKU'),input.supplierId),manufacturerScope:relation(identifierKinds.includes('MANUFACTURER_PART'),input.manufacturerId)};
 }
 if(route==='catalog.name'||route==='customer.search'){
  if(!keys(input,route==='catalog.name'?['q','limit','matchFields']:['q','limit'])||!text(input.q)||!Number.isInteger(input.limit)||input.limit<1||input.limit>100)return null;
  if(route==='customer.search'){
   const q=input.q.trim(),field=q.includes('@')?'email':/^[+()\d\s.-]{7,}$/.test(q)?'phone':'name';
   return {identifierKinds:[],matchFields:[field],supplierScope:null,manufacturerScope:null};
  }
  const fields=Object.hasOwn(input,'matchFields')?input.matchFields:['name'];
  if(!Array.isArray(fields)||fields.length<1||fields.length>ranked.length||!fields.includes('name')||new Set(fields).size!==fields.length||!Array.from(fields).every(f=>ranked.includes(f)))return null;
  const codes=fields.includes('identifier');
  return {identifierKinds:codes?[...kinds]:[],matchFields:[...fields],supplierScope:relation(codes||fields.includes('supplierDescription'),undefined),manufacturerScope:relation(codes||fields.includes('manufacturer'),undefined)};
 }
 if(route==='catalog.selection'&&keys(input,['productId','variantId'])&&id(input.productId)&&(input.variantId===null||id(input.variantId)))return {identifierKinds:[],matchFields:[],supplierScope:null,manufacturerScope:null};
 return null;
}
