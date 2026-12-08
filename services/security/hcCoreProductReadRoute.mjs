// First bounded actual product read: one owner-local Security request and
// one existing encrypted Core link. No session, grant, token or lease sent
// across the link. Core independently admits the exact reviewed read.
import {isDeepStrictEqual as equal} from 'node:util';
import {createHcInstoreProductAuthority} from './hcInstoreProductAuthority.mjs';
const op='product.read',routeId='pm-first-product-read',tool='products';
export const hcCoreProductReadOperation='core.product.read.v1';
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const label=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(x)&&x!=='unknown';
const target=x=>exact(x,['id','variantId'])&&id(x.id)&&(x.variantId===null||id(x.variantId));
const scope=x=>exact(x,['tenant','environment','location','sourceRef','revision'])&&Object.values(x).every(label)&&x.tenant==='hobby-corner'&&x.environment==='test';
const allowedFields=['productId','variantId','name','sku','description','retail','wholesale'];
const validReview=r=>exact(r,['reference','scope','target','fields','expiresAt'])&&label(r.reference)&&scope(r.scope)&&target(r.target)&&Array.isArray(r.fields)&&['productId','variantId'].every(k=>r.fields.includes(k))&&r.fields.every(k=>allowedFields.includes(k))&&new Set(r.fields).size===r.fields.length&&Number.isSafeInteger(r.expiresAt);
const failure=code=>({status:code});
const projection=(p,r)=>exact(p,['revision','complete','observedAt','data'])&&p.revision===r.scope.revision&&typeof p.complete==='boolean'&&typeof p.observedAt==='string'&&Number.isFinite(Date.parse(p.observedAt))&&new Date(p.observedAt).toISOString()===p.observedAt&&p.data&&Object.getPrototypeOf(p.data)===Object.prototype&&Object.keys(p.data).every(k=>r.fields.includes(k))&&p.data.productId===r.target.id&&Object.hasOwn(p.data,'variantId')&&p.data.variantId===r.target.variantId;
export function createHcCoreProductReadRoute({enabled=false,review,readCurrentReview,readScope,readGrant,checkAuthorityFence,coreLink,now=Date.now}={}){
 if(enabled!==true)return null;
 if(!validReview(review)||![readCurrentReview,readScope,readGrant,checkAuthorityFence,coreLink?.call,now].every(f=>typeof f==='function'))throw Error('REVIEWED_CORE_READ_REQUIRED');
 const pin=structuredClone(review);
 const current=()=>{try{return now()<pin.expiresAt&&equal(readCurrentReview(),pin)}catch{return false}};
 return Object.freeze({id:routeId,tool,async run({session,request,token,resolveTool,input}={}){
  if(!current()||!target(input)||!equal(input,pin.target)||typeof resolveTool!=='function'||resolveTool(request)!==tool)return failure('DENIED');
  const bound=createHcInstoreProductAuthority({enabled:true,session,requestBound:true,sessionPermissions:true,toolScopedPermissions:true,specialOrdersSearch:true,resolveTool,readScope,readGrant:async(q,p)=>{const g=await readGrant(q,p);return g&&Array.isArray(g.fields)&&pin.fields.every(f=>g.fields.includes(f))?g:null},checkAuthorityFence:q=>current()?checkAuthorityFence(q):'UNAVAILABLE'}).bindRequest(request,token);
  const fail=()=>failure(bound.getFailure()??'UNAVAILABLE');
  const first=await bound.authorize(request,{operation:op,input,phase:'before',previous:null});if(!first||!equal(first.scope,pin.scope))return fail();
  const q={operation:op,input,previous:first};
  if(!await bound.authorize(request,{...q,phase:'provider'})||!current())return fail();
  let reply;try{reply=await coreLink.call(hcCoreProductReadOperation,{reference:pin.reference,scope:pin.scope,target:pin.target,fields:pin.fields})}catch{return failure('UNAVAILABLE')}
  if(!current()||!exact(reply,['status','reference','projection'])||reply.status!=='OK'||reply.reference!==pin.reference||!projection(reply.projection,pin))return failure('UNAVAILABLE');
  const p=structuredClone(reply.projection);
  if(!await bound.authorize(request,{...q,phase:'beforeAdmission'}))return fail();
  if(!await bound.authorizeProjection({operation:op,input,authority:first,verified:true,...p}))return fail();
  if(!await bound.authorize(request,{...q,phase:'disclose',projection:p})||!current())return fail();
  if(!await bound.completeActivity()||!await bound.confirmDisclosure({operation:op,input,authority:first,projection:p})||!current())return fail();
  return {status:'AUTHORIZED',data:{version:'hc.alpha.read/1',readOnly:true,...p}}
 }})
}
