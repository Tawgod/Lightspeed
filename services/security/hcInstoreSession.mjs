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
const safeEmployee=employeeId=>({id:employeeId,active:true,employeeNumber:null});
// Store contract: insert(record)->true; get(key)->record|null;
// touch(key,revision,now,newIdle)->true iff current, unrevoked and unexpired;
// revoke(key)->true iff row exists and is now irreversibly revoked.
// Adapter methods must be atomic individually. No cross-system atomicity implied.
export function createHcInstoreSession({enabled=false,identity,store,verifyContext,admitLogin,now=Date.now,idleMs=900000,absoluteMs=28800000,readEligibility,eligibilityMaxAgeMs,requestMaxMs}={}){
 const ready=enabled===true&&typeof identity?.verifyPin==='function'&&typeof identity?.checkActive==='function'&&['insert','get','touch','revoke'].every(k=>typeof store?.[k]==='function')&&typeof verifyContext==='function'&&typeof admitLogin==='function'&&Number.isSafeInteger(idleMs)&&Number.isSafeInteger(absoluteMs)&&idleMs>=1000&&absoluteMs>=idleMs&&absoluteMs<=86400000;
 // The host may supply a synchronous, independently current local eligibility
 // view. It owns refresh/invalidation; no stale or remote fallback in that mode.
 const local=readEligibility!==undefined;
 const localReady=!local||typeof readEligibility==='function'&&Number.isSafeInteger(eligibilityMaxAgeMs)&&eligibilityMaxAgeMs>0&&eligibilityMaxAgeMs<=300000;
 const requestReady=Number.isSafeInteger(requestMaxMs)&&requestMaxMs>0&&requestMaxMs<=60000;
 const time=()=>{const n=now();if(!Number.isSafeInteger(n)||n<0||n>Number.MAX_SAFE_INTEGER-86400000)throw Error('CLOCK');return n;};
 const context=async request=>{const s=scope(await verifyContext(request));return s?.environment==='test'?s:null;};
 const current=(r,s,t)=>r&&id(r.employeeId)&&same(r.scope,s)&&r.revoked===false&&Number.isSafeInteger(r.revision)&&r.revision>=0&&Number.isSafeInteger(r.createdAt)&&Number.isSafeInteger(r.idleUntil)&&Number.isSafeInteger(r.expiresAt)&&t>=r.createdAt&&t<r.idleUntil&&t<r.expiresAt;
 function localStatus(employeeId,t){
  const e=readEligibility(employeeId);
  if(!e||e.employeeId!==employeeId||!Number.isSafeInteger(e.checkedAt)||e.checkedAt>t||t-e.checkedAt>=eligibilityMaxAgeMs||!['ACTIVE','INACTIVE'].includes(e.status))return 'UNAVAILABLE';
  return e.status;
 }
 const sameRecord=(a,b)=>a&&b&&a.employeeId===b.employeeId&&a.createdAt===b.createdAt&&a.expiresAt===b.expiresAt&&same(a.scope,b.scope);
 async function login(request,input){
  if(!ready||!localReady)return unavailable();
  const {employeeId,pin}=input??{};
  if(!id(employeeId)||typeof pin!=='string'||!/^\d{4}$/.test(pin))return denied();
  try{
   const s=await context(request);if(!s)return denied();
   if(await admitLogin({employeeId,scope:{...s}})!==true)return denied();
   const r=await identity.verifyPin(employeeId,pin);if(r?.status==='NOT_VERIFIED')return denied();if(!verified(r,employeeId))return unavailable();
   if(!same(s,await context(request)))return denied();
   const t=time(),token=randomBytes(32).toString('base64url');
   const record={key:tokenKey(token),employeeId,scope:s,createdAt:t,idleUntil:t+idleMs,expiresAt:t+absoluteMs,revision:0,revoked:false};
   if(await store.insert(record)!==true)return unavailable();
   return {status:'AUTHENTICATED',token,employee:safeEmployee(employeeId),expiresAt:record.expiresAt};
  }catch{return unavailable();}
 }
 async function inspect(request,token){
  if(!ready||!localReady)return unavailable();const key=tokenKey(token);if(!key)return denied();
  try{
   const s=await context(request);if(!s)return denied();
   let r=await store.get(key);if(!current(r,s,time()))return denied();
   const original=structuredClone(r);
   let state;
   if(local)state=localStatus(r.employeeId,time());
   else{const a=await identity.checkActive(r.employeeId);state=a?.status==='INACTIVE'?'INACTIVE':verified(a,r.employeeId)?'ACTIVE':'UNAVAILABLE';}
   if(state==='INACTIVE'){if(await store.revoke(key)!==true)return unavailable();return denied();}
   if(state!=='ACTIVE')return unavailable();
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
  return {status:r.status,employee:r.employee,scope:r.scope,expiresAt:r.expiresAt};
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
    const s=await context(request),row=await store.get(r.key),t=time();
    if(!sameRecord(row,r.record)||!current(row,s,t)||!same(s,r.scope))return 'NOT_VERIFIED';
    if(t>=deadline)return 'UNAVAILABLE';
    if(local){const x=localStatus(row.employeeId,t);if(x==='INACTIVE'){if(await store.revoke(r.key)!==true)return 'UNAVAILABLE';return 'NOT_VERIFIED';}if(x!=='ACTIVE')return 'UNAVAILABLE';}
    return 'CURRENT';
   }catch{return 'UNAVAILABLE';}
  }
  return {status:r.status,employee:r.employee,scope:r.scope,expiresAt:r.expiresAt,checkCurrent};
 }
 async function logout(request,token){
  if(!ready||!localReady)return unavailable();const key=tokenKey(token);if(!key)return denied();
  try{const s=await context(request);if(!s)return denied();const r=await store.get(key);if(!r||!same(r.scope,s))return denied();if(r.revoked===true)return {status:'LOGGED_OUT'};if(await store.revoke(key)!==true)return unavailable();return {status:'LOGGED_OUT'};}catch{return unavailable();}
 }
 return Object.freeze({login,verify,beginRequest,logout});
}
