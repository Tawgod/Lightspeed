// Narrow gateway transport for the existing PIN session handler, not a device issuer.
import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {Readable} from 'node:stream';
const origin='https://timcorp-projects.com',host='timcorp-projects.com';
const routes=Object.freeze({'/HobbyCorner/private/session/login':'POST','/HobbyCorner/private/session':'GET','/HobbyCorner/private/session/logout':'POST','/HobbyCorner/private/employee/personal/unlock':'POST','/HobbyCorner/private/employee/personal/session':'GET','/HobbyCorner/private/employee/personal/logout':'POST'});
const personalBase='/HobbyCorner/private/employee/personal/';
const atom=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const timeOk=x=>Number.isSafeInteger(x)&&x>=0;
const keyOk=k=>Buffer.isBuffer(k)&&k.length===32;
const cookieOk=(path,cookie)=>{
 if(typeof cookie!=='string'||cookie.length>256)return false;
 if(path.startsWith(personalBase))return /^__Secure-hc-session=[A-Za-z0-9_-]{43}(; __Secure-hc-personal=[A-Za-z0-9_-]{43})?$/.test(cookie);
 return cookie===''||/^__Secure-hc-session=[A-Za-z0-9_-]{43}$/.test(cookie);
};
const bodyOk=(path,body)=>path===personalBase+'unlock'?body.length>0&&body.length<=1024:path===personalBase+'logout'?body.equals(Buffer.from('{}')):path.endsWith('/login')?body.length>0&&body.length<=512:body.length===0;
const headersOk=(method,path,body,cookie)=>Object.hasOwn(routes,path)&&routes[path]===method&&Buffer.isBuffer(body)&&bodyOk(path,body)&&cookieOk(path,cookie)&&(!path.startsWith(personalBase)||cookie.startsWith('__Secure-hc-session='));
// Bind body and cookie directly inside the MAC: never expose an unkeyed PIN digest.
const mac=(key,proof,body,cookie)=>createHmac('sha256',key).update('hc.gateway.pin/1\n'+proof+'\n'+body.length+'\n').update(body).update('\n'+cookie).digest('hex');
const scopeOk=e=>exact(e,['fingerprint','active','site','device','generation','notAfter'])&&hex(e.fingerprint)&&e.active===true&&[e.site,e.device,e.generation].every(atom)&&timeOk(e.notAfter);
// Only the trusted gateway calls this AFTER independent real device admission,
// canonical origin/CSRF and method/body/cookie validation. Never sign client claims.
export function signHcGatewayPinRequest({key,method,path,body,cookie='',enrollment,now=Date.now}={}){
 const t=now();if(!keyOk(key)||!headersOk(method,path,body,cookie)||!scopeOk(enrollment)||!timeOk(t)||t>=enrollment.notAfter)throw Error('Gateway request not admitted');
 const p={method,path,fingerprint:enrollment.fingerprint,site:enrollment.site,device:enrollment.device,generation:enrollment.generation,issuedAt:t,nonce:randomBytes(16).toString('hex')};
 const proof=Buffer.from(JSON.stringify(p)).toString('base64url');return Object.freeze({'x-hc-gateway-proof':proof,'x-hc-gateway-signature':mac(key,proof,body,cookie)});
}
// Web receiver. consumeNonce must atomically reserve once until expiry in the
// reviewed existing authority (no per-replica fallback). readEnrollment must be
// authoritative, and isCurrent independent of request headers or flags.
export function createHcGatewayPinAdmission({enabled=false,environment,deployment,key,readEnrollment,consumeNonce,isCurrent,ownerBound=false,now=Date.now}={}){
 if(enabled!==true||environment!=='test')return null;
 if(deployment?.projectId!=='bb6eb74e-5990-44d0-abb5-d65ed89e4154'||deployment?.environmentId!=='64f32196-52c6-4f42-a299-406e181adde8'||!keyOk(key)||![readEnrollment,consumeNonce,isCurrent,now].every(f=>typeof f==='function'))throw TypeError('Reviewed gateway admission required');
 const secret=Buffer.from(key),bound=new WeakMap();
 const fresh=(p,t)=>timeOk(t)&&timeOk(p.issuedAt)&&p.issuedAt<=t&&t-p.issuedAt<10000;
 async function current(p){const t=now();if(!fresh(p,t)||await isCurrent()!==true)return null;const e=await readEnrollment(p.fingerprint);const after=now();if(!scopeOk(e)||e.fingerprint!==p.fingerprint||e.site!==p.site||e.device!==p.device||e.generation!==p.generation||!fresh(p,after)||after>=e.notAfter||await isCurrent()!==true)return null;return Object.freeze({site:e.site,device:e.device,generation:e.generation});}
 const admitHost=async req=>{try{if(ownerBound)return null;const p=bound.get(req);return p?await current(p):null}catch{return null}};
 async function bind({method,path,body,cookie='',proof,signature}={}){
  try{
   if(!headersOk(method,path,body,cookie)||typeof proof!=='string'||proof.length>2048||!/^[A-Za-z0-9_-]+$/.test(proof)||!hex(signature)||!timingSafeEqual(Buffer.from(signature,'hex'),Buffer.from(mac(secret,proof,body,cookie),'hex')))return null;
   const raw=Buffer.from(proof,'base64url');if(raw.toString('base64url')!==proof)return null;
   const p=JSON.parse(raw.toString('utf8'));if(!exact(p,['method','path','fingerprint','site','device','generation','issuedAt','nonce'])||p.method!==method||p.path!==path||!hex(p.fingerprint)||![p.site,p.device,p.generation].every(atom)||typeof p.nonce!=='string'||!(/^[a-f0-9]{32}$/).test(p.nonce)||!fresh(p,now()))return null;
   if(!ownerBound&&(!await current(p)||await consumeNonce(p.nonce,p.issuedAt+10000)!==true||!await current(p)))return null;
   // Reconstruct only reviewed headers and exact bytes. Never trust X-Forwarded-
   // Host/User, client identity, raw authorization, or the upstream host header.
   const req=Readable.from(body.length?[Buffer.from(body)]:[]);Object.assign(req,{method,url:path,headers:{host,...(method==='POST'?{origin,'content-type':'application/json','content-length':String(body.length)}:{}),...(cookie?{cookie}:{})}});
   bound.set(req,Object.freeze(p));return req;
  }catch{return null;}
 }
 // Only a previously HMAC-bound and replay-reserved request has an owner
 // context. No browser-supplied scope/deadline. Reserve time for return path.
 const admitBound=async req=>{try{if(ownerBound)return null;const p=bound.get(req);if(!p)return null;const device=await current(p);const deadline=p.issuedAt+7000;return device&&now()<deadline?{device,deadline}:null}catch{return null}};
 // In owner-bound mode the local MAC check is NOT admission. Only the
 // authenticated owner can reserve the proof nonce and admit the device.
 const ownerProof=req=>{const p=bound.get(req);return ownerBound&&p&&fresh(p,now())?structuredClone(p):null};
 return Object.freeze({bind,admitHost,admitBound,ownerProof,release:req=>bound.delete(req)});
}
