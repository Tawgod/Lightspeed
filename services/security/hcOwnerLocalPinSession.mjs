// Owner-local candidate for the existing PIN session engine. No new credential,
// policy, limiter or storage authority. Only invoked by the authenticated Web
// authority dispatcher; the Web receiver must already have verified the signed
// gateway proof, reserved its durable nonce and admitted the exact device.
// Scope/deadline are trusted Web assertions, not browser input. Recheck device,
// link and deadline independently on each engine context check.
import {createHcInstoreSession} from './hcInstoreSession.mjs';
import {createHcExistingPinIdentity} from './hcExistingPinIdentity.mjs';
const atom=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const denied=()=>({status:'NOT_VERIFIED'}),unavailable=()=>({status:'UNAVAILABLE'});
export function createHcOwnerLocalPinSession({tenant,audience,authority,resolveLoginBucket,authenticatePin,now=Date.now}={}){
 if(!atom(tenant)||!atom(audience)||![resolveLoginBucket,authenticatePin,now,authority?.isCurrent,authority?.verifyCaller,authority?.legacyIdentity?.authorize,authority?.admitLogin].every(f=>typeof f==='function'))throw Error('PIN_OWNER_UNAVAILABLE');
 const requests=new WeakMap();
 const context=async req=>{
  const x=requests.get(req);if(!x||now()>=x.deadline||await authority.isCurrent()!==true||!await resolveLoginBucket(x.scope)||now()>=x.deadline)return null;
  return structuredClone(x.scope);
 };
 const identity=createHcExistingPinIdentity({enabled:true,requireGeneration:true,verifyCaller:authority.verifyCaller,legacyIdentity:{reserveAndVerifyPin:authenticatePin,authorize:authority.legacyIdentity.authorize}});
 const session=createHcInstoreSession({enabled:true,pinOnly:true,identity,store:authority.store,continuousSession:authority.continuousSession,verifyContext:context,admitLogin:authority.admitLogin,now,requestMaxMs:5000});
 async function invoke(operation,scope,deadline,input){
  const t=now();
  if(!exact(scope,['tenant','environment','audience','site','device','generation'])||scope.tenant!==tenant||scope.environment!=='test'||scope.audience!==audience||![scope.site,scope.device,scope.generation].every(atom)||!Number.isSafeInteger(deadline)||deadline<=t||deadline>t+10000)return unavailable();
  if(operation==='login'?!exact(input,['pin'])||typeof input.pin!=='string'||!/^\d{4}$/.test(input.pin):!['verify','logout'].includes(operation)||!exact(input,['token'])||typeof input.token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(input.token))return denied();
  const req=Object.freeze({});requests.set(req,{scope:structuredClone(scope),deadline});
  try{
   if(!await context(req))return denied();
   const result=await session[operation](req,operation==='login'?input:input.token);
   if(now()>=deadline||!await context(req)){
    // If a new session was created but cannot be delivered within the original
    // authorization deadline, revoke it via the same owner store before denial.
    if(operation==='login'&&result?.status==='AUTHENTICATED'){
     const {createHash}=await import('node:crypto');
     const k=createHash('sha256').update(result.token).digest('hex');
     if(await authority.store.revoke(k)!==true)return unavailable();
    }
    return unavailable();
   }
   return result;
  }catch{return unavailable()}finally{requests.delete(req)}
 }
 return Object.freeze({invoke});
}
