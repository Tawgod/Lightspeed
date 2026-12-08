// Unmounted, isolated session candidate. Identity remains owned by Timeclock.
import {randomBytes,createHash} from 'node:crypto';
const denied=()=>({status:'NOT_VERIFIED'});
const unavailable=()=>({status:'UNAVAILABLE'});
const id=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const tokenKey=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x)?createHash('sha256').update(x).digest('hex'):null;
const scopeKeys=['tenant','environment','site','device','audience','generation'];
const scope=x=>x&&scopeKeys.every(k=>typeof x[k]==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(x[k]))?Object.fromEntries(scopeKeys.map(k=>[k,x[k]])):null;
const same=(a,b)=>a&&b&&scopeKeys.every(k=>a[k]===b[k]);
const verified=(r,employeeId)=>r?.status==='VERIFIED'&&r.employee?.id===employeeId&&r.employee.active===true&&r.employee.employeeNumber===null;
const label=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(x);
const exact=(x,keys)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const names=x=>Array.isArray(x)&&x.length<=500&&x.every(label)&&new Set(x).size===x.length;
const snapshot=x=>exact(x,['revision','tools','operations','policy'])&&label(x.revision)&&names(x.tools)&&names(x.operations)&&x.policy&&Object.getPrototypeOf(x.policy)===Object.prototype&&Buffer.byteLength(JSON.stringify(x))<=262144;
const safeEmployee=employeeId=>({id:employeeId,active:true,employeeNumber:null});
// Store contract: insert(record)->true; get(key)->record|null;
// touch(key,revision,now,newIdle,lastActivityAt?)->true iff current, unrevoked and unexpired;
// Continuous mode must atomically persist lastActivityAt with idleUntil and revision.
// revoke(key)->true iff row exists and is now irreversibly revoked.
// Optional expireIfDue(key,revision,now) atomically expires an unchanged due row.
// Optional continuous readCurrent(key,scope) returns one coherent {record,state,idleMs} view.
// Read callbacks may be asynchronous; no stale-cache fallback is used.
// Adapter methods must be atomic individually. No cross-system atomicity implied.
export function createHcInstoreSession({enabled=false,identity,store,verifyContext,admitLogin,now=Date.now,idleMs=900000,absoluteMs=28800000,readEligibility,eligibilityMaxAgeMs,requestMaxMs,continuousSession,pinOnly=false}={}){
 const ready=enabled===true&&typeof pinOnly==='boolean'&&(pinOnly?typeof identity?.verifyPinOnly==='function'&&continuousSession!==undefined:typeof identity?.verifyPin==='function')&&typeof identity?.checkActive==='function'&&['insert','get','touch','revoke'].every(k=>typeof store?.[k]==='function')&&typeof verifyContext==='function'&&typeof admitLogin==='function'&&Number.isSafeInteger(idleMs)&&Number.isSafeInteger(absoluteMs)&&idleMs>=1000&&absoluteMs>=idleMs&&absoluteMs<=86400000;
 // The host may supply a synchronous, independently current local eligibility
 // view. It owns refresh/invalidation; no stale or remote fallback in that mode.
 const continuous=continuousSession!==undefined;
 const continuousReady=!continuous||(!readEligibility&&typeof continuousSession?.loadPermissions==='function'&&typeof continuousSession?.readState==='function'&&(continuousSession.readIdleMs===undefined||typeof continuousSession.readIdleMs==='function'));
 const local=readEligibility!==undefined;
 const localReady=!local||typeof readEligibility==='function'&&Number.isSafeInteger(eligibilityMaxAgeMs)&&eligibilityMaxAgeMs>0&&eligibilityMaxAgeMs<=300000;
 const requestReady=Number.isSafeInteger(requestMaxMs)&&requestMaxMs>0&&requestMaxMs<=60000;
 const time=()=>{const n=now();if(!Number.isSafeInteger(n)||n<0||n>Number.MAX_SAFE_INTEGER-86400000)throw Error('CLOCK');return n;};
 const context=async request=>{const s=scope(await verifyContext(request));return s?.environment==='test'?s:null;};
 const checkedIdle=n=>{if(!Number.isSafeInteger(n)||n<1000||n>absoluteMs)throw Error('SETTINGS');return n;};
 const idleSetting=async s=>checkedIdle(continuousSession.readIdleMs?await continuousSession.readIdleMs(structuredClone(s)):idleMs);
 const current=(r,s,t,idle=idleMs)=>r&&id(r.employeeId)&&same(r.scope,s)&&r.revoked===false&&Number.isSafeInteger(r.revision)&&r.revision>=0&&Number.isSafeInteger(r.createdAt)&&Number.isSafeInteger(r.idleUntil)&&Number.isSafeInteger(r.expiresAt)&&t>=r.createdAt&&t<r.idleUntil&&t<r.expiresAt&&(!continuous||Number.isSafeInteger(r.lastActivityAt)&&t>=r.lastActivityAt&&t<r.lastActivityAt+idle);
 async function currentOrExpire(r,s,t,key,idle=idleMs){
  if(current(r,s,t,idle))return true;
  // If a reduced inactivity setting expires a matched session, do not let a
  // later settings increase revive that already observed logout.
  if(continuous&&r?.revoked===false&&same(r.scope,s)&&Number.isSafeInteger(r.lastActivityAt)&&t>=r.lastActivityAt+idle){
   if(typeof store.expireIfDue==='function'){
    if(await store.expireIfDue(key,r.revision,t)!==true)throw Error('STORE_CHANGED');
   }else if(await store.revoke(key)!==true)throw Error('STORE');
  }
  return false;
 }
 function localStatus(employeeId,t){
  const e=readEligibility(employeeId);
  if(!e||e.employeeId!==employeeId||!Number.isSafeInteger(e.checkedAt)||e.checkedAt>t||t-e.checkedAt>=eligibilityMaxAgeMs||!['ACTIVE','INACTIVE'].includes(e.status))return 'UNAVAILABLE';
  return e.status;
 }
 const checkedState=(e,employeeId)=>exact(e,['employeeId','status','employmentGeneration','permissionRevision'])&&e.employeeId===employeeId&&['ACTIVE','INACTIVE'].includes(e.status)&&label(e.employmentGeneration)&&label(e.permissionRevision)?structuredClone(e):null;
 async function centralState(employeeId,s){return checkedState(await continuousSession.readState({employeeId,scope:structuredClone(s)}),employeeId);}
 async function readView(key,s){
  if(continuous&&typeof store.readCurrent==='function'){
   const view=await store.readCurrent(key,structuredClone(s));
   if(!exact(view,['record','state','idleMs']))throw Error('STORE_VIEW');
   if(!view.record||!same(view.record.scope,s))return {record:null,state:null,idle:idleMs};
   return {record:view.record,state:checkedState(view.state,view.record.employeeId),idle:checkedIdle(view.idleMs)};
  }
  const record=await store.get(key);
  if(!record||!same(record.scope,s))return {record:null,state:null,idle:idleMs};
  return {record,state:continuous?await centralState(record.employeeId,s):null,idle:continuous?await idleSetting(s):idleMs};
 }
 function centralStatus(r,e){
  if(!label(r.permissionSnapshot?.revision)||!label(r.employmentGeneration)||!e)return 'UNAVAILABLE';
  return e.status!=='ACTIVE'||e.employmentGeneration!==r.employmentGeneration||e.permissionRevision!==r.permissionSnapshot.revision?'INACTIVE':'ACTIVE';
 }
 const sameRecord=(a,b)=>a&&b&&a.employeeId===b.employeeId&&a.createdAt===b.createdAt&&a.expiresAt===b.expiresAt&&same(a.scope,b.scope)&&(!continuous||a.employmentGeneration===b.employmentGeneration&&a.permissionSnapshot?.revision===b.permissionSnapshot?.revision);
 async function login(request,input){
  if(!ready||!localReady||!continuousReady)return unavailable();
  let {employeeId,pin}=input??{};
  if((pinOnly?!exact(input,['pin']):!id(employeeId))||typeof pin!=='string'||!/^\d{4}$/.test(pin))return denied();
  try{
   const s=await context(request);if(!s)return denied();
   let before;
   if(pinOnly){
    // Existing PIN-only verifier reserves the shared durable login limit before
    // querying Timeclock. The canonical ID is returned by Timeclock, never the browser.
    const r=await identity.verifyPinOnly(pin,{...s});
    if(r?.status==='RATE_LIMITED')return {status:'RATE_LIMITED'};
    if(r?.status==='NOT_VERIFIED')return denied();
    employeeId=r?.employee?.id;if(!id(employeeId)||!verified(r,employeeId))return unavailable();
    if(!same(s,await context(request))||await admitLogin({employeeId,scope:{...s}})!==true)return denied();
    before=await centralState(employeeId,s);if(!before||before.status!=='ACTIVE')return before?denied():unavailable();
    const active=await identity.checkActive(employeeId);if(active?.status==='INACTIVE')return denied();if(!verified(active,employeeId))return unavailable();
    // Operational identity includes a committed Timeclock generation. The PIN
    // match, canonical active check and central state must describe the same row.
    if(r.employee.employmentGeneration!==undefined&&(active.employee.employmentGeneration!==r.employee.employmentGeneration||before.employmentGeneration!==r.employee.employmentGeneration))return denied();
   }else{
    if(await admitLogin({employeeId,scope:{...s}})!==true)return denied();
    before=continuous?await centralState(employeeId,s):null;
    if(continuous&&(!before||before.status!=='ACTIVE'))return before?denied():unavailable();
    const r=await identity.verifyPin(employeeId,pin);if(r?.status==='NOT_VERIFIED')return denied();if(!verified(r,employeeId))return unavailable();
   }
   if(!same(s,await context(request)))return denied();
   let assigned;
   if(continuous){
    const e=await centralState(employeeId,s);if(!e)return unavailable();if(e.status!=='ACTIVE')return denied();
    if(e.employmentGeneration!==before.employmentGeneration)return unavailable();
    const p=structuredClone(await continuousSession.loadPermissions({employeeId,scope:structuredClone(s)}));
    const next=await centralState(employeeId,s);
    if(!snapshot(p)||!next||next.status!=='ACTIVE'||next.employmentGeneration!==e.employmentGeneration||next.permissionRevision!==e.permissionRevision||p.revision!==e.permissionRevision)return unavailable();
    if(!same(s,await context(request)))return denied();
    assigned={employmentGeneration:e.employmentGeneration,permissionSnapshot:p};
   }
   const idle=continuous?await idleSetting(s):idleMs;
   const t=time(),token=randomBytes(32).toString('base64url');
   const record={key:tokenKey(token),employeeId,scope:s,createdAt:t,idleUntil:t+idle,expiresAt:t+absoluteMs,revision:0,revoked:false,...(continuous?{...assigned,lastActivityAt:t}:{})};
   if(await store.insert(record)!==true)return unavailable();
   let view;
   if(continuous){view=await readView(record.key,s);if(!sameRecord(view.record,record)||!await currentOrExpire(view.record,s,time(),record.key,view.idle))return denied();const state=centralStatus(view.record,view.state);if(state==='INACTIVE'){if(await store.revoke(record.key)!==true)return unavailable();return denied();}if(state!=='ACTIVE')return unavailable();
    // A device can be withdrawn while the durable insertion/readback awaits.
    if(!same(s,await context(request))||!current(view.record,s,time(),view.idle)){if(await store.revoke(record.key)!==true)return unavailable();return denied();}}
   return {status:'AUTHENTICATED',token,employee:safeEmployee(employeeId),expiresAt:record.expiresAt,...(continuous?summary(view.record,view.idle):{})};
  }catch{return unavailable();}
 }
 function summary(r,idle){return {idleUntil:Math.min(r.idleUntil,r.lastActivityAt+idle,r.expiresAt),permissions:{revision:r.permissionSnapshot.revision,tools:[...r.permissionSnapshot.tools],operations:[...r.permissionSnapshot.operations]}};}
 async function inspect(request,token){
  if(!ready||!localReady||!continuousReady)return unavailable();const key=tokenKey(token);if(!key)return denied();
  try{
   const s=await context(request);if(!s)return denied();
   const view=await readView(key,s);let r=view.record;if(!await currentOrExpire(r,s,time(),key,view.idle))return denied();
   const original=structuredClone(r);
   let state;
   if(continuous){if(!snapshot(r.permissionSnapshot))return unavailable();state=centralStatus(r,view.state);}
   else if(local)state=localStatus(r.employeeId,time());
   else{const a=await identity.checkActive(r.employeeId);state=a?.status==='INACTIVE'?'INACTIVE':verified(a,r.employeeId)?'ACTIVE':'UNAVAILABLE';}
   if(state==='INACTIVE'){if(await store.revoke(key)!==true)return unavailable();return denied();}
   if(state!=='ACTIVE')return unavailable();
   if(continuous){if(!same(s,await context(request))||!current(r,s,time(),view.idle))return denied();return {status:'AUTHENTICATED',employee:safeEmployee(r.employeeId),scope:{...s},expiresAt:r.expiresAt,record:original,key,idle:view.idle};}
   // Concurrent legitimate requests may touch the same record. Re-read and
   // retry the local CAS only; never re-run the remote identity check.
   for(let tries=0;tries<3;tries++){
    if(!same(s,await context(request)))return denied();
    r=await store.get(key);const t=time();if(!sameRecord(r,original)||!current(r,s,t))return denied();
    if(local){const x=localStatus(r.employeeId,t);if(x==='INACTIVE'){if(await store.revoke(key)!==true)return unavailable();return denied();}if(x!=='ACTIVE')return unavailable();}
    if(await store.touch(key,r.revision,t,Math.min(t+idleMs,r.expiresAt))===true){
     return {status:'AUTHENTICATED',employee:safeEmployee(r.employeeId),scope:{...s},expiresAt:r.expiresAt,record:original,key};
    }
   }
   return unavailable();
  }catch{return unavailable();}
 }
 async function verify(request,token){
  const r=await inspect(request,token);if(r.status!=='AUTHENTICATED')return r;
  try{return {status:r.status,employee:r.employee,scope:r.scope,expiresAt:r.expiresAt,...(continuous?summary(r.record,r.idle):{})};}catch{return unavailable();}
 }
 // Owner-local passive admin verification. No touch, expireIfDue or revoke
 // while the caller holds the cooperative control-plane tenant lock.
 async function verifyPassiveAdmin(request,token){
  if(!ready||!continuousReady||!continuous||typeof store.readCurrent!=='function')return unavailable();
  const key=tokenKey(token);if(!key)return denied();
  try{
   const s=await context(request);if(!s)return denied();
   const v=await readView(key,s),r=v.record,t=time();
   if(r?.key!==key||!current(r,s,t,v.idle)||!snapshot(r.permissionSnapshot)||centralStatus(r,v.state)!=='ACTIVE')return denied();
   if(!same(s,await context(request))||!current(r,s,time(),v.idle))return denied();
   // Binding is server-only and tied to the exact existing session, not a
   // new token. No API or browser receives this value.
   return {status:'AUTHENTICATED',employeeId:r.employeeId,active:true,binding:createHash('sha256').update('hc:admin:session:v1:'+key).digest('hex'),expiresAtMs:Math.min(r.expiresAt,r.idleUntil,r.lastActivityAt+v.idle),permissionRevision:r.permissionSnapshot.revision};
  }catch{return unavailable()}
 }
 // Request lease is never a bearer credential. One identity verification, then
 // only local session/context/eligibility currentness until bounded expiry.
 async function beginRequest(request,token){
  if(!requestReady)return unavailable();
  let started;try{started=time();}catch{return unavailable();}
  const r=await inspect(request,token);if(r.status!=='AUTHENTICATED')return r;
  const deadline=Math.min(started+requestMaxMs,r.expiresAt);
  async function checkCurrent(){
   try{
    const s=await context(request);if(!same(s,r.scope))return 'NOT_VERIFIED';
    const view=await readView(r.key,s),row=view.record,t=time();
    if(!sameRecord(row,r.record)||!await currentOrExpire(row,s,t,r.key,view.idle))return 'NOT_VERIFIED';
    if(t>=deadline)return 'UNAVAILABLE';
    if(continuous){const x=centralStatus(row,view.state);if(x==='INACTIVE'){if(await store.revoke(r.key)!==true)return 'UNAVAILABLE';return 'NOT_VERIFIED';}if(x!=='ACTIVE')return 'UNAVAILABLE';}
    if(local){const x=localStatus(row.employeeId,t);if(x==='INACTIVE'){if(await store.revoke(r.key)!==true)return 'UNAVAILABLE';return 'NOT_VERIFIED';}if(x!=='ACTIVE')return 'UNAVAILABLE';}
    if(continuous){if(!same(s,await context(request)))return 'NOT_VERIFIED';const finalTime=time();if(finalTime>=deadline)return 'UNAVAILABLE';if(!current(row,s,finalTime,view.idle))return 'NOT_VERIFIED';}
    return 'CURRENT';
   }catch{return 'UNAVAILABLE';}
  }
  let activityUsed=false;
  // Only the trusted host calls this after a legitimate, authorized employee action.
  // Passive verification, UI polling and failed operations never extend idle time.
  async function completeActivity(){
   if(!continuous||activityUsed)return false;activityUsed=true;
   try{for(let tries=0;tries<3;tries++){
    const s=await context(request);if(!same(s,r.scope))return false;
    const view=await readView(r.key,s),row=view.record,t=time();
    if(!sameRecord(row,r.record)||!await currentOrExpire(row,s,t,r.key,view.idle)||t>=deadline||centralStatus(row,view.state)!=='ACTIVE')return false;
    if(!same(s,await context(request)))return false;const beforeTouch=time();if(beforeTouch>=deadline||!current(row,s,beforeTouch,view.idle))return false;
    if(await store.touch(r.key,row.revision,t,Math.min(t+view.idle,row.expiresAt),t)===true){
     const after=await readView(r.key,s);return !!(same(s,await context(request))&&time()<deadline&&sameRecord(after.record,r.record)&&current(after.record,s,time(),after.idle)&&after.record.lastActivityAt>=t&&centralStatus(after.record,after.state)==='ACTIVE');
    }
   }return false;}catch{return false;}
  }
  return {status:r.status,employee:r.employee,scope:r.scope,expiresAt:r.expiresAt,checkCurrent,...(continuous?{permissionSnapshot:structuredClone(r.record.permissionSnapshot),completeActivity}: {})};
 }
 async function logout(request,token){
  if(!ready||!localReady||!continuousReady)return unavailable();const key=tokenKey(token);if(!key)return denied();
  try{const s=await context(request);if(!s)return denied();const r=await store.get(key);if(!r||!same(r.scope,s))return denied();if(r.revoked===true)return {status:'LOGGED_OUT'};if(await store.revoke(key)!==true)return unavailable();return {status:'LOGGED_OUT'};}catch{return unavailable();}
 }
 return Object.freeze({login,verify,beginRequest,logout,verifyPassiveAdmin});
}
