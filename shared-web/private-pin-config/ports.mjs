// Static Web authority client for the existing HC Secure owner service.
// No database, PIN store, limiter, fixture fallback, or environment-selected module.
import {Agent,request} from 'node:https';
import {checkServerIdentity} from 'node:tls';
import {createHash} from 'node:crypto';
const web={projectId:'bb6eb74e-5990-44d0-abb5-d65ed89e4154',environmentId:'64f32196-52c6-4f42-a299-406e181adde8'};
const owner={projectId:'120de974-f2e8-46be-9a00-8eb8b1be4cc4',environmentId:'8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c',serviceId:'8ef9adc0-2a4d-46c0-92cf-ba54834e33b5'};
const base='/internal/hc/pin/authority/v1/',max=524288;
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const atom=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const material=x=>typeof x==='string'&&x.length>0&&x.length<=65536;
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const failure=()=>Error('PIN_AUTHORITY_UNAVAILABLE');
export async function createReviewedPinAuthority({environment:e={},deployment}={}){
 if(!Object.keys(web).every(k=>deployment?.[k]===web[k]))throw failure();
 let origin;try{origin=new URL(e.HC_PIN_AUTHORITY_ORIGIN)}catch{throw failure()}
 if(origin.protocol!=='https:'||origin.origin!==e.HC_PIN_AUTHORITY_ORIGIN||origin.username||origin.password||origin.hostname==='timcorp-projects.com'||!hex(e.HC_PIN_AUTHORITY_SERVER_SHA256)||!hex(e.HC_PIN_GATEWAY_KEY_HEX)||![e.HC_PIN_AUTHORITY_CA_PEM,e.HC_PIN_AUTHORITY_CLIENT_CERT_PEM,e.HC_PIN_AUTHORITY_CLIENT_KEY_PEM].every(material)||!atom(e.HC_PIN_TENANT)||!atom(e.HC_PIN_AUDIENCE))throw failure();
 const tenant=e.HC_PIN_TENANT,audience=e.HC_PIN_AUDIENCE,key=Buffer.from(e.HC_PIN_GATEWAY_KEY_HEX,'hex'),fingerprint=e.HC_PIN_AUTHORITY_SERVER_SHA256;
 const peer=cert=>Buffer.isBuffer(cert?.raw)&&createHash('sha256').update(cert.raw).digest('hex')===fingerprint;
 const agent=new Agent({keepAlive:true,maxSockets:8,maxFreeSockets:2,maxCachedSessions:0,ca:e.HC_PIN_AUTHORITY_CA_PEM,cert:e.HC_PIN_AUTHORITY_CLIENT_CERT_PEM,key:e.HC_PIN_AUTHORITY_CLIENT_KEY_PEM,rejectUnauthorized:true,minVersion:'TLSv1.3',maxVersion:'TLSv1.3',checkServerIdentity:(host,cert)=>checkServerIdentity(host,cert)??(peer(cert)?undefined:failure())});
 let closed=false;
 function call(op,...args){
  if(closed)return Promise.reject(failure());
  const body=Buffer.from(JSON.stringify({args}));
  if(body.length>max)return Promise.reject(failure());
  return new Promise((resolve,reject)=>{
   let done=false,req,timer;
   const finish=(err,value)=>{if(done)return;done=true;clearTimeout(timer);if(err){req?.destroy();reject(failure())}else resolve(value)};
   try{
    req=request(new URL(base+op,origin),{agent,method:'POST',headers:{'Content-Type':'application/json','Content-Length':body.length,'Accept':'application/json','Accept-Encoding':'identity'}},res=>{
     if(res.statusCode!==200||res.headers['content-type']!=='application/json'||res.headers['cache-control']!=='no-store'||res.headers['content-encoding']||res.socket?.authorized!==true||!peer(res.socket?.getPeerCertificate?.()))return finish(failure());
     const chunks=[];let size=0;
     res.on('data',chunk=>{size+=chunk.length;if(size>max)return finish(failure());chunks.push(chunk)});
     res.on('error',()=>finish(failure()));res.on('aborted',()=>finish(failure()));
     res.on('end',()=>{try{const v=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!exact(v,['value']))throw failure();finish(null,v.value)}catch{finish(failure())}});
    });
    req.on('error',()=>finish(failure()));timer=setTimeout(()=>finish(failure()),2000);req.end(body);
   }catch{finish(failure())}
  });
 }
 const preflight=async()=>{try{const r=await call('preflight');return !!(exact(r,['projectId','environmentId','serviceId','tenant','audience','ready'])&&Object.keys(owner).every(k=>r[k]===owner[k])&&r.tenant===tenant&&r.audience===audience&&r.ready===true)}catch{return false}};
 const yes=op=>async()=>{try{return await call(op)===true}catch{return false}};
 const methods=ks=>Object.freeze(Object.fromEntries(ks.map(k=>[k,(...args)=>call(k,...args)])));
 const close=async()=>{if(!closed){closed=true;agent.destroy();key.fill(0)}};
 return Object.freeze({key,tenant,audience,preflight,isCurrent:yes('isCurrent'),verifyCaller:yes('verifyCaller'),close,
  readEnrollment:f=>call('readEnrollment',f),consumeNonce:(n,t)=>call('consumeNonce',n,t),admitLogin:x=>call('admitLogin',x),
  legacyIdentity:Object.freeze({reserveAndVerifyPin:(pin,scope)=>call('authenticatePin',pin,scope),authorize:id=>call('authorize',id)}),
  store:methods(['insert','get','readCurrent','touch','expireIfDue','revoke']),
  continuousSession:methods(['readState','loadPermissions','readIdleMs'])
 });
}
