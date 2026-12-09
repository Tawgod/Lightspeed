// Launch-only Owner login, independent of employee identity and PIN roles.
// Password is supplied only by the existing Secure Railway service environment.
// Storage and throttling are supplied by the existing Security control plane.
// Never return the token from a public JSON handler; issue a separate HttpOnly cookie.
import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const tokenOk=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x)&&Buffer.from(x,'base64url').toString('base64url')===x;
const hash=x=>createHash('sha256').update(x,'utf8').digest('hex');
const equal=(a,b)=>hex(a)&&hex(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
const validPassword=x=>typeof x==='string'&&Buffer.byteLength(x,'utf8')>=16&&Buffer.byteLength(x,'utf8')<=256&&!/^[\s]*$/.test(x);
const binding=(token,pw)=>createHmac('sha256',Buffer.from(token,'base64url')).update('hc-launch-owner-password/1\0').update(pw,'utf8').digest('hex');
const denied=()=>({status:'NOT_VERIFIED'});
const unavailable=()=>({status:'UNAVAILABLE'});
export const hcLaunchOwnerCookie='__Secure-hc-owner';
export function createHcLaunchOwnerPassword({password,store,reserveAttempt,now=Date.now,lifetimeMs=3600000}={}){
 if(!['insert','get','revoke'].every(k=>typeof store?.[k]==='function')||typeof reserveAttempt!=='function'||typeof now!=='function'||!Number.isSafeInteger(lifetimeMs)||lifetimeMs<60000||lifetimeMs>28800000)throw Error('OWNER_CONTROL_REQUIRED');
 const configured=validPassword(password);
 const expected=configured?hash(password):null;
 const read=async token=>{
  if(!configured||!tokenOk(token))return null;
  const key=hash(token),r=await store.get(key),t=now();
  if(!r||r.key!==key||r.revoked!==false||!Number.isSafeInteger(r.createdAt)||!Number.isSafeInteger(r.expiresAt)||t<r.createdAt||t>=r.expiresAt||r.expiresAt-r.createdAt!==lifetimeMs||!equal(r.credentialBinding,binding(token,password)))return null;
  return {employeeId:'Owner',binding:key,method:'owner-password',expiresAt:r.expiresAt};
 };
 return Object.freeze({
  configured,
  async login(input){
   if(!configured)return unavailable();
   try{
    const reserved=await reserveAttempt();
    if(reserved===false)return {status:'RATE_LIMITED'};
    if(reserved!==true)return unavailable();
    if(!validPassword(input)||!equal(hash(input),expected))return denied();
    const token=randomBytes(32).toString('base64url'),createdAt=now(),key=hash(token),expiresAt=createdAt+lifetimeMs;
    const record={key,credentialBinding:binding(token,password),createdAt,expiresAt,revoked:false};
    if(await store.insert(record)!==true)return unavailable();
    const checked=await read(token);
    if(!checked){await store.revoke(key);return unavailable()}
    return {status:'AUTHENTICATED',token,expiresAt};
   }catch{return unavailable()}
  },
  async authorize(token){try{return await read(token)}catch{return null}},
  async logout(token){if(!tokenOk(token))return denied();try{return await store.revoke(hash(token))===true?{status:'LOGGED_OUT'}:denied()}catch{return unavailable()}}
 });
}
