// Owner-side mount candidate, not an authority or a listener. Only the existing
// HC Secure service may supply the actual reviewed callbacks. No startup DDL.
import {createHash} from 'node:crypto';
import {createHcOwnerLocalPinSession} from './hcOwnerLocalPinSession.mjs';
const target={projectId:'120de974-f2e8-46be-9a00-8eb8b1be4cc4',environmentId:'8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c',serviceId:'8ef9adc0-2a4d-46c0-92cf-ba54834e33b5'};
const base='/internal/hc/pin/authority/v1/';
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const id=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const canonical=x=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0?String(x):typeof x==='string'?x:null;
const atom=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const ints=xs=>xs.every(x=>Number.isSafeInteger(x)&&x>=0);
const max=524288;
export function createHcPinAuthorityDispatcher({enabled=false,deployment,tenant,audience,authority:a,resolveLoginBucket,now=Date.now,ownerLocalBrowser=false}={}){
 if(enabled!==true)return null;
 if(!Object.keys(target).every(k=>deployment?.[k]===target[k])||!atom(tenant)||!atom(audience)||![resolveLoginBucket,now,a?.preflight,a?.isCurrent,a?.verifyCaller,a?.readEnrollment,a?.consumeNonce,a?.legacyIdentity?.authorize,a?.admitLogin,...['insert','get','readCurrent','touch','expireIfDue','revoke'].map(k=>a?.store?.[k]),...['readState','loadPermissions','readIdleMs'].map(k=>a?.continuousSession?.[k])].every(f=>typeof f==='function'))throw TypeError('Reviewed existing HC Secure authorities required');
 const combined=typeof a.legacyIdentity.reserveAndVerifyPin==='function';
 const generation=x=>typeof x==='string'&&/^tc1-[a-f0-9]{64}$/.test(x);
 const project=(x,employeeId)=>({id:employeeId,canLookup:true,...(generation(x?.employmentGeneration)?{employmentGeneration:x.employmentGeneration}:{})});
 if(!combined&&![a.reserveLogin,a.legacyIdentity.verifyPin].every(f=>typeof f==='function'))throw TypeError('Existing rate-limited owner required');
 const scope=s=>exact(s,['tenant','environment','audience','site','device','generation'])&&s.tenant===tenant&&s.environment==='test'&&s.audience===audience&&[s.site,s.device,s.generation].every(atom);
 const employeeInput=x=>exact(x,['employeeId','scope'])&&id(x.employeeId)&&scope(x.scope);
 const ops=new Map([
 ['preflight',[0,()=>true,async()=>await a.preflight()===true?{...target,tenant,audience,ready:true}:null]],
 ['isCurrent',[0,()=>true,()=>a.isCurrent()]],['verifyCaller',[0,()=>true,()=>a.verifyCaller()]],
 ['readEnrollment',[1,([f])=>hex(f),f=>a.readEnrollment(f)]],
 ['consumeNonce',[2,([n,t])=>typeof n==='string'&&/^[a-f0-9]{32}$/.test(n)&&ints([t])&&t>now()&&t<=now()+10000,(n,t)=>a.consumeNonce(n,t)]],
 ['verifyGatewayLink',[1,([kid])=>atom(kid),kid=>typeof a.verifyGatewayLink==='function'?a.verifyGatewayLink(kid):false]],
 ['consumeGatewayReplay',[2,([n,t])=>typeof n==='string'&&/^[a-f0-9]{32}$/.test(n)&&ints([t])&&t>now()&&t<=now()+12000,(n,t)=>typeof a.consumeGatewayReplay==='function'?a.consumeGatewayReplay(n,t):false]],
 ['authenticatePin',[2,([p,s])=>typeof p==='string'&&/^\d{4}$/.test(p)&&scope(s),async(pin,s)=>{
   const bucket=await resolveLoginBucket(s);if(typeof bucket!=='string'||bucket.length<1||bucket.length>512||/[\x00-\x20\x7f]/.test(bucket)||await a.verifyCaller()!==true)return {status:'UNAVAILABLE'};
   if(combined){
    const r=await a.legacyIdentity.reserveAndVerifyPin(pin,s,bucket);
    if(await resolveLoginBucket(s)!==bucket||await a.isCurrent()!==true||await a.verifyCaller()!==true)return {status:'UNAVAILABLE'};
    if(r?.status==='RATE_LIMITED'||r?.status==='NOT_VERIFIED')return {status:r.status};
    const employeeId=canonical(r?.employee?.id);
    return r?.status==='VERIFIED'&&id(employeeId)&&r.employee.canLookup===true?{status:'VERIFIED',employee:project(r.employee,employeeId)}:{status:'UNAVAILABLE'};
   }
   const reserved=await a.reserveLogin({pin,ip:bucket});if(reserved===false)return {status:'RATE_LIMITED'};
   if(reserved!==true||await resolveLoginBucket(s)!==bucket||await a.verifyCaller()!==true||await a.isCurrent()!==true)return {status:'UNAVAILABLE'};
   try{const e=await a.legacyIdentity.verifyPin(pin);const employeeId=canonical(e?.id);
    return id(employeeId)&&e.canLookup===true?{status:'VERIFIED',employee:{id:employeeId,canLookup:true}}:{status:'UNAVAILABLE'};
   }catch(err){return {status:err?.status===401?'NOT_VERIFIED':'UNAVAILABLE'}}
 }]],
 ['authorize',[1,([e])=>id(e),async e=>{const r=await a.legacyIdentity.authorize(e);return canonical(r?.id)===e&&r.canLookup===true?project(r,e):null}]],
 ['admitLogin',[1,([x])=>employeeInput(x),x=>a.admitLogin(x)]],
 ['insert',[1,([r])=>hex(r?.key)&&id(r.employeeId)&&scope(r.scope),r=>a.store.insert(r)]],
 ['get',[1,([k])=>hex(k),k=>a.store.get(k)]],
 ['readCurrent',[2,([k,s])=>hex(k)&&scope(s),(k,s)=>a.store.readCurrent(k,s)]],
 ['touch',[5,([k,...xs])=>hex(k)&&ints(xs),(...xs)=>a.store.touch(...xs)]],
 ['expireIfDue',[3,([k,...xs])=>hex(k)&&ints(xs),(...xs)=>a.store.expireIfDue(...xs)]],
 ['revoke',[1,([k])=>hex(k),k=>a.store.revoke(k)]],
 ['readState',[1,([x])=>employeeInput(x),x=>a.continuousSession.readState(x)]],
 ['loadPermissions',[1,([x])=>employeeInput(x),x=>a.continuousSession.loadPermissions(x)]],
 ['readIdleMs',[1,([s])=>scope(s),s=>a.continuousSession.readIdleMs(s)]]
 ]);
 // Composite operation is available only on the authenticated envelope edge;
 // existing raw mTLS dispatcher remains unchanged.
 if(combined&&ownerLocalBrowser===true&&a.ownerLocalBrowser===true){
  const runtime=createHcOwnerLocalPinSession({tenant,audience,authority:a,resolveLoginBucket,now,authenticatePin:(pin,s)=>ops.get('authenticatePin')[2](pin,s)});
  // Web has verified the gateway MAC over the exact body/cookie. The
  // authenticated Web link delegates only the proven fields, not admission.
  // Reserve the same durable gateway nonce and independently recheck enrollment.
  ops.set('browserSessionBound',[1,([x])=>exact(x,['proof','body','cookie'])&&exact(x.proof,['method','path','fingerprint','site','device','generation','issuedAt','nonce'])&&hex(x.proof.fingerprint)&&[x.proof.site,x.proof.device,x.proof.generation].every(atom)&&ints([x.proof.issuedAt])&&typeof x.proof.nonce==='string'&&/^[a-f0-9]{32}$/.test(x.proof.nonce)&&typeof x.proof.method==='string'&&typeof x.proof.path==='string'&&typeof x.body==='string'&&Buffer.byteLength(x.body)<=512&&typeof x.cookie==='string'&&x.cookie.length<=128,async x=>{
   const p=x.proof,deadline=p.issuedAt+7000,start=now();
   const denied=()=>({status:403,body:'{"status":"DENIED"}',cookie:''});
   const unavailable=()=>({status:503,body:'{"status":"UNAVAILABLE"}',cookie:''});
   const current=async()=>{if(now()<p.issuedAt||now()>=deadline||await a.isCurrent()!==true)return false;const e=await a.readEnrollment(p.fingerprint);return !!(e?.active===true&&e.fingerprint===p.fingerprint&&e.site===p.site&&e.device===p.device&&e.generation===p.generation&&Number.isSafeInteger(e.notAfter)&&e.notAfter>now()&&now()<deadline&&await a.isCurrent()===true)};
   if(!await current()||await a.consumeNonce(p.nonce,p.issuedAt+10000)!==true||!await current())return denied();
   const r=await runtime.browser({scope:{tenant,environment:'test',audience,site:p.site,device:p.device,generation:p.generation},deadline,method:p.method,path:p.path,body:x.body,cookie:x.cookie});
   // Fixed status and duration only; never log proof, identity, PIN or cookie.
   console.info('HC_PIN_BOUND_OWNER_RESULT '+JSON.stringify({status:r.status,elapsedMs:now()-start,deadlineRemainingMs:deadline-now()}));
   return r;
  }]);
  ops.set('browserSession',[1,([x])=>exact(x,['scope','deadline','method','path','body','cookie'])&&scope(x.scope)&&ints([x.deadline])&&x.deadline>now()&&x.deadline<=now()+10000&&typeof x.method==='string'&&typeof x.path==='string'&&typeof x.body==='string'&&Buffer.byteLength(x.body)<=512&&typeof x.cookie==='string'&&x.cookie.length<=128,x=>runtime.browser(x)]);
 }
 // Transport admission is independent; callers must use an authenticated,
 // replay-protected receiver. Do not mount this dispatcher as a raw route.
 return Object.freeze({operations:Object.freeze([...ops.keys()]),async dispatch({operation,body}={}){
  const e=ops.get(operation);if(!e||!exact(body,['args'])||!Array.isArray(body.args)||body.args.length!==e[0]||!e[1](body.args)||await a.isCurrent()!==true)throw Error('PIN_AUTHORITY_UNAVAILABLE');
  const result=await e[2](...body.args);if(result===undefined||await a.isCurrent()!==true)throw Error('PIN_AUTHORITY_UNAVAILABLE');return result;
 }});
}
// Preserve original mTLS mount for genuine end-to-end channels.
export function createHcPinAuthorityHandler({enabled=false,peerFingerprint,admitCaller,authority,...config}={}){
 if(enabled!==true)return null;
 if(!hex(peerFingerprint)||typeof admitCaller!=='function')throw TypeError('Reviewed peer admission required');
 const dispatcher=createHcPinAuthorityDispatcher({enabled,authority,...config});
 const current=async(req,op)=>{const peer=req.socket?.getPeerCertificate?.();return req.socket?.encrypted===true&&req.socket.authorized===true&&Buffer.isBuffer(peer?.raw)&&createHash('sha256').update(peer.raw).digest('hex')===peerFingerprint&&await admitCaller(req,op)===true&&await authority.isCurrent()===true};
 const send=(res,status,value)=>{const body=JSON.stringify({value});if(Buffer.byteLength(body)>max)throw Error('Unavailable');res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(body)};
 return async(req,res)=>{
  if(typeof req.url!=='string'||!req.url.startsWith(base))return false;
  const op=req.url.slice(base.length);
  try{
   if(req.method!=='POST'||!dispatcher.operations.includes(op)||!await current(req,op)){send(res,403,null);return true}
   const h=req.headers??{},length=h['content-length'];
   if(h['content-type']!=='application/json'||h['transfer-encoding']||h['content-encoding']||h.cookie||h.authorization||typeof length!=='string'||!/^\d{1,6}$/.test(length)||+length<2||+length>max){send(res,400,null);return true}
   const chunks=[];let n=0;for await(const chunk of req){n+=chunk.length;if(n>+length||n>max)throw Error('Invalid');chunks.push(chunk)}
   const raw=Buffer.concat(chunks).toString('utf8'),b=JSON.parse(raw);
   if(n!==+length||JSON.stringify(b)!==raw||!exact(b,['args'])||!Array.isArray(b.args)||!await current(req,op)){send(res,403,null);return true}
   const result=await dispatcher.dispatch({operation:op,body:b});
   if(result===undefined||!await current(req,op))throw Error('Unavailable');
   send(res,200,result);return true;
  }catch{if(!res.headersSent)send(res,503,null);else res.destroy();return true}
 };
}
