// Canonical Timcorp ingress for literal operation routes. PIN/session transport
// unchanged. Cookies remain encrypted on the dedicated owner link.
import {createHcServiceEnvelopeClient} from './hcServiceEnvelope.mjs';
import {createHcServiceHttpsExchange} from './hcServiceHttps.mjs';
import {hcOperationsProfile,readHcOperationsKeys,classifyHcOperation,tokenOk,exact} from './hcOperationalBrowserContract.mjs';
const origin='https://timcorp-projects.com';
const headers={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','x-robots-tag':'noindex, nofollow, noarchive, nosnippet','referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"};
const reply=(status,code)=>new Response(JSON.stringify({status:code}),{status,headers});
const statuses=new Set([200,400,401,403,404,405,409,410,429,503]);
function cookie(raw,name){const parts=raw.split(';').map(x=>x.trim()).filter(x=>x.split('=')[0].trim()===name);if(!parts.length)return '';if(parts.length!==1||!parts[0].startsWith(name+'=')||!tokenOk(parts[0].slice(name.length+1)))throw Error('COOKIE');return parts[0].slice(name.length+1)}
async function body(req){const length=req.headers.get('content-length');if(req.method==='GET'){if(req.body||length!==null&&length!=='0')throw Error('BODY');return ''}
 if(req.headers.get('content-type')!=='application/json'||!length||!/^[1-9][0-9]{0,4}$/.test(length)||+length>32768||!req.body)throw Error('BODY');
 const reader=req.body.getReader(),chunks=[];let n=0;try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>+length){await reader.cancel();throw Error('BODY')}chunks.push(Buffer.from(value))}}finally{reader.releaseLock()}
 if(n!==+length)throw Error('BODY');const raw=Buffer.concat(chunks).toString('utf8'),p=JSON.parse(raw);if(!p||Object.getPrototypeOf(p)!==Object.prototype)throw Error('BODY');return raw
}
export function createHcOperationalBrowserGateway({link=null,trustRailwayEnvironment=false,now=Date.now}={}){
 async function handle(req){
  const u=new URL(req.url),route=classifyHcOperation(u.pathname,u.search,req.method);
  if(!route)return null;
  const canonical=u.origin===origin||trustRailwayEnvironment===true&&u.origin==='http://timcorp-projects.com'&&req.headers.get('host')==='timcorp-projects.com'&&req.headers.get('x-forwarded-host')==='timcorp-projects.com'&&req.headers.get('x-forwarded-proto')==='https';
  if(!canonical||u.hash||req.headers.has('authorization')||req.headers.has('transfer-encoding')||req.headers.has('content-encoding')||req.headers.get('sec-fetch-site')!=='same-origin'||req.headers.has('origin')&&req.headers.get('origin')!==origin||req.method==='POST'&&req.headers.get('origin')!==origin||route.kind!=='domain'&&req.headers.get('x-hc-action')!=='1')return reply(403,'DENIED');
  if(typeof link?.call!=='function')return reply(503,'UNAVAILABLE');
  try{
   const raw=req.headers.get('cookie')??'',deviceToken=cookie(raw,'__Secure-hc-device'),sessionToken=cookie(raw,'__Secure-hc-session');
   if(route.kind!=='enrollment'&&(!deviceToken||!sessionToken)||route.route==='device/status'&&!deviceToken)return reply(403,'DENIED');
   const data=await body(req),deadline=now()+7000;
   const r=await link.call(hcOperationsProfile.operation,{path:u.pathname,query:u.search,method:req.method,origin:req.headers.get('origin')??'',fetchSite:'same-origin',action:req.headers.get('x-hc-action')??'',contentType:req.headers.get('content-type')??'',body:data,sessionToken,deviceToken,deadline});
   if(now()>=deadline||!exact(r,['status','body','cookie'])||!statuses.has(r.status)||typeof r.body!=='string'||Buffer.byteLength(r.body)>262144||typeof r.cookie!=='string')return reply(503,'UNAVAILABLE');
   const p=JSON.parse(r.body);if(!p||Object.getPrototypeOf(p)!==Object.prototype)return reply(503,'UNAVAILABLE');
   const suffix='; Path=/HobbyCorner/; Secure; HttpOnly; SameSite=Strict; Max-Age=31622400',prefix='__Secure-hc-device=';
   if(r.cookie){if(route.route!=='device/request'||r.status!==200||p.status!=='PENDING'||!r.cookie.startsWith(prefix)||!r.cookie.endsWith(suffix)||!tokenOk(r.cookie.slice(prefix.length,-suffix.length)))return reply(503,'UNAVAILABLE')}
   if(route.route==='device/request'&&r.status===200&&(!r.cookie||p.status!=='PENDING'))return reply(503,'UNAVAILABLE');
   return new Response(r.body,{status:r.status,headers:{...headers,...(r.cookie?{'set-cookie':r.cookie}:{})}});
  }catch{return reply(503,'UNAVAILABLE')}
 }
 return Object.freeze({handle});
}
export function createHcActualOperationalGateway(e=process.env,{trustRailwayEnvironment=false}={}){
 if(e.HC_OPERATIONS_GATEWAY_ENABLED!=='true')return createHcOperationalBrowserGateway({trustRailwayEnvironment});
 if(!trustRailwayEnvironment)throw Error('OPERATIONS_TARGET_UNAVAILABLE');
 const cfg=readHcOperationsKeys(e),transport=createHcServiceHttpsExchange({origin:hcOperationsProfile.origin,path:hcOperationsProfile.path,timeoutMs:6500});
 const client=createHcServiceEnvelopeClient({...cfg,isCurrent:()=>true,exchange:transport.exchange});
 const g=createHcOperationalBrowserGateway({link:client,trustRailwayEnvironment});
 return Object.freeze({...g,close(){client.close();transport.close()}});
}
