// Server-only shared Web consumer of the deployed Orders domain service.
// Transport and the tool-specific lease come from the existing owners. This
// module never forwards a browser header/cookie or creates a grant/credential.
import {filterUnifiedOrderView} from './unified-orders-list-view.mjs';
const atom=x=>typeof x==='string'&&x.length>0&&x.length<=200&&!/[\x00-\x1f\x7f]/.test(x);
const utc=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const out=(status,error)=>({status,body:{error}});
const unavailable=()=>out(503,'READ_UNAVAILABLE');
const denied=()=>out(401,'SESSION_REQUIRED');
const fn=x=>typeof x==='function';
export function createOrdersWebListRead({admit,transport,clock=()=>Date.now()}={}){
 if(!fn(admit)||!fn(transport)||!fn(clock))throw TypeError('Approved Orders service transport and current tool admission required');
 return async function read(originalRequest){
  if(!originalRequest||typeof originalRequest!=='object')return denied();
  let lease;try{lease=await admit(originalRequest)}catch{return unavailable();}
  if(lease?.status==='DENIED')return out(403,'FORBIDDEN');
  if(lease?.status!=='ADMITTED')return denied();
  if(!atom(lease.revision)||!fn(lease.checkCurrent))return unavailable();
  const revision=lease.revision;
  const current=async()=>{try{return lease.revision===revision&&await lease.checkCurrent()===true&&lease.revision===revision}catch{return false}};
  if(!await current())return denied();
  let reply;
  // Exact server-side path; the approved transport derives the service identity
  // and scope from its own admitted lease, not arbitrary caller parameters.
  try{reply=await transport({lease,method:'GET',path:'/api/orders/unified-list'});}catch{return await current()?unavailable():denied();}
  if(!await current())return denied();
  if(reply?.status===401)return denied();
  if(reply?.status===403)return out(403,'FORBIDDEN');
  const b=reply?.body;
  if(reply?.status!==200||!exact(b,['revision','coverage','observedAt','value'])||b.coverage!=='COMPLETE'||!utc(b.observedAt)||!Array.isArray(b.value)||b.value.length>2000)return unavailable();
  if(b.revision!==revision)return denied();
  const observedAt=b.observedAt;
  let value;
  try{
   // Existing list validation also copies only known display fields.
   const safeLabel=x=>typeof x==='string'&&x.length<=2000;
   if(b.value.some(x=>!safeLabel(x?.customerName)||!safeLabel(x?.itemName)||!safeLabel(x?.status)||!(x.sku===null||safeLabel(x.sku))||!(x.allocationStatus===null||safeLabel(x.allocationStatus))))return unavailable();
   value=filterUnifiedOrderView(b.value,{view:'all'});
  }catch{return unavailable();}
  if(!await current())return denied();
  let age;try{age=clock()-Date.parse(observedAt)}catch{return unavailable()}
  if(!Number.isFinite(age)||age<0||age>60000)return unavailable();
  return {status:200,body:{revision,coverage:'COMPLETE',observedAt,value}};
 };
}
