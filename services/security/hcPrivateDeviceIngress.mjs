// Proposed CR-02 direct TLS transport for the existing Core listener. No second
// identity/session engine, proxy header trust, secret discovery or listener start.
import {createServer} from 'node:https';
import {createHash,constants} from 'node:crypto';
import {createSecureContext} from 'node:tls';
const projectId='bb6eb74e-5990-44d0-abb5-d65ed89e4154';
const environmentId='64f32196-52c6-4f42-a299-406e181adde8';
const atom=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const pem=x=>typeof x==='string'||Buffer.isBuffer(x);
const nowOk=x=>Number.isSafeInteger(x)&&x>=0;
export function createHcPrivateDeviceIngress({enabled=false,environment,deployment,origin,tls,readEnrollment,isCurrent,now=Date.now}={}){
 if(enabled!==true||environment!=='test')return null;
 const u=new URL(origin);
 if(deployment?.projectId!==projectId||deployment?.environmentId!==environmentId||u.protocol!=='https:'||u.origin!==origin||!pem(tls?.key)||!pem(tls?.cert)||!pem(tls?.ca)||![readEnrollment,isCurrent,now].every(x=>typeof x==='function'))throw TypeError('Reviewed direct private TLS ingress required');
 const options={key:tls.key,cert:tls.cert,ca:tls.ca,requestCert:true,rejectUnauthorized:true,minVersion:'TLSv1.3',maxVersion:'TLSv1.3',secureOptions:constants.SSL_OP_NO_TICKET,ALPNProtocols:['http/1.1']};
 createSecureContext(options); // reject malformed TLS material before composition
 const requests=new WeakSet();let built=false;
 async function admitHost(req){
  try{
   if(!requests.has(req)||req.headers.host!==u.host||req.headers.origin!==undefined&&req.headers.origin!==origin||req.headers['sec-fetch-site']!==undefined&&!['same-origin','none'].includes(req.headers['sec-fetch-site'])||req.socket.encrypted!==true||req.socket.authorized!==true||await isCurrent()!==true)return null;
   const peer=req.socket.getPeerCertificate();const t=now();
   if(!Buffer.isBuffer(peer?.raw)||!nowOk(t)||!Number.isFinite(Date.parse(peer.valid_from))||!Number.isFinite(Date.parse(peer.valid_to))||t<Date.parse(peer.valid_from)||t>=Date.parse(peer.valid_to))return null;
   const fingerprint=createHash('sha256').update(peer.raw).digest('hex');
   const e=await readEnrollment(fingerprint);const after=now();
   if(!exact(e,['fingerprint','active','site','device','generation','notAfter'])||e.fingerprint!==fingerprint||e.active!==true||![e.site,e.device,e.generation].every(atom)||!nowOk(e.notAfter)||!nowOk(after)||after<t||after>=e.notAfter||after>=Date.parse(peer.valid_to)||await isCurrent()!==true)return null;
   return Object.freeze({site:e.site,device:e.device,generation:e.generation});
  }catch{return null;}
 }
 function createTransportServer(handler){
  if(built||typeof handler!=='function')throw TypeError('One reviewed Core listener required');built=true;
  const server=createServer(options,async(req,res)=>{
   requests.add(req);
   try{if(!await admitHost(req)){res.writeHead(403,{'Cache-Control':'no-store','Content-Type':'application/json'});res.end('{"status":"HOST_DENIED"}');return;}await handler(req,res);}
   catch{if(!res.headersSent){res.writeHead(503,{'Cache-Control':'no-store','Content-Type':'application/json'});res.end('{"status":"UNAVAILABLE"}');}else res.destroy();}
   finally{requests.delete(req);}
  });
  return server;
 }
 return Object.freeze({admitHost,createTransportServer});
}
