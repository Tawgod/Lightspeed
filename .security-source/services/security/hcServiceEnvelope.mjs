// Proposed reusable service-only JWE link. No network listener, routing,
// identity issuer, retry, key discovery, or replay storage fallback.
import {createCipheriv,createDecipheriv,randomBytes,timingSafeEqual} from 'node:crypto';
const ttl=10000,skew=1000,max=524288,maxWire=710000;
const name=x=>typeof x==='string'&&/^[A-Za-z0-9_.-]{1,100}$/.test(x);
const time=x=>Number.isSafeInteger(x)&&x>=0&&x<=Number.MAX_SAFE_INTEGER-ttl-skew;
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const invalid=()=>Error('SERVICE_TRANSPORT_UNAVAILABLE');
const keyOk=k=>Buffer.isBuffer(k)&&k.length===32;
const rid=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
function decode(s,n){if(typeof s!=='string'||!/^[A-Za-z0-9_-]+$/.test(s))throw invalid();const b=Buffer.from(s,'base64url');if(b.toString('base64url')!==s||n!==undefined&&b.length!==n)throw invalid();return b}
function codec(key,kid){
 const header=Buffer.from(JSON.stringify({alg:'dir',enc:'A256GCM',kid,typ:'hc-service+jwe'})).toString('base64url');
 const aad=Buffer.from(header,'ascii');
 return {
  seal(value){const plain=Buffer.from(JSON.stringify(value));if(plain.length>max)throw invalid();const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv,{authTagLength:16});c.setAAD(aad);const out=Buffer.concat([c.update(plain),c.final()]);return [header,'',iv.toString('base64url'),out.toString('base64url'),c.getAuthTag().toString('base64url')].join('.')},
  open(wire){if(typeof wire!=='string'||wire.length>maxWire)throw invalid();const p=wire.split('.');if(p.length!==5||p[0]!==header||p[1]!=='')throw invalid();const encrypted=decode(p[3]);if(encrypted.length>max)throw invalid();const d=createDecipheriv('aes-256-gcm',key,decode(p[2],12),{authTagLength:16});d.setAAD(aad);d.setAuthTag(decode(p[4],16));return JSON.parse(Buffer.concat([d.update(encrypted),d.final()]).toString('utf8'))}
 };
}
function link({linkId,kid,caller,owner,requestKey,responseKey,operations,now=Date.now}={}){
 if(![linkId,kid,caller,owner].every(name)||caller===owner||!keyOk(requestKey)||!keyOk(responseKey)||timingSafeEqual(requestKey,responseKey)||!Array.isArray(operations)||!operations.length||operations.length>100||!operations.every(name)||new Set(operations).size!==operations.length||typeof now!=='function')throw invalid();
 const sendKey=Buffer.from(requestKey),replyKey=Buffer.from(responseKey),allowed=new Set(operations);let closed=false;
 return {request:codec(sendKey,kid),response:codec(replyKey,kid),linkId,caller,owner,allowed,clock(){const t=now();if(closed||!time(t))throw invalid();return t},close(){closed=true;sendKey.fill(0);replyKey.fill(0)}};
}
const requestFields=['v','link','from','to','op','id','issuedAt','expiresAt','body'];
const responseFields=['v','link','from','to','op','id','issuedAt','expiresAt','result'];
const scope=(x,l,from,to)=>x.v===1&&x.link===l.linkId&&x.from===from&&x.to===to&&l.allowed.has(x.op)&&rid(x.id)&&time(x.issuedAt)&&time(x.expiresAt)&&x.expiresAt===x.issuedAt+ttl;
const fresh=(x,t)=>x.issuedAt<=t+skew&&t<x.expiresAt;
// exchange must use a fixed reviewed HTTPS destination, bounded response body,
// timeout, no redirects/retries, no plaintext fallback or arbitrary URL.
export function createHcServiceEnvelopeClient({exchange,isCurrent,...config}={}){
 if(typeof exchange!=='function'||typeof isCurrent!=='function')throw invalid();const l=link(config);
 return Object.freeze({async call(op,body){try{
  if(!l.allowed.has(op)||body===undefined||await isCurrent(op)!==true)throw invalid();
  const issuedAt=l.clock(),id=randomBytes(16).toString('hex'),expiresAt=issuedAt+ttl;
  const wire=l.request.seal({v:1,link:l.linkId,from:l.caller,to:l.owner,op,id,issuedAt,expiresAt,body});
  const reply=l.response.open(await exchange(wire));
  if(!exact(reply,responseFields)||!scope(reply,l,l.owner,l.caller)||reply.op!==op||reply.id!==id||reply.issuedAt!==issuedAt||reply.expiresAt!==expiresAt||!fresh(reply,l.clock())||await isCurrent(op)!==true||!fresh(reply,l.clock()))throw invalid();return reply.result;
 }catch{throw invalid()}},close:()=>l.close()});
}
// consumeNonce MUST be an existing authoritative, atomic, durable insert-once
// operation scoped to linkId+requestId across replicas/rotations. No fallback.
// dispatch MUST enforce the exact service's domain authorization and currentness.
export function createHcServiceEnvelopeReceiver({consumeNonce,isCurrent,dispatch,...config}={}){
 if(![consumeNonce,isCurrent,dispatch].every(f=>typeof f==='function'))throw invalid();const l=link(config);
 return Object.freeze({async accept(wire){try{
  const p=l.request.open(wire);if(!exact(p,requestFields)||!scope(p,l,l.caller,l.owner)||!fresh(p,l.clock())||await isCurrent(p.op)!==true||!fresh(p,l.clock()))return null;
  if(await consumeNonce({linkId:l.linkId,requestId:p.id,expiresAt:p.expiresAt+skew})!==true||await isCurrent(p.op)!==true||!fresh(p,l.clock()))return null;
  const result=await dispatch(Object.freeze({caller:l.caller,owner:l.owner,operation:p.op,requestId:p.id,body:p.body}));
  if(result===undefined||await isCurrent(p.op)!==true||!fresh(p,l.clock()))return null;
  return l.response.seal({v:1,link:l.linkId,from:l.owner,to:l.caller,op:p.op,id:p.id,issuedAt:p.issuedAt,expiresAt:p.expiresAt,result});
 }catch{return null}},close:()=>l.close()});
}
