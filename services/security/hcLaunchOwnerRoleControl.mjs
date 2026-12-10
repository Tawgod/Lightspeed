// Launch Owner password control plane. Reuses the existing password primitive,
// role metadata/publisher, exact live-domain registry and existing Security DB.
// No employee PIN, browser actor, device enrollment or fabricated permissions.
import {createHcLaunchOwnerPassword} from './hcLaunchOwnerPassword.mjs';
import {createHcRoleMetadata} from './hcRoleMetadata.mjs';
import {createHcRolePolicyPublisher} from './hcRolePolicyPublisher.mjs';
import {createHcLaunchRoleDomains} from './hcLaunchRolePolicy.mjs';
import {createHcOperationalRolePolicy} from './hcOperationalRolePolicy.mjs';
const tenant='hobby-corner';
const keyOk=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
export const hcLiveRoleScopeLabel='Live Alpha 2'; // presentation only; scope.environment remains test
export function createHcLaunchOwnerStorage({pool,verifyConnection,now=Date.now}={}){
 if(typeof pool?.connect!=='function'||typeof verifyConnection!=='function'||typeof now!=='function')throw Error('OWNER_CONTROL_REQUIRED');
 async function query(sql,args){
  let c;
  try{
   c=await pool.connect();
   if(await verifyConnection(c)!==true)throw Error();
   const who=(await c.query("SELECT current_user AS role,current_database() AS db,current_setting('server_version_num')::int AS version")).rows[0];
   if(who?.role!=='hc_pin_control'||who.db!=='hc_owner_stage_test'||who.version<180000||who.version>=190000)throw Error();
   return await c.query(sql,args);
  }finally{c?.release()}
 }
 return Object.freeze({
  store:Object.freeze({
   async insert(r){
    if(!exact(r,['key','credentialBinding','createdAt','expiresAt','revoked'])||!keyOk(r.key)||!keyOk(r.credentialBinding)||!Number.isSafeInteger(r.createdAt)||!Number.isSafeInteger(r.expiresAt)||r.expiresAt<=r.createdAt||r.revoked!==false)return false;
    const q=await query('INSERT INTO hc_pin_admin.owner_sessions(tenant,token_digest,credential_binding,created_at,expires_at,revoked) VALUES($1,$2,$3,$4,$5,false) ON CONFLICT DO NOTHING',[tenant,r.key,r.credentialBinding,r.createdAt,r.expiresAt]);
    return q.rowCount===1;
   },
   async get(key){
    if(!keyOk(key))return null;
    const q=await query('SELECT token_digest,credential_binding,created_at,expires_at,revoked FROM hc_pin_admin.owner_sessions WHERE tenant=$1 AND token_digest=$2',[tenant,key]);
    const r=q.rows[0];return r?{key:r.token_digest,credentialBinding:r.credential_binding,createdAt:Number(r.created_at),expiresAt:Number(r.expires_at),revoked:r.revoked}:null;
   },
   async revoke(key){
    if(!keyOk(key))return false;
    return (await query('UPDATE hc_pin_admin.owner_sessions SET revoked=true WHERE tenant=$1 AND token_digest=$2',[tenant,key])).rowCount===1;
   }
  }),
  async reserveAttempt(){
   const t=now();if(!Number.isSafeInteger(t)||t<0)return false;
   const bucket='launch-owner-password-v1',windowStart=Math.floor(t/900000)*900000;
   // Global, durable, atomic, independent of caller-provided identity.
   const q=await query('INSERT INTO hc_pin_admin.enrollment_rate(tenant,bucket,window_start,attempts) VALUES($1,$2,$3,1) ON CONFLICT (tenant,bucket,window_start) DO UPDATE SET attempts=hc_pin_admin.enrollment_rate.attempts+1 WHERE hc_pin_admin.enrollment_rate.attempts<5 RETURNING attempts',[tenant,bucket,windowStart]);
   return q.rowCount===1;
  }
 });
}
export function createHcLaunchOwnerRoleControl({deployment,pool,verifyConnection,password,employeeIds,expiresAt,readCurrentRelease,readEmployees,verifyEmployment,now=Date.now}={}){
 const {registryRevision,domains,resolvers}=createHcLaunchRoleDomains();
 const release={registryRevision,employeeIds:structuredClone(employeeIds),expiresAt,domains};
 // This is the exact currently released policy; the caller supplies the actual
 // reviewed roster and current release attestation, never browser claims.
 const policy=createHcOperationalRolePolicy({release,readCurrentRelease,readEmployees,domains:resolvers,now});
 const storage=createHcLaunchOwnerStorage({pool,verifyConnection,now});
 const owner=createHcLaunchOwnerPassword({password,...storage,now});
 const authorizeAdmin=async ctx=>exact(ctx,['ownerToken'])?owner.authorize(ctx.ownerToken):null;
 const metadata=createHcRoleMetadata({pool,verifyConnection,authorizeAdmin,resolvePlan:policy.resolvePlan,loadOptions:policy.loadOptions,launchOwner:true,now});
 const publisher=createHcRolePolicyPublisher({enabled:true,deployment,pool,verifyConnection,authorizeAdmin,verifyEmployment,loadApprovedPlan:metadata.loadApprovedPlan,commitRoleMetadata:metadata.commitRoleMetadata,launchOwner:true,now});
 // Only an authenticated canonical ingress may invoke these ports. The browser
 // bridge must extract a separate HttpOnly Owner cookie and enforce origin/CSRF.
 // No device or personal-employee routes are enabled by these ports.
 return Object.freeze({owner,release:structuredClone(release),async roles(route,method,token,input=null){
  const ctx={ownerToken:token};
  if(method==='GET'&&input===null){
   if(route==='roles')return metadata.list(ctx);
   if(route==='role/options')return metadata.options(ctx);
  }
  if(method==='POST'){
   if(route==='role/preview')return metadata.preview(ctx,input);
   if(route==='role/confirm')return publisher.confirm(ctx,input);
   if(route==='role/change-status')return publisher.changeStatus(ctx,input);
  }
  return {status:'DENIED'};
 }});
}
