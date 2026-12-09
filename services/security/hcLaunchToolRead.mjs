// Fixed same-origin Alpha 2 catalog routes. Browser chooses only a literal
// read route; the existing owner session performs authorization on every call.
const roots=Object.freeze({'product-manager':'products','product-scanner':'scanner','inventory-counting':'count','special-orders':'orders'});
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const literal=x=>typeof x==='string'&&x.length<=256&&x.trim()===x&&x.length>0&&!/[\x00-\x1f\x7f]/.test(x);
const kinds=new Set(['SKU','CUSTOM','UPC','EAN','ISBN','ITF','JAN']);
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
export function classifyLaunchToolRead(path,query,method){
 if(method!=='GET'||typeof path!=='string'||typeof query!=='string'||query.length>1500||(query!==''&&!/^\?/.test(query)))return null;
 const m=path.match(/^\/HobbyCorner\/tools\/(product-manager|product-scanner|inventory-counting|special-orders)\/api\/hc\/v1\/(catalog\/lookup|catalog\/selection|products\/[A-Za-z0-9_-]{1,100}|categories|suppliers|brands|tags|customers\/search|customers\/[A-Za-z0-9_-]{1,100})$/);
 if(!m)return null;
 const params=new URLSearchParams(query),q={};
 for(const [k,v] of params){if(Object.hasOwn(q,k)||!['kind','value','productId','variantId','q'].includes(k))return null;q[k]=v}
 const tool=roots[m[1]];
 if(['categories','suppliers','brands','tags'].includes(m[2]))return ['products','scanner','orders'].includes(tool)&&exact(q,[])?{tool,operation:'references',input:{kind:m[2]}}:null;
 if(m[2]==='customers/search')return tool==='orders'&&exact(q,['q'])&&literal(q.q)&&q.q.length>=2?{tool,operation:'customerSearch',input:{query:q.q}}:null;
 if(m[2].startsWith('customers/'))return tool==='orders'&&exact(q,[])?{tool,operation:'customerDetail',input:{customerId:m[2].split('/')[1]}}:null;
 if(m[2]==='catalog/lookup'){
  if(!exact(q,['kind','value'])||!kinds.has(q.kind)||!literal(q.value))return null;
  return {tool,operation:'lookup',input:q};
 }
 const selection=m[2]==='catalog/selection',productId=selection?q.productId:m[2].split('/')[1],variantId=q.variantId===''?null:q.variantId;
 if(!exact(q,selection?['productId','variantId']:['variantId'])||!id(productId)||!(variantId===null||variantId===productId))return null;
 return {tool,operation:selection?'selection':'detail',input:{productId,variantId}};
}
const reply=(status,code)=>({status,body:JSON.stringify({status:code})});
export function validAlphaCatalogResponse(b,route){
 if(!exact(b,['version','readOnly','revision','complete','observedAt','data'])||b.version!=='hc.alpha.read/1'||b.readOnly!==true||b.revision!=='hc-live-catalog-2026-10-v1'||typeof b.complete!=='boolean'||typeof b.observedAt!=='string'||!Number.isFinite(Date.parse(b.observedAt)))return false;
 const d=b.data;
 const safeString=x=>typeof x==='string'&&x.length<=256&&!/[\x00-\x1f\x7f]/.test(x);
 const customer=x=>x&&id(x.customerId)&&Object.keys(x).every(k=>k==='customerId'||['first_name','last_name','email','phone','mobile'].includes(k)&&safeString(x[k]));
 if(route.operation==='customerSearch')return !b.complete&&Array.isArray(d)&&d.length<=20&&d.every(customer)&&new Set(d.map(x=>x.customerId)).size===d.length;
 if(route.operation==='customerDetail')return b.complete&&customer(d)&&d.customerId===route.input.customerId;
 if(route.operation==='references')return Array.isArray(d)&&d.length<=5000&&d.every(x=>x&&id(x.id)&&literal(x.name)&&Object.keys(x).every(k=>['id','name','parentId'].includes(k))&&(!Object.hasOwn(x,'parentId')||id(x.parentId)))&&new Set(d.map(x=>x.id)).size===d.length;
 const member=x=>x&&Object.keys(x).every(k=>['productId','variantId','name','active'].includes(k))&&id(x.productId)&&(x.variantId===null||x.variantId===x.productId)&&literal(x.name)&&(!Object.hasOwn(x,'active')||typeof x.active==='boolean');
 const target=x=>x.productId===route.input.productId&&x.variantId===route.input.variantId;
 if(route.operation==='lookup'||route.operation==='selection'){
  if(!exact(d,['status','complete','candidates'])||d.complete!==b.complete||!Array.isArray(d.candidates)||d.candidates.length>8||!d.candidates.every(member)||new Set(d.candidates.map(x=>x.productId)).size!==d.candidates.length)return false;
  if(route.operation==='selection')return b.complete&&d.status==='VERIFIED_SELECTION'&&d.candidates.length===1&&target(d.candidates[0]);
  return !b.complete&&d.status===(d.candidates.length>1?'AMBIGUOUS':d.candidates.length?'CANDIDATES':'INCOMPLETE');
 }
 return route.operation==='detail'&&!b.complete&&d&&target(d)&&Object.keys(d).every(k=>['productId','variantId','name','sku','description','retail','identifiers','brandId','categoryId','supplierLinks'].includes(k))&&literal(d.name)&&['brandId','categoryId'].every(k=>!Object.hasOwn(d,k)||d[k]===null||id(d[k]))&&(!Object.hasOwn(d,'supplierLinks')||Array.isArray(d.supplierLinks)&&d.supplierLinks.length<=100&&d.supplierLinks.every(x=>x&&id(x.supplierId)&&Object.keys(x).every(k=>['supplierId','supplierCode','cost'].includes(k))&&(!Object.hasOwn(x,'supplierCode')||literal(x.supplierCode))&&(x.cost===null||exact(x.cost,['amount','currency','basis'])&&typeof x.cost.amount==='string'&&/^\d+(?:\.\d+)?$/.test(x.cost.amount)&&x.cost.currency==='USD'&&x.cost.basis==='supplier_price'))&&new Set(d.supplierLinks.map(x=>x.supplierId)).size===d.supplierLinks.length)&&(!Object.hasOwn(d,'sku')||literal(d.sku))&&(!Object.hasOwn(d,'description')||typeof d.description==='string'&&d.description.length<=16384&&!d.description.includes('\0'))&&(!Object.hasOwn(d,'retail')||exact(d.retail,['amount','currency','basis'])&&typeof d.retail.amount==='string'&&/^\d+(?:\.\d+)?$/.test(d.retail.amount)&&d.retail.currency==='USD'&&d.retail.basis==='price_excluding_tax')&&(!Object.hasOwn(d,'identifiers')||Array.isArray(d.identifiers)&&d.identifiers.length<=500&&d.identifiers.every(x=>exact(x,['kind','value'])&&kinds.has(x.kind)&&literal(x.value)));
}
export function createLaunchToolRead({scope,execute,now=Date.now}={}){
 if(!scope||typeof now!=='function'||execute!==undefined&&typeof execute!=='function')throw Error('LAUNCH_TOOL_SCOPE_REQUIRED');
 return async x=>{
  if(!exact(x,['method','path','query','token'])||typeof x.token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(x.token))return reply(401,'SESSION_REQUIRED');
  const route=classifyLaunchToolRead(x.path,x.query,x.method);if(!route)return reply(403,'DENIED');
  if(!execute)return reply(503,'UNAVAILABLE');
  try{const r=await execute({...route,scope:structuredClone(scope),deadline:now()+6500,token:x.token});
   if(r?.status!=='AUTHORIZED')return r?.status==='NOT_VERIFIED'||r?.status==='SESSION_REQUIRED'?reply(401,'SESSION_REQUIRED'):r?.status==='DENIED'?reply(403,'DENIED'):reply(503,'UNAVAILABLE');
   if(!validAlphaCatalogResponse(r.data,route))return reply(503,'UNAVAILABLE');
   const body=JSON.stringify(r.data);if(Buffer.byteLength(body)>262144)return reply(503,'UNAVAILABLE');return {status:200,body};
  }catch{return reply(503,'UNAVAILABLE')}
 };
}
