// Isolated Owner reauthentication proof; not an elevation or grant issuer.
import {createHash,timingSafeEqual} from 'node:crypto';
import {isDeepStrictEqual as equal} from 'node:util';
const digest=value=>createHash('sha256').update(value,'utf8').digest();
const id=value=>typeof value==='string'&&/^[1-9][0-9]{0,18}$/.test(value)&&BigInt(value)<=9223372036854775807n;
const label=value=>typeof value==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(value);
const validSecret=value=>typeof value==='string'&&value.length>=9&&value.length<=256&&/[0-9]/.test(value)&&/[^A-Za-z0-9\s]/.test(value)&&!/[\u0000-\u001f\u007f]/u.test(value);
const status=value=>({status:value});
// Read trusted server configuration only. Never return the plaintext secret.
function config(env){
 if(env?.HC_SECURE_TEMP_OWNER_ENABLED!=='true')return null;
 const ownerId=env.HC_SECURE_TEMP_OWNER_ID,generation=env.HC_SECURE_TEMP_OWNER_GENERATION,secret=env.HC_SECURE_TEMP_OWNER_SECRET;
 if(!id(ownerId)||!label(generation)||!validSecret(secret))return null;
 return {ownerId,generation,secretDigest:digest(secret)};
}
const sameConfig=(a,b)=>b!==null&&a.ownerId===b.ownerId&&a.generation===b.generation&&timingSafeEqual(a.secretDigest,b.secretDigest);
const scopeKeys=['tenant','environment','site','device','audience','generation'];
const trusted=s=>s?.status==='AUTHENTICATED'&&s.employee?.active===true&&id(s.employee.id)&&s.scope?.environment==='test'&&scopeKeys.every(k=>label(s.scope[k]));
// Call only from the existing trusted session host. operation is server-derived.
// admitAttempt must durably throttle all attempts; authorizeOwner must check the
// current exact sensitive operation; auditProof records a proof event, not a grant.
export function createHcTemporaryOwnerProof({enabled=false,session,identity,readEnvironment,admitAttempt,authorizeOwner,auditProof}={}){
 const ready=enabled===true&&[session?.verify,identity?.verifyPin,readEnvironment,admitAttempt,authorizeOwner,auditProof].every(f=>typeof f==='function');
 return async function verifyProof(request,token,{pin,password,operation}={}){
  if(!ready)return status('UNAVAILABLE');
  try{
   const initial=config(await readEnvironment());if(!initial)return status('UNAVAILABLE');
   const s=await session.verify(request,token);if(s?.status==='UNAVAILABLE')return status('UNAVAILABLE');
   if(!trusted(s)||s.employee.id!==initial.ownerId||!label(operation)||typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))return status('NOT_VERIFIED');
   const q={employeeId:initial.ownerId,scope:structuredClone(s.scope),sessionDigest:digest(token).toString('hex'),operation,generation:initial.generation};
   if(await admitAttempt(structuredClone(q))!==true)return status('NOT_VERIFIED');
   if(await authorizeOwner(structuredClone(q))!==true)return status('NOT_VERIFIED');
   if(typeof pin!=='string'||!/^\d{4}$/.test(pin)||typeof password!=='string'||password.length>256||!timingSafeEqual(digest(password),initial.secretDigest))return status('NOT_VERIFIED');
   const result=await identity.verifyPin(initial.ownerId,pin);
   if(result?.status==='NOT_VERIFIED')return status('NOT_VERIFIED');
   if(result?.status!=='VERIFIED'||result.employee?.id!==initial.ownerId||result.employee.active!==true||result.employee.employeeNumber!==null)return status('UNAVAILABLE');
   const current=async()=>{const a=await session.verify(request,token);return trusted(a)&&a.employee.id===q.employeeId&&equal(a.scope,q.scope)&&sameConfig(initial,config(await readEnvironment()))&&await authorizeOwner(structuredClone(q))===true;};
   if(!await current())return status('NOT_VERIFIED');
   if(await auditProof({...structuredClone(q),event:'OWNER_PROOF_OBSERVED'})!==true)return status('UNAVAILABLE');
   if(!await current())return status('NOT_VERIFIED');
   // No privilege, credential, session, or elevation is issued here.
   return status('PROOF_VERIFIED');
  }catch{return status('UNAVAILABLE');}
 };
}
