// Exact browser-to-Secure-to-Core Alpha mutation vocabulary. Pure validation,
// not an identity/authorization issuer; the trusted owner supplies actor.
const roots=Object.freeze({'product-manager':'products','product-scanner':'scanner','special-orders':'orders'});
export const alphaWriteOperations=Object.freeze({'product.create':Object.freeze(['products','scanner']),'product.retail':Object.freeze(['products']),'product.name':Object.freeze(['products']),'customer.create':Object.freeze(['orders'])});
export const alphaWriteUuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
export const alphaEmployee=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x);
const text=(x,n=256)=>typeof x==='string'&&x.length>0&&x.length<=n&&x.trim()===x&&!/[\x00-\x1f\x7f]/.test(x);
const money=x=>typeof x==='string'&&/^(0|[1-9]\d{0,9})(\.\d{1,6})?$/.test(x);
const canon=x=>money(x)?x.includes('.')?x.replace(/0+$/,'').replace(/\.$/,''):x:null;
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
export function validAlphaIntent(tool,op,v){
 if(!Object.hasOwn(alphaWriteOperations,op)||!alphaWriteOperations[op].includes(tool))return false;
 if(op==='product.create')return exact(v,['name','sku','retail'])&&text(v.name)&&text(v.sku)&&money(v.retail);
 if(op==='product.retail'||op==='product.name'){
  if(!exact(v,['productId','variantId','before','value'])||!alphaWriteUuid(v.productId)||!(v.variantId===null||v.variantId===v.productId))return false;
  return op==='product.retail'?money(v.before)&&money(v.value)&&canon(v.before)!==canon(v.value):v.variantId===null&&text(v.before)&&text(v.value)&&v.before!==v.value;
 }
 if(op==='customer.create')return exact(v,['first_name','last_name','email','phone'])&&text(v.first_name,128)&&text(v.last_name,128)&&(v.email===null||text(v.email,256)&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email))&&(v.phone===null||text(v.phone,64));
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
