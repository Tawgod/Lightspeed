// Called only by the existing authenticated encrypted service envelope.
// Core owns the source, reviewed target and Catalog proof. Security separately
// retains the employee/session lease and authorizes final browser disclosure.
import {isDeepStrictEqual as equal} from 'node:util';
import {createAlphaReadComposition} from './alphaReadComposition.js';
export const hcCoreProductReadOperation='core.product.read.v1';
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const label=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(x)&&x!=='unknown';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const allowed=['productId','variantId','name','sku','description','retail','wholesale'];
const failure=()=>({status:'UNAVAILABLE'});
export async function createCoreProductReadDispatcher({enabled=false,ports,authorizeServiceRead}={}){
 if(enabled!==true)return null;
 if(typeof ports?.buildReviewedServiceRead!=='function'||typeof authorizeServiceRead!=='function')throw Error('REVIEWED_SERVICE_READ_REQUIRED');
 const prepared=await ports.buildReviewedServiceRead(),r=structuredClone(prepared.review);
 if(r.productApiVersion!=='2026-10'||!label(r.reference)||!exact(r.target,['productId','variantId','providerId'])||!id(r.target.productId)||!(r.target.variantId===null||id(r.target.variantId))||!Array.isArray(r.fields)||!['productId','variantId'].every(k=>r.fields.includes(k))||r.fields.some(k=>!allowed.includes(k))||r.scope?.tenant!=='hobby-corner'||r.scope.environment!=='test')throw Error('FIRST_READ_SCOPE_REQUIRED');
 const input={id:r.target.productId,variantId:r.target.variantId},body={reference:r.reference,scope:r.scope,target:input,fields:r.fields};
 const validProjection=p=>exact(p,['revision','complete','observedAt','data'])&&p.revision===r.scope.revision&&typeof p.complete==='boolean'&&typeof p.observedAt==='string'&&Number.isFinite(Date.parse(p.observedAt))&&new Date(p.observedAt).toISOString()===p.observedAt&&p.data&&Object.getPrototypeOf(p.data)===Object.prototype&&Object.keys(p.data).every(k=>r.fields.includes(k))&&p.data.productId===input.id&&Object.hasOwn(p.data,'variantId')&&p.data.variantId===input.variantId;
 return async function dispatch(call){
  try{
   if(!exact(call,['caller','owner','operation','requestId','body'])||call.caller!=='hc-secure'||call.owner!=='hc-core'||call.operation!==hcCoreProductReadOperation||typeof call.requestId!=='string'||!/^[a-f0-9]{32}$/.test(call.requestId)||!equal(call.body,body))return failure();
   // Callback checks the independent, released pair/service policy; not a
   // grant inferred from the encrypted request or its supplied target.
   const current=async()=>await prepared.isCurrent()===true&&await authorizeServiceRead({caller:call.caller,owner:call.owner,operation:call.operation,requestId:call.requestId,review:structuredClone(body)})===true&&await prepared.isCurrent()===true;
   if(!await current())return failure();
   const authority={binding:call.requestId,scope:structuredClone(r.scope)},proof=prepared.catalogProofIndex.bindRequest();
   const request={method:'GET',url:'/api/hc/v1/products/'+encodeURIComponent(input.id)+'?variantId='+encodeURIComponent(input.variantId??'')};
   const handler=createAlphaReadComposition({...prepared.composition,catalogProduct:{...prepared.composition.catalogProduct,readObservation:proof.readObservation},authorize:async(req,q)=>{
    if(req!==request||q.operation!=='product.read'||!equal(q.input,input)||!['before','provider','beforeAdmission','disclose'].includes(q.phase)||!equal(q.previous,q.phase==='before'?null:authority)||q.phase==='disclose'&&!validProjection(q.projection)||!await current())return null;
    return structuredClone(authority)
   },authorizeProjection:async q=>q?.operation==='product.read'&&equal(q.input,input)&&equal(q.authority,authority)&&q.verified===true&&validProjection({revision:q.revision,complete:q.complete,observedAt:q.observedAt,data:q.data})&&await current(),confirmDisclosure:async q=>await proof.confirmDisclosure(q)===true&&await current(),confirmAuthority:async q=>validProjection(q.projection)&&await current()});
   let status,raw;
   await handler(request,{writeHead(s){status=s},end(v){raw=v}});
   if(status!==200||typeof raw!=='string'||Buffer.byteLength(raw)>262144)return failure();
   const result=JSON.parse(raw),{version,readOnly,...p}=result;
   if(version!=='hc.alpha.read/1'||readOnly!==true||!validProjection(p)||!await current())return failure();
   return {status:'OK',reference:r.reference,projection:p}
  }catch{return failure()}
 }
}
