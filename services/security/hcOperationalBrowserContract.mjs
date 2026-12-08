// Literal browser operations, separate from the existing PIN/session envelope.
// This contract contains no permissions, actor identity or credential issuer.
export const hcOperationsProfile=Object.freeze({linkId:'hc-timcorp-operations',caller:'hc-timcorp',owner:'hc-secure',path:'/internal/hc/operations/browser-envelope/v1',operation:'browser.operation.v1',origin:'https://hc-secure-auth-staging-staging.up.railway.app'});
const base='/HobbyCorner/private/security/';
const admin=Object.freeze({'device/request':'POST','device/status':'GET','devices':'GET','device/preview':'POST','device/confirm':'POST','device/change-status':'POST','roles':'GET','role/options':'GET','role/preview':'POST','role/confirm':'POST','role/change-status':'POST'});
const atom=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
export const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
export const tokenOk=t=>typeof t==='string'&&/^[A-Za-z0-9_-]{43}$/.test(t)&&Buffer.from(t,'base64url').toString('base64url')===t;
export function classifyHcOperation(path,query,method){
 if(typeof path!=='string'||typeof query!=='string')return null;
 if(path.startsWith(base)){
  const route=path.slice(base.length);
  if(!Object.hasOwn(admin,route)||query!==''||admin[route]!==method)return null;
  return {kind:route==='device/request'||route==='device/status'?'enrollment':'admin',path,method,route};
 }
 const m=/^\/HobbyCorner\/tools\/product-manager\/api\/hc\/v1\/products\/([A-Za-z0-9_-]{1,100})$/.exec(path);
 if(m&&method==='GET'&&/^\?variantId=[A-Za-z0-9_-]{0,100}$/.test(query)){
  const variantId=query.slice('?variantId='.length)||null;
  if(variantId===null||atom(variantId))return {kind:'domain',routeId:'pm-first-product-read',input:{id:m[1],variantId}};
 }
 return null
}
export function readHcOperationsKeys(e){
 const kid=e.HC_OPERATIONS_GATEWAY_KID,rq=e.HC_OPERATIONS_GATEWAY_REQUEST_KEY_HEX,rs=e.HC_OPERATIONS_GATEWAY_RESPONSE_KEY_HEX;
 const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
 if(!atom(kid)||!hex(rq)||!hex(rs)||rq===rs)throw Error('OPERATIONS_LINK_UNAVAILABLE');
 // Never share a key with any configured PIN link or gateway MAC.
 for(const [name,v] of Object.entries(e))if(name.startsWith('HC_PIN_')&&name.endsWith('_KEY_HEX')&&(v===rq||v===rs))throw Error('OPERATIONS_LINK_UNAVAILABLE');
 return {linkId:hcOperationsProfile.linkId,caller:hcOperationsProfile.caller,owner:hcOperationsProfile.owner,kid,requestKey:Buffer.from(rq,'hex'),responseKey:Buffer.from(rs,'hex'),operations:[hcOperationsProfile.operation]}
}
