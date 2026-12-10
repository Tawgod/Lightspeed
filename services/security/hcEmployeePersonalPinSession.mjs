import {createHash,randomBytes} from 'node:crypto';

const base='/HobbyCorner/private/employee/personal/';
const origin='https://timcorp-projects.com';
const cookieName='__Secure-hc-personal';
const lifetime=10*60*1000;
const exact=(x,keys)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const employeeId=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x);
const sessionId=x=>typeof x==='string'&&x.length>=16&&x.length<=250&&/^[A-Za-z0-9_-]+$/.test(x);
const sameBinding=(a,b)=>a?.employeeId===b?.employeeId&&a?.webSessionId===b?.webSessionId;
const tokenOk=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x)&&Buffer.from(x,'base64url').toString('base64url')===x;
const digest=x=>createHash('sha256').update(x).digest('hex');
const reply=(http,status,data={},setCookie='')=>({status:http,body:JSON.stringify({status,...data}),cookie:setCookie});
const cookie=t=>cookieName+'='+t+'; Path='+base+'; Max-Age='+(t?'600':'0')+'; Secure; HttpOnly; SameSite=Strict';
const parseCookie=header=>{
 if(typeof header!=='string'||header.length>4096)return null;
 const found=header.split(';').map(x=>x.trim()).filter(x=>x.startsWith(cookieName+'='));
 if(found.length>1)return null;
 if(!found.length)return '';
 const value=found[0].slice(cookieName.length+1);return tokenOk(value)?value:null;
};
const cleanName=x=>typeof x==='string'&&x.trim().length>0&&x.trim().length<=80&&!/[\x00-\x1f\x7f]/.test(x)?x.trim():null;

// A page-scoped, non-renewing re-check of the existing Timeclock PIN. The
// ingress verifier must derive employeeId and webSessionId from the current
// shared web session, never from request JSON or query parameters.
export function createHcEmployeePersonalPinSession({verifyPin,verifyActiveEmployee,verifyIngress,attempts,store,now=Date.now,randomToken=()=>randomBytes(32).toString('base64url')}={}){
 if(![verifyPin,verifyActiveEmployee,verifyIngress,now,randomToken].every(x=>typeof x==='function')||typeof attempts?.reserve!=='function'||typeof store?.insert!=='function'||typeof store?.get!=='function'||typeof store?.revoke!=='function')throw Error('PERSONAL_PIN_DEPENDENCIES_REQUIRED');
 const result=async context=>{
  try{
   if(!context||typeof context!=='object')return reply(400,'INVALID');
   const bound=await verifyIngress(context);
   if(!exact(bound,['employeeId','webSessionId'])||!employeeId(bound.employeeId)||!sessionId(bound.webSessionId))return reply(403,'DENIED');
   const {method,path,query,body,requestOrigin,contentType}=context;
   if(typeof path!=='string'||!path.startsWith(base)||query!==''||typeof body!=='string'||Buffer.byteLength(body)>1024)return reply(400,'INVALID');
   const route=path.slice(base.length);
   if(![['POST','unlock'],['GET','session'],['POST','logout']].some(([m,r])=>method===m&&route===r))return reply(404,'NOT_FOUND');
   if(method==='POST'&&(requestOrigin!==origin||contentType!=='application/json'))return reply(403,'DENIED');
   if(method==='GET'&&body!=='')return reply(400,'INVALID');
   const raw=parseCookie(context.cookie??'');if(raw===null)return reply(400,'INVALID');
   if(route==='unlock'){
    let payload;try{payload=JSON.parse(body)}catch{return reply(400,'INVALID')}
    if(!exact(payload,['pin'])||typeof payload.pin!=='string'||!/^[0-9]{4}$/.test(payload.pin))return reply(400,'INVALID');
    if(await attempts.reserve({employeeId:bound.employeeId,webSessionId:bound.webSessionId})!==true)return reply(429,'RATE_LIMITED');
    const check=await verifyPin(payload.pin);
    if(!exact(check,['employeeId','name'])||!employeeId(check.employeeId)||check.employeeId!==bound.employeeId||!cleanName(check.name))return reply(401,'NOT_VERIFIED');
    const t=now(),token=randomToken();if(!Number.isSafeInteger(t)||t<0||!tokenOk(token))return reply(503,'UNAVAILABLE');
    const key=digest(token),record={key,employeeId:bound.employeeId,webSessionId:bound.webSessionId,createdAt:t,expiresAt:t+lifetime,revoked:false};
    if(await store.insert(record)!==true)return reply(503,'UNAVAILABLE');
    if(!sameBinding(await verifyIngress(context),bound))return reply(503,'UNAVAILABLE');
    return reply(200,'UNLOCKED',{employee:{employeeId:bound.employeeId,name:cleanName(check.name)},expiresAt:record.expiresAt},cookie(token));
   }
   if(route==='logout'){
    if(body!=='{}')return reply(400,'INVALID');
    if(raw){const rec=await store.get(digest(raw));if(rec&&rec.employeeId===bound.employeeId&&rec.webSessionId===bound.webSessionId)await store.revoke(rec.key)}
    return reply(200,'LOCKED',{},cookie(''));
   }
   if(!raw)return reply(401,'LOCKED');
   const rec=await store.get(digest(raw)),t=now();
   if(!rec||rec.revoked||rec.employeeId!==bound.employeeId||rec.webSessionId!==bound.webSessionId||!Number.isSafeInteger(t)||rec.expiresAt<=t){if(rec&&!rec.revoked)await store.revoke(rec.key);return reply(401,'LOCKED',{},cookie(''))}
   const active=await verifyActiveEmployee(rec.employeeId);
   if(!exact(active,['employeeId','name'])||active.employeeId!==rec.employeeId||!cleanName(active.name)){await store.revoke(rec.key);return reply(401,'LOCKED',{},cookie(''))}
   if(!sameBinding(await verifyIngress(context),bound))return reply(401,'LOCKED',{},cookie(''));
   return reply(200,'AUTHORIZED',{employee:{employeeId:rec.employeeId,name:cleanName(active.name)},expiresAt:rec.expiresAt});
  }catch{return reply(503,'UNAVAILABLE')}
 };
 return Object.freeze({handle:result,authorize:async context=>{const r=await result(context);if(r.status!==200)return null;let body;try{body=JSON.parse(r.body)}catch{return null}return body.status==='AUTHORIZED'?Object.freeze({...body.employee,expiresAt:body.expiresAt}):null;}});
}
