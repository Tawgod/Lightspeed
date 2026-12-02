// Exact read descriptors for existing Core routes. No policy issuer or source proof.
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const plain=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
const exact=(x,ks)=>plain(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const text=x=>typeof x==='string'&&x.length>0&&x.length<=16384&&!x.includes('\0');
const refs={ 'catalog.categories':{type:'category',fields:['id','name','parentId']},'catalog.brands':{type:'brand',fields:['id','name']},'catalog.tags':{type:'tag',fields:['id','name']},'catalog.suppliers':{type:'supplier',fields:['id','name']},'catalog.customFields':{type:'definition',fields:['definitionId','name','title','type']} };
export function describeHcEssentialRead(route,input){
 if(route==='customer.read'&&exact(input,['id'])&&id(input.id))return {operation:'customer.read',type:'customer',fields:['customerId','name'],mode:'EXACT'};
 if(Object.hasOwn(refs,route)&&exact(input,[]))return {operation:'catalog.reference.read',...structuredClone(refs[route]),mode:'FULL_QUERY'};
 if(route==='catalog.productCustomFields'&&exact(input,['id','variantId'])&&id(input.id)&&(input.variantId===null||id(input.variantId)))return {operation:'catalog.product.read',type:'custom-field-value',fields:['definitionId','value'],mode:'FULL_QUERY'};
 return null;
}
// Return all independently required exact row/relationship scopes. Null = malformed.
export function essentialReadTargets(route,input,data){
 const d=describeHcEssentialRead(route,input);if(!d)return null;
 if(d.mode==='EXACT')return exact(data,d.fields)&&data.customerId===input.id&&text(data.name)?[]:null;
 if(!Array.isArray(data)||data.length>500)return null;
 const out=[],seen=new Set();
 for(const row of data){
  if(!plain(row)||Object.keys(row).some(k=>!d.fields.includes(k)))return null;
  const key=d.type==='definition'||d.type==='custom-field-value'?'definitionId':'id',value=row[key];
  if(!id(value)||seen.has(value))return null;seen.add(value);
  if(d.type==='custom-field-value'){
   if(!exact(row,['definitionId','value'])||!(row.value===null||typeof row.value==='boolean'||typeof row.value==='string'&&row.value.length<=16384&&!row.value.includes('\0')))return null;
   out.push({operation:'catalog.reference.read',target:{type:'definition',id:value},fields:['definitionId']});
   out.push({operation:'catalog.product.read',target:{id:input.id,variantId:input.variantId,definitionId:value},fields:['definitionId','value']});
  }else{
   if(!text(row.name)||Object.keys(row).some(k=>k!==key&&k!=='parentId'&&row[k]!==null&&!text(row[k])))return null;
   if(Object.hasOwn(row,'parentId')&&row.parentId!==null&&!id(row.parentId))return null;
   out.push({operation:'catalog.reference.read',target:{type:d.type,id:value},fields:Object.keys(row).sort()});
   if(row.parentId!=null)out.push({operation:'catalog.reference.read',target:{type:'category',id:row.parentId},fields:['id']});
  }
 }
 return out;
}
