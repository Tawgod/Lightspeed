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
export function createHcInstoreSession({enabled=false,identity,store,verifyContext,admitLogin,now=Date.now,idleMs=900000,absoluteMs=28800000}={}){
 const ready=enabled===true&&typeof identity?.verifyPin==='function'&&typeof identity?.checkActive==='function'&&['insert','get','touch','revoke'].every(k=>typeof store?.[k]==='function')&&typeof verifyContext==='function'&&typeof admitLogin==='function'&&Number.isSafeInteger(idleMs)&&Number.isSafeInteger(absoluteMs)&&idleMs>=1000&&absoluteMs>=idleMs&&absoluteMs<=86400000;
 const time=()=>{const n=now();if(!Number.isSafeInteger(n)||n<0||n>Number.MAX_SAFE_INTEGER-86400000)throw Error('CLOCK');return n;};
 const context=async request=>{const s=scope(await verifyContext(request));return s?.environment==='test'?s:null;};
 const current=(r,s,t)=>r&&id(r.employeeId)&&same(r.scope,s)&&r.revoked===false&&Number.isSafeInteger(r.revision)&&r.revision>=0&&Number.isSafeInteger(r.createdAt)&&Number.isSafeInteger(r.idleUntil)&&Number.isSafeInteger(r.expiresAt)&&t>=r.createdAt&&t<r.idleUntil&&t<r.expiresAt;
 async function login(request,input){
  if(!ready)return unavailable();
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
 async function verify(request,token){
  if(!ready)return unavailable();const key=tokenKey(token);if(!key)return denied();
  try{
   const s=await context(request);if(!s)return denied();
   const r=await store.get(key);if(!current(r,s,time()))return denied();
   const a=await identity.checkActive(r.employeeId);
   if(a?.status==='NOT_VERIFIED'){if(await store.revoke(key)!==true)return unavailable();return denied();}
   if(!verified(a,r.employeeId))return unavailable();
   if(!same(s,await context(request)))return denied();
   const t=time();if(!current(r,s,t))return denied();
   if(await store.touch(key,r.revision,t,Math.min(t+idleMs,r.expiresAt))!==true)return denied();
   return {status:'AUTHENTICATED',employee:safeEmployee(r.employeeId),scope:{...s},expiresAt:r.expiresAt};
  }catch{return unavailable();}
 }
 async function logout(request,token){
  if(!ready)return unavailable();const key=tokenKey(token);if(!key)return denied();
  try{const s=await context(request);if(!s)return denied();const r=await store.get(key);if(!r||!same(r.scope,s))return denied();if(r.revoked===true)return {status:'LOGGED_OUT'};if(await store.revoke(key)!==true)return unavailable();return {status:'LOGGED_OUT'};}catch{return unavailable();}
 }
 return Object.freeze({login,verify,logout});
}
