// Owner-side operational transport on the existing HC Secure process.
// Reuses existing admission, domain consumer and admin boundary; no raw HTTP
// business mount, generic relay, new session issuer or policy evaluator.
import {createHash} from 'node:crypto';
import {createHcServiceEnvelopeReceiver} from './hcServiceEnvelope.mjs';
import {createHcServiceHttpsHandler} from './hcServiceHttps.mjs';
import {hcOperationsProfile,readHcOperationsKeys,classifyHcOperation,exact,tokenOk} from './hcOperationalBrowserContract.mjs';
const origin='https://timcorp-projects.com',fail=()=>Error('OPERATIONS_UNAVAILABLE');
const reply=(status,code)=>({status,body:JSON.stringify({status:code}),cookie:''});
const sha=t=>createHash('sha256').update(t,'ascii').digest('hex');
const atom=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const fields=['path','query','method','origin','fetchSite','action','contentType','body','sessionToken','deviceToken','deadline'];
export function createHcOperationalBrowserOwner({environment,admission,createAdminBoundary,domainConsumer,verifyEnrollmentStart,now=Date.now}={}){
 const cfg=readHcOperationsKeys(environment);
 if(!['readEnrollment','verifyLink','consumeReplay'].every(k=>typeof admission?.[k]==='function')||typeof now!=='function'||createAdminBoundary!==undefined&&(typeof createAdminBoundary!=='function'||typeof verifyEnrollmentStart!=='function')||domainConsumer!==undefined&&typeof domainConsumer?.execute!=='function')throw fail();
 const contexts=new WeakMap();
 // Only a request admitted by this authenticated receiver can be passed to
 // the existing admin boundary. The admin implementation independently
 // verifies current session, strong factor and target-specific permission.
 const admin=createAdminBoundary?.({admit:async(req,route)=>{
  const v=contexts.get(req);if(!v||v.kind!==route.kind||now()>=v.deadline)return null;
  return v.context;
 }});
 if(admin&&typeof admin.handle!=='function')throw fail();
 const current=()=>admission.verifyLink(cfg.linkId,cfg.kid);
 async function dispatch(call){
  if(call.caller!==cfg.caller||call.owner!==cfg.owner||call.operation!==hcOperationsProfile.operation)return reply(403,'DENIED');
  const x=call.body,t=now();
  if(!exact(x,fields)||!Number.isSafeInteger(x.deadline)||x.deadline<=t||x.deadline>t+7000||!['',origin].includes(x.origin)||x.method==='POST'&&x.origin!==origin||x.fetchSite!=='same-origin'||!['','1'].includes(x.action)||typeof x.body!=='string'||Buffer.byteLength(x.body)>32768||typeof x.sessionToken!=='string'||typeof x.deviceToken!=='string'||x.sessionToken!==''&&!tokenOk(x.sessionToken)||x.deviceToken!==''&&!tokenOk(x.deviceToken)||x.method==='GET'&&(x.body!==''||x.contentType!=='')||x.method==='POST'&&x.contentType!=='application/json')return reply(403,'DENIED');
  const route=classifyHcOperation(x.path,x.query,x.method);
  if(!route||route.kind!=='domain'&&x.action!=='1')return reply(403,'DENIED');
  const fingerprint=x.deviceToken?sha(x.deviceToken):null;
  const readDevice=async()=>{
   if(!fingerprint)return null;
   const d=await admission.readEnrollment(fingerprint);
   return d?.active===true&&d.fingerprint===fingerprint&&[d.site,d.device,d.generation].every(atom)&&Number.isSafeInteger(d.notAfter)&&d.notAfter>now()?d:null;
  };
  const device=await readDevice();
  const scope=device?{tenant:'hobby-corner',environment:'test',audience:'hc-tools',site:device.site,device:device.device,generation:device.generation}:null;
  if(route.kind==='enrollment'){
   if(!admin)return reply(503,'UNAVAILABLE');
   if(route.route==='device/request'&&(device||await verifyEnrollmentStart({fingerprint})!==true))return reply(403,'DENIED');
   if(route.route==='device/status'&&!fingerprint)return reply(403,'DENIED');
  }else if(!scope||!x.sessionToken)return reply(403,'DENIED');
  if(now()>=x.deadline||await current()!==true)return reply(503,'UNAVAILABLE');
  if(route.kind==='domain'){
   if(!domainConsumer)return reply(503,'UNAVAILABLE');
   const result=await domainConsumer.execute({scope,deadline:x.deadline,token:x.sessionToken,routeId:route.routeId,input:route.input});
   const after=await readDevice();
   if(now()>=x.deadline||!after||after.site!==device.site||after.device!==device.device||after.generation!==device.generation||await current()!==true)return reply(403,'DENIED');
   if(result?.status!=='AUTHORIZED')return reply(result?.status==='UNAVAILABLE'?503:403,result?.status==='UNAVAILABLE'?'UNAVAILABLE':'DENIED');
   const body=JSON.stringify(result.data);if(typeof body!=='string'||Buffer.byteLength(body)>262144)return reply(503,'UNAVAILABLE');
   return {status:200,body,cookie:''};
  }
  if(!admin)return reply(503,'UNAVAILABLE');
  const req=Object.freeze({path:x.path,method:x.method,origin:x.origin,fetchSite:x.fetchSite,action:x.action,contentType:x.contentType,body:x.body});
  // Enrollment uses the existing durable rate limiter. Until trusted per-source
  // edge observations are commissioned, a single shared request bucket is
  // deliberately stricter (6/min across the gateway), never a client claim.
  const context=route.kind==='enrollment'?Object.freeze({unadmitted:!device,bucket:'canonical-gateway-enrollment',...(route.route==='device/status'?{deviceCookie:x.deviceToken}:{})}):Object.freeze({scope,token:x.sessionToken,deadline:x.deadline});
  contexts.set(req,{kind:route.kind,context,deadline:x.deadline});
  try{
   const r=await admin.handle(req);
   if(!r||!Number.isInteger(r.status)||typeof r.body!=='string'||Buffer.byteLength(r.body)>262144||typeof r.cookie!=='string'||now()>=x.deadline||await current()!==true)return reply(503,'UNAVAILABLE');
   if(route.kind==='admin'){
    const after=await readDevice();if(!after||after.site!==device.site||after.device!==device.device||after.generation!==device.generation)return x.method==='POST'?reply(503,'UNAVAILABLE'):reply(403,'DENIED');
   }
   return {status:r.status,body:r.body,cookie:r.cookie};
  }finally{contexts.delete(req)}
 }
 const receiver=createHcServiceEnvelopeReceiver({...cfg,now,isCurrent:current,consumeNonce:admission.consumeReplay,dispatch});
 return Object.freeze({handle:createHcServiceHttpsHandler({path:hcOperationsProfile.path,receiver}),close:receiver.close,accept:receiver.accept});
}
