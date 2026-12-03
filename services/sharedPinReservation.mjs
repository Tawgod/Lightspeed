// Reuse the *already initialized* scanner/staff reserve function. No table,
// pool, credential, identity verifier, session or new listener in this module.
// Mount ONLY after Security's authenticated request/body-bound transport.
// The approved admission callback supplies the server-derived bucket key,
// never a forwarded browser IP/header or unverified device identifier.
const route='/internal/hc/pin/reserve';
const validPin=x=>typeof x==='string'&&/^[0-9]{4}$/.test(x);
const validBucket=x=>typeof x==='string'&&x.length>=1&&x.length<=512&&!/[\x00-\x20\x7f]/.test(x);
const fn=x=>typeof x==='function';
const exact=(o,keys)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const response=(status,code)=>({status,body:{status:code}});
const unavailable=()=>response(503,'UNAVAILABLE');
const denied=()=>response(403,'DENIED');
export function createSharedPinReservation({reserveLogin,admitRequest}={}){
 if(!fn(reserveLogin)||!fn(admitRequest))throw TypeError('Existing limiter and approved transport admission required');
 return async function handle({method,path,request,body}={}){
  if(path!==route)return response(404,'NOT_FOUND');
  if(method!=='POST')return response(405,'METHOD_NOT_ALLOWED');
  // Body is parsed by the reviewed transport using a bounded exact JSON
  // envelope. Admission binds its bytes and the authenticated caller to
  // this exact operation and provides the canonical address/device bucket.
  if(!exact(body,['pin'])||!validPin(body.pin))return denied();
  const pin=body.pin;
  let lease;
  try{
   lease=await admitRequest({request,operation:'reserveLogin',method,path,body:Object.freeze({pin})});
   if(lease?.status==='DENIED')return denied();
   if(lease?.status!=='ADMITTED'||!validBucket(lease.addressKey)||!fn(lease.checkCurrent)||!fn(lease.release))return unavailable();
   const addressKey=lease.addressKey;
   if(await lease.checkCurrent()!==true||lease.addressKey!==addressKey)return denied();
   // Exactly one attempt. Never retry or refund even if the acknowledgement
   // or transport is uncertain. The existing limiter owns atomic counters.
   const allowed=await reserveLogin({pin,ip:addressKey});
   if(await lease.checkCurrent()!==true||lease.addressKey!==addressKey)return denied();
   if(allowed===false)return response(429,'RATE_LIMITED');
   if(allowed!==true)return unavailable();
   return response(200,'RESERVED');
  }catch{return unavailable();}
  finally{if(fn(lease?.release))try{await lease.release()}catch{}}
 };
}
export function createSharedPinReservationClient({transport,checkCurrent}={}){
 if(!fn(transport)||!fn(checkCurrent))throw TypeError('Approved shared PIN transport and current caller required');
 return async function reserveLogin({pin,ip}={}){
  if(!validPin(pin)||!validBucket(ip))throw Error('Reservation unavailable');
  try{
   if(await checkCurrent()!==true)throw Error();
   // The client transport must bind addressKey to the independently admitted
   // device/address in its signed request context; only pin is in the body.
   // Neither the endpoint nor this client creates a transport credential.
   const result=await transport({method:'POST',path:route,body:{pin},addressKey:ip});
   if(await checkCurrent()!==true||!exact(result?.body,['status']))throw Error();
   if(result.status===200&&result.body.status==='RESERVED')return true;
   if(result.status===429&&result.body.status==='RATE_LIMITED')return false;
   throw Error();
  }catch{throw Object.assign(Error('Reservation unavailable'),{status:503});}
 };
}
