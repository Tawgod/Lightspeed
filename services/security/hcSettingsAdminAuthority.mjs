// Compose existing shared PIN identity, existing strong factor and exact
// admin grants. No credentials, role inference, new session, or signing key.
const allowed=new Set(['workstations.read','workstations.manage','permissions.read','permissions.manage']);
const strong=new Set(['passkey','security-key','oidc-mfa']);
const exact=(v,k)=>v&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const binding=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const id=x=>typeof x==='string'&&/^[1-9][0-9]{0,17}$/.test(x);
export function createHcSettingsAdminAuthority({verifyEmployeeSession,verifyBoundFactor,canAdmin,readFreshness,now=Date.now}={}){
 if(![verifyEmployeeSession,verifyBoundFactor,canAdmin,readFreshness,now].every(f=>typeof f==='function'))throw Error('ACTUAL_ADMIN_AUTHORITY_REQUIRED');
 return async function authorizeAdmin(context,{operation,target=null,requireStrong=false}={}){
  try{
   if(!allowed.has(operation))return null;
   const mustStrong=requireStrong===true||operation.endsWith('.manage');
   const session=await verifyEmployeeSession(context);
   const valid=s=>exact(s,['status','employeeId','active','binding','expiresAtMs','permissionRevision'])&&s.status==='AUTHENTICATED'&&id(s.employeeId)&&s.active===true&&binding(s.binding)&&typeof s.permissionRevision==='string'&&Number.isSafeInteger(s.expiresAtMs)&&s.expiresAtMs>now();
   if(!valid(session))return null;
   const proof=await verifyBoundFactor(context,{employeeId:session.employeeId,binding:session.binding,requireStrong:mustStrong});
   const freshness=await readFreshness(context);
   if(!Number.isSafeInteger(freshness)||freshness<1000||freshness>300000)return null;
   const t=now();
   if(!exact(proof,['verified','employeeId','binding','method','authenticatedAtMs','expiresAtMs'])||proof.verified!==true||proof.employeeId!==session.employeeId||proof.binding!==session.binding||!(strong.has(proof.method)||!mustStrong&&proof.method==='totp')||!Number.isSafeInteger(proof.authenticatedAtMs)||proof.authenticatedAtMs>t||proof.authenticatedAtMs+freshness<=t||!Number.isSafeInteger(proof.expiresAtMs)||proof.expiresAtMs<=t)return null;
   if(await canAdmin(context,{employeeId:session.employeeId,permissionRevision:session.permissionRevision,operation,target,method:proof.method})!==true)return null;
   const final=await verifyEmployeeSession(context),expiry=Math.min(session.expiresAtMs,final?.expiresAtMs??0,proof.expiresAtMs,proof.authenticatedAtMs+freshness);
   if(!valid(final)||final.employeeId!==session.employeeId||final.binding!==session.binding||final.permissionRevision!==session.permissionRevision||expiry<=now())return null;
   return {employeeId:session.employeeId,binding:session.binding,method:proof.method,expiresAt:expiry}
  }catch{return null}
 }
}
