// Existing Orders service only; reuse its one initialized limiter and identity.
import {createHcPinLinkClient,createHcPinLinkMount,readHcPinLink} from './hcPinLinkProfiles.mjs';
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const id=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const canonical=x=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0?String(x):typeof x==='string'?x:null;
const atom=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const fail=()=>Error('PIN_ORDERS_UNAVAILABLE');
export const hcOrdersPinEdgePath='/internal/hc/pin/orders-envelope/v1';
export function createHcOrdersPinEdge({environment:e,loginLimiter,identity,scannerPool}={}){
 if(e.HC_PIN_ORDERS_ENABLED!=='true')return null;
 if(e.RAILWAY_PROJECT_ID!=='f7e91de7-43f6-472e-b4ca-46b0623f8e0e'||e.RAILWAY_ENVIRONMENT_ID!=='c562fbb2-8431-4beb-834d-6938b3a2ad10'||e.RAILWAY_SERVICE_ID!=='51d921cd-70e4-47d7-9073-9dca6e83df5b'||e.SCANNER_ENABLED!=='true'||new URL(e.SCANNER_TIMECLOCK_ORIGIN).href!=='http://timeclock.railway.internal:8080/'||![loginLimiter,identity?.verifyPin,identity?.authorize,scannerPool?.query].every(f=>typeof f==='function'))throw fail();
 const control=createHcPinLinkClient({environment:e,linkId:'hc-orders-secure',origin:e.HC_PIN_AUTHORITY_ORIGIN});
 const scope=s=>exact(s,['tenant','environment','site','device','audience','generation'])&&s.tenant==='hobby-corner'&&s.environment==='test'&&s.audience==='hc-tools'&&[s.site,s.device,s.generation].every(atom);
 const inbound=readHcPinLink(e,'hc-secure-orders');
 const current=async()=>{try{return await control.call('isCurrent',{kid:inbound.kid})===true}catch{return false}};
 const bucket=async s=>scope(s)?control.call('resolveLoginBucket',{scope:s,kid:inbound.kid}):null;
 const safeEmployee=r=>{const employeeId=canonical(r?.id);return id(employeeId)&&r.canLookup===true&&typeof r.employmentGeneration==='string'&&/^tc1-[a-f0-9]{64}$/.test(r.employmentGeneration)?{id:employeeId,canLookup:true,employmentGeneration:r.employmentGeneration}:null};
 const preflight=async()=>{try{
  // Read-only proof of the exact already initialized shared limiter relation
  // and effective privileges; never spend a live attempt for health.
  const q=await scannerPool.query("SELECT current_database() IS NOT NULL AS db, to_regclass('scanner_login_limits') IS NOT NULL AS present, has_table_privilege(to_regclass('scanner_login_limits'),'SELECT,INSERT,UPDATE') AS rw");
  return q.rows?.length===1&&q.rows[0].db===true&&q.rows[0].present===true&&q.rows[0].rw===true&&await control.call('preflight',{})===true;
 }catch{return false}};
 const mount=createHcPinLinkMount({environment:e,linkId:'hc-secure-orders',verifyLink:current,
  consumeReplay:({requestId,expiresAt})=>control.call('reserveInboundNonce',{requestId,expiresAt,kid:inbound.kid}),
  async dispatch({operation,body}){
   if(operation==='preflight'&&exact(body,[]))return preflight();
   if(operation==='authorize'&&exact(body,['employeeId'])&&id(body.employeeId)){const r=safeEmployee(await identity.authorize(body.employeeId,{timeoutMs:1200,employmentGeneration:true}));return r?.id===body.employeeId?r:null}
   if(operation!=='authenticatePin'||!exact(body,['pin','scope','bucket'])||typeof body.pin!=='string'||!/^\d{4}$/.test(body.pin)||!scope(body.scope)||typeof body.bucket!=='string'||!body.bucket.startsWith('device:')||body.bucket.length>512)throw fail();
   if(await bucket(body.scope)!==body.bucket||await current()!==true)return {status:'UNAVAILABLE'};
   const allowed=await loginLimiter({pin:body.pin,ip:body.bucket,deadlineMs:1000});
   if(allowed===false)return {status:'RATE_LIMITED'};
   if(allowed!==true||await bucket(body.scope)!==body.bucket||await current()!==true)return {status:'UNAVAILABLE'};
   try{const r=safeEmployee(await identity.verifyPin(body.pin,{timeoutMs:1200,employmentGeneration:true}));return r?{status:'VERIFIED',employee:r}:{status:'UNAVAILABLE'}}catch(err){return {status:err?.status===401?'NOT_VERIFIED':'UNAVAILABLE'}}
  }});
 return Object.freeze({handle:mount.handle,close(){mount.close();control.close()}});
}
