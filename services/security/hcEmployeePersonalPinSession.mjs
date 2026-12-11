import {createHash,randomBytes} from 'node:crypto';

const base='/HobbyCorner/private/employee/personal/';
const origin='https://timcorp-projects.com';
const cookieName='__Secure-hc-personal';
const lifetime=10*60*1000;
const exact=(x,keys)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const employeeId=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x);
const sessionId=x=>typeof x==='string'&&x.length>=16&&x.length<=250&&/^[A-Za-z0-9_-]+$/.test(x);
const sameBinding=(a,b)=>a?.employeeId===b?.employeeId&&a?.webSessionId===b?.webSessionId;
const gatewayAdmissionOk=x=>exact(x,['device','deadline','proof'])&&((x.proof===null&&exact(x.device,['site','device','generation'])&&[x.device.site,x.device.device,x.device.generation].every(v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v))&&Number.isSafeInteger(x.deadline)&&x.deadline>0)||(x.device===null&&x.deadline===null&&exact(x.proof,['method','path','fingerprint','site','device','generation','issuedAt','nonce'])));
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
// ingress verifier must validate the Security-approved gateway proof and derive
// employeeId and webSessionId from the current shared session cookie; never from
// request JSON, query parameters or browser-supplied identity fields.
export function createHcEmployeePersonalPinSession({verifyPin,authenticatePin,runOperation,verifyActiveEmployee,verifyIngress,attempts,store,now=Date.now,randomToken=()=>randomBytes(32).toString('base64url')}={}){
 if(![verifyActiveEmployee,verifyIngress,now,randomToken].every(x=>typeof x==='function')||(typeof authenticatePin!=='function'&&(typeof verifyPin!=='function'||typeof attempts?.reserve!=='function'))||typeof store?.insert!=='function'||typeof store?.get!=='function'||typeof store?.revoke!=='function')throw Error('PERSONAL_PIN_DEPENDENCIES_REQUIRED');
 const result=async context=>{
  try{
   if(!context||typeof context!=='object')return reply(400,'INVALID');
   if(!gatewayAdmissionOk(context.verifiedGateway))return reply(403,'DENIED');
   const bound=await verifyIngress(context);
   if(!exact(bound,['employeeId','webSessionId'])||!employeeId(bound.employeeId)||!sessionId(bound.webSessionId))return reply(403,'DENIED');
   const {method,path,query,body,requestOrigin,contentType}=context;
   if(typeof path!=='string'||!path.startsWith(base)||query!==''||typeof body!=='string'||Buffer.byteLength(body)>1024)return reply(400,'INVALID');
   const route=path.slice(base.length);
   if(![['POST','unlock'],['GET','session'],['POST','logout'],['POST','operation']].some(([m,r])=>method===m&&route===r))return reply(404,'NOT_FOUND');
   if(method==='POST'&&(requestOrigin!==origin||contentType!=='application/json'))return reply(403,'DENIED');
   if(method==='GET'&&body!=='')return reply(400,'INVALID');
   const raw=parseCookie(context.cookie??'');if(raw===null)return reply(400,'INVALID');
   if(route==='unlock'){
    let payload;try{payload=JSON.parse(body)}catch{return reply(400,'INVALID')}
    if(!exact(payload,['pin'])||typeof payload.pin!=='string'||!/^[0-9]{4}$/.test(payload.pin))return reply(400,'INVALID');
    const deviceKey=context.verifiedGateway.proof?.fingerprint??[context.verifiedGateway.device.site,context.verifiedGateway.device.device,context.verifiedGateway.device.generation].join(':');
    let check;
    if(typeof authenticatePin==='function'){
     const verified=await authenticatePin(payload.pin,context);
     if(verified?.status==='RATE_LIMITED')return reply(429,'RATE_LIMITED');
     if(verified?.status==='NOT_VERIFIED')return reply(401,'NOT_VERIFIED');
     if(verified?.status!=='VERIFIED')return reply(503,'UNAVAILABLE');
     check=verified.employee;
    }else{
     if(await attempts.reserve({pin:payload.pin,deviceKey})!==true)return reply(429,'RATE_LIMITED');
     check=await verifyPin(payload.pin);
    }
    if(!exact(check,['employeeId','name'])||!employeeId(check.employeeId)||check.employeeId!==bound.employeeId||!cleanName(check.name))return reply(401,'NOT_VERIFIED');
    const t=now(),token=randomToken();if(!Number.isSafeInteger(t)||t<0||!tokenOk(token))return reply(503,'UNAVAILABLE');
    const key=digest(token),record={key,employeeId:bound.employeeId,webSessionDigest:digest(bound.webSessionId),createdAt:t,expiresAt:t+lifetime,revoked:false};
    if(await store.insert(record)!==true)return reply(503,'UNAVAILABLE');
    if(!sameBinding(await verifyIngress(context),bound))return reply(503,'UNAVAILABLE');
    return reply(200,'UNLOCKED',{employee:{employeeId:bound.employeeId,name:cleanName(check.name)},expiresAt:record.expiresAt},cookie(token));
   }
   if(route==='logout'){
    if(body!=='{}')return reply(400,'INVALID');
    if(raw){const rec=await store.get(digest(raw));if(rec&&rec.employeeId===bound.employeeId&&rec.webSessionDigest===digest(bound.webSessionId))await store.revoke(rec.key)}
    return reply(200,'LOCKED',{},cookie(''));
   }
   if(!raw)return reply(401,'LOCKED');
   const rec=await store.get(digest(raw)),t=now();
   if(!rec||rec.revoked||rec.employeeId!==bound.employeeId||rec.webSessionDigest!==digest(bound.webSessionId)||!Number.isSafeInteger(t)||rec.expiresAt<=t){if(rec&&!rec.revoked)await store.revoke(rec.key);return reply(401,'LOCKED',{},cookie(''))}
   const active=await verifyActiveEmployee(rec.employeeId);
   if(!exact(active,['employeeId','name'])||active.employeeId!==rec.employeeId||!cleanName(active.name)){await store.revoke(rec.key);return reply(401,'LOCKED',{},cookie(''))}
   if(!sameBinding(await verifyIngress(context),bound))return reply(401,'LOCKED',{},cookie(''));
   if(route==='operation'){
    if(typeof runOperation!=='function')return reply(503,'UNAVAILABLE');
    let input;try{input=JSON.parse(body)}catch{return reply(400,'INVALID')}
    const fields={read:[],schedule:['from','to'],pto:['from','to'],'clock-in':['requestId','expectedRevision'],'clock-out':['requestId','expectedRevision','entryId','expectedUpdatedAt']};
    if(!exact(input,['operation','input'])||!Object.hasOwn(fields,input.operation)||!exact(input.input,fields[input.operation]))return reply(400,'INVALID');
    const deadline=Math.min(rec.expiresAt,context.verifiedGateway.deadline??now()+6500,now()+6500);
    if(deadline<=now())return reply(401,'LOCKED',{},cookie(''));
    const data=await runOperation({employeeId:rec.employeeId,operation:input.operation,input:input.input,deadline});
    const current=await store.get(rec.key);
    if(now()>=deadline||!current||current.revoked||current.expiresAt<=now()||current.employeeId!==rec.employeeId||current.webSessionDigest!==rec.webSessionDigest||!(await verifyActiveEmployee(rec.employeeId))||!sameBinding(await verifyIngress(context),bound))return reply(401,'LOCKED',{},cookie(''));
    return reply(200,'AUTHORIZED',{data});
   }
   return reply(200,'AUTHORIZED',{employee:{employeeId:rec.employeeId,name:cleanName(active.name)},expiresAt:rec.expiresAt});
  }catch{return reply(503,'UNAVAILABLE')}
 };
 return Object.freeze({handle:result,authorize:async context=>{const r=await result(context);if(r.status!==200)return null;let body;try{body=JSON.parse(r.body)}catch{return null}return body.status==='AUTHORIZED'?Object.freeze({...body.employee,expiresAt:body.expiresAt}):null;}});
}

// Durable Security-owned store. verifyConnection must attest the exact
// restricted database role/database/version on every checked connection.
export function createHcEmployeePersonalPinStore({pool,verifyConnection}={}){
 if(typeof pool?.connect!=='function'||typeof verifyConnection!=='function')throw Error('PERSONAL_PIN_STORE_REQUIRED');
 async function query(sql,args){let c;try{c=await pool.connect();if(await verifyConnection(c)!==true)throw Error('DB_DENIED');return await c.query(sql,args)}finally{c?.release()}}
 const valid=x=>x&&Object.getPrototypeOf(x)===Object.prototype;
 return Object.freeze({
  async insert(r){
   if(!valid(r)||Object.keys(r).length!==6||!['key','employeeId','webSessionDigest','createdAt','expiresAt','revoked'].every(k=>Object.hasOwn(r,k))||!/^([a-f0-9]{64})$/.test(r.key)||!employeeId(r.employeeId)||!/^([a-f0-9]{64})$/.test(r.webSessionDigest)||!Number.isSafeInteger(r.createdAt)||!Number.isSafeInteger(r.expiresAt)||r.expiresAt<=r.createdAt||r.revoked!==false)return false;
   const q=await query('INSERT INTO hc_pin_admin.employee_personal_sessions(tenant,token_digest,employee_id,web_session_digest,created_at,expires_at,revoked) VALUES($1,$2,$3,$4,$5,$6,false) ON CONFLICT DO NOTHING',['hobby-corner',r.key,r.employeeId,r.webSessionDigest,r.createdAt,r.expiresAt]);return q.rowCount===1;
  },
  async get(key){
   if(!/^([a-f0-9]{64})$/.test(key))return null;
   const q=await query('SELECT token_digest,employee_id,web_session_digest,created_at,expires_at,revoked FROM hc_pin_admin.employee_personal_sessions WHERE tenant=$1 AND token_digest=$2',['hobby-corner',key]);
   const r=q.rows?.[0];return r?{key:r.token_digest,employeeId:String(r.employee_id),webSessionDigest:r.web_session_digest,createdAt:Number(r.created_at),expiresAt:Number(r.expires_at),revoked:r.revoked}:null;
  },
  async revoke(key){if(!/^([a-f0-9]{64})$/.test(key))return false;return (await query('UPDATE hc_pin_admin.employee_personal_sessions SET revoked=true WHERE tenant=$1 AND token_digest=$2 AND revoked=false',['hobby-corner',key])).rowCount===1;}
 });
}


// Adapts the existing shared PostgreSQL scannerLoginLimiter. The PIN is
// HMACed before persistence there; deviceKey is already a signed admission value.
export function createHcEmployeePersonalPinAttempts({reserveLogin}={}){
 if(typeof reserveLogin!=='function')throw Error('PERSONAL_PIN_LIMITER_REQUIRED');
 return Object.freeze({async reserve({pin,deviceKey}={}){
  if(typeof pin!=='string'||!/^[0-9]{4}$/.test(pin)||typeof deviceKey!=='string'||deviceKey.length<1||deviceKey.length>256)return false;
  return await reserveLogin({pin,ip:'hc-device:'+deviceKey})===true;
 }});
}
