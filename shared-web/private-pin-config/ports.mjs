// Static Web authority client: exact fixed service origin, encrypted application
// envelope across Railway's TLS-terminating edge. No direct database or PIN verifier.
import {createHcServiceEnvelopeClient} from '../../.security-source/services/security/hcServiceEnvelope.mjs';
import {createHcServiceHttpsExchange} from '../../.security-source/services/security/hcServiceHttps.mjs';
const web={projectId:'bb6eb74e-5990-44d0-abb5-d65ed89e4154',environmentId:'64f32196-52c6-4f42-a299-406e181adde8'};
const owner={projectId:'120de974-f2e8-46be-9a00-8eb8b1be4cc4',environmentId:'8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c',serviceId:'8ef9adc0-2a4d-46c0-92cf-ba54834e33b5'};
const path='/internal/hc/pin/authority-envelope/v1';
const operations=['preflight','isCurrent','verifyCaller','readEnrollment','consumeNonce','verifyGatewayLink','consumeGatewayReplay','authenticatePin','authorize','admitLogin','insert','get','readCurrent','touch','expireIfDue','revoke','readState','loadPermissions','readIdleMs','browserSession'];
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const atom=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const fail=()=>Error('PIN_AUTHORITY_UNAVAILABLE');
export async function createReviewedPinAuthority({environment:e={},deployment}={}){
 if(!Object.keys(web).every(k=>deployment?.[k]===web[k]))throw fail();
 let origin;try{origin=new URL(e.HC_PIN_AUTHORITY_ORIGIN)}catch{throw fail()}
 if(origin.protocol!=='https:'||origin.origin!==e.HC_PIN_AUTHORITY_ORIGIN||!origin.hostname.endsWith('.up.railway.app')||origin.port||!hex(e.HC_PIN_GATEWAY_KEY_HEX)||!hex(e.HC_PIN_WEB_SECURE_REQUEST_KEY_HEX)||!hex(e.HC_PIN_WEB_SECURE_RESPONSE_KEY_HEX)||new Set([e.HC_PIN_GATEWAY_KEY_HEX,e.HC_PIN_WEB_SECURE_REQUEST_KEY_HEX,e.HC_PIN_WEB_SECURE_RESPONSE_KEY_HEX]).size!==3||!atom(e.HC_PIN_WEB_SECURE_KID)||!atom(e.HC_PIN_TENANT)||!atom(e.HC_PIN_AUDIENCE))throw fail();
 const tenant=e.HC_PIN_TENANT,audience=e.HC_PIN_AUDIENCE,key=Buffer.from(e.HC_PIN_GATEWAY_KEY_HEX,'hex');
 const transport=createHcServiceHttpsExchange({origin:origin.origin,path});
 const browserTransport=createHcServiceHttpsExchange({origin:origin.origin,path,timeoutMs:7000});
 let closed=false;
 const channel=createHcServiceEnvelopeClient({linkId:'hc-web-secure',caller:'hc-tools-web',owner:'hc-secure',kid:e.HC_PIN_WEB_SECURE_KID,requestKey:Buffer.from(e.HC_PIN_WEB_SECURE_REQUEST_KEY_HEX,'hex'),responseKey:Buffer.from(e.HC_PIN_WEB_SECURE_RESPONSE_KEY_HEX,'hex'),operations,isCurrent:()=>!closed,exchange:wire=>transport.exchange(wire)});
 const browserChannel=createHcServiceEnvelopeClient({linkId:'hc-web-secure',caller:'hc-tools-web',owner:'hc-secure',kid:e.HC_PIN_WEB_SECURE_KID,requestKey:Buffer.from(e.HC_PIN_WEB_SECURE_REQUEST_KEY_HEX,'hex'),responseKey:Buffer.from(e.HC_PIN_WEB_SECURE_RESPONSE_KEY_HEX,'hex'),operations:['browserSessionBound'],isCurrent:()=>!closed,exchange:browserTransport.exchange});
 const call=(op,...args)=>channel.call(op,{args});
 const preflight=async()=>{try{const r=await call('preflight');return !!(exact(r,['projectId','environmentId','serviceId','tenant','audience','ready'])&&Object.keys(owner).every(k=>r[k]===owner[k])&&r.tenant===tenant&&r.audience===audience&&r.ready===true)}catch{return false}};
 const yes=op=>async()=>{try{return await call(op)===true}catch{return false}};
 const methods=ks=>Object.freeze(Object.fromEntries(ks.map(k=>[k,(...args)=>call(k,...args)])));
 const close=async()=>{if(!closed){closed=true;channel.close();browserChannel.close();transport.close();browserTransport.close();key.fill(0)}};
 return Object.freeze({key,tenant,audience,requireGeneration:true,preflight,isCurrent:yes('isCurrent'),verifyCaller:yes('verifyCaller'),close,
  browserSessionBound:x=>browserChannel.call('browserSessionBound',{args:[x]}),readEnrollment:f=>call('readEnrollment',f),consumeNonce:(n,t)=>call('consumeNonce',n,t),admitLogin:x=>call('admitLogin',x),verifyGatewayLink:k=>call('verifyGatewayLink',k),consumeGatewayReplay:(n,t)=>call('consumeGatewayReplay',n,t),
  legacyIdentity:Object.freeze({reserveAndVerifyPin:(pin,scope)=>call('authenticatePin',pin,scope),authorize:id=>call('authorize',id)}),
  store:methods(['insert','get','readCurrent','touch','expireIfDue','revoke']),
  continuousSession:methods(['readState','loadPermissions','readIdleMs'])
 });
}
