// Control-plane publication seam for the approved role-management authority.
// No browser-supplied permission snapshots, employee provisioning, role
// evaluator, public route or new session store. The role owner supplies the
// current server-side preview/plan and writes its metadata in this transaction.
import {createHash,randomUUID} from 'node:crypto';
import {isDeepStrictEqual as equal} from 'node:util';
import {selectHcToolPolicySnapshot} from './hcToolPolicySnapshot.mjs';
const tenant='hobby-corner',deploymentTarget={projectId:'120de974-f2e8-46be-9a00-8eb8b1be4cc4',environmentId:'8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c',serviceId:'8ef9adc0-2a4d-46c0-92cf-ba54834e33b5'};
const sha=x=>createHash('sha256').update(x).digest('hex');
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const id=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x);
const label=(x,n=150)=>typeof x==='string'&&x.length>0&&x.length<=n&&x===x.trim()&&!/[\x00-\x1f\x7f]/.test(x);
const int=x=>Number.isSafeInteger(x)&&x>=0;
const generation=x=>typeof x==='string'&&/^tc1-[a-f0-9]{64}$/.test(x);
const fail=status=>({status});
const normalize=x=>{
 if(!exact(x,['employeeId','expectedVersion','expectedRevision','employmentGeneration','permissions'])||!id(x.employeeId)||!int(x.expectedVersion)||x.expectedVersion===0||!label(x.expectedRevision)||!generation(x.employmentGeneration)||!exact(x.permissions,['tools','operations','policy']))return null;
 const p={revision:'policy-'+randomUUID(),...structuredClone(x.permissions)};
 const result=selectHcToolPolicySnapshot(p,p.tools?.[0]??'products');
 if(result.status==='UNAVAILABLE')return null;
 return {...x,permissionSnapshot:p}
};
export function createHcRolePolicyPublisher({enabled=false,deployment,pool,verifyConnection,authorizeAdmin,loadApprovedPlan,verifyEmployment,commitRoleMetadata,launchOwner=false,now=Date.now}={}){
 if(enabled!==true)return null;
 if(!Object.keys(deploymentTarget).every(k=>deployment?.[k]===deploymentTarget[k])||typeof pool?.connect!=='function'||![verifyConnection,authorizeAdmin,loadApprovedPlan,verifyEmployment,commitRoleMetadata,now].every(f=>typeof f==='function'))throw Error('REVIEWED_ROLE_CONTROL_REQUIRED');
 const get=async(c,sql,args)=>(await c.query(sql,args)).rows[0]??null;
 async function auth(context){
  try{const a=await authorizeAdmin(context,{operation:'permissions.manage',requireStrong:true});
   return exact(a,['employeeId','binding','method','expiresAt'])&&(launchOwner===true?a.employeeId==='Owner'&&a.method==='owner-password':launchOwner===false&&id(a.employeeId)&&['passkey','security-key','oidc-mfa'].includes(a.method))&&label(a.binding,256)&&a.binding.length>=16&&int(a.expiresAt)&&a.expiresAt>now()?{employeeId:a.employeeId,bindingDigest:sha(a.binding)}:null
  }catch{return null}
 }
 const same=(a,b)=>a&&b&&a.employeeId===b.employeeId&&a.bindingDigest===b.bindingDigest;
 async function confirm(context,input){
  if(!exact(input,['previewId','changeId','confirmed'])||!uuid(input.previewId)||!uuid(input.changeId)||input.confirmed!==true)return fail('INVALID');
  const actor=await auth(context);if(!actor)return fail('DENIED');
  let c,started=false,committing=false,bad=false;
  try{
   c=await pool.connect();if(await verifyConnection(c)!==true)throw Error();
   const who=await get(c,"SELECT current_user AS role,current_database() AS db,current_setting('server_version_num')::int AS version",[]);
   if(who?.role!=='hc_pin_control'||who.db!=='hc_owner_stage_test'||who.version<180000||who.version>=190000)throw Error();
   await c.query('BEGIN');started=true;
   await c.query("SELECT pg_advisory_xact_lock(hashtextextended('hc.secure.session/1:hobby-corner',0::bigint))");
   const execute=async()=>{
    const previous=await get(c,"SELECT actor,binding_digest,preview_id,result FROM hc_pin_admin.role_publications WHERE tenant=$1 AND change_id=$2",[tenant,input.changeId]);
    if(!same(actor,await auth(context)))return fail('DENIED');
    if(previous)return previous.actor===actor.employeeId&&previous.binding_digest===actor.bindingDigest&&previous.preview_id===input.previewId?previous.result:fail('STALE');
    if(await get(c,"SELECT 1 FROM hc_pin_admin.role_publications WHERE tenant=$1 AND preview_id=$2",[tenant,input.previewId]))return fail('STALE');
    // This callback must load the exact immutable preview, independently
    // evaluate the current approved registry, roles/restrictions and affected
    // membership set under this lock. It is not a browser request decoder.
    const plan=await loadApprovedPlan(c,{previewId:input.previewId,...actor});
    if(!exact(plan,['previewId','actor','bindingDigest','expiresAt','reason','affected','metadata'])||plan.previewId!==input.previewId||plan.actor!==actor.employeeId||plan.bindingDigest!==actor.bindingDigest||!int(plan.expiresAt)||plan.expiresAt<=now()||!label(plan.reason,250)||!Array.isArray(plan.affected)||plan.affected.length>100)return fail('STALE');
    const rows=plan.affected.map(normalize);
    if(rows.some(x=>!x)||new Set(rows.map(x=>x.employeeId)).size!==rows.length||rows.some(x=>x.employeeId===actor.employeeId))return fail('DENIED');
    // Validate every affected employee before the first write; the existing
    // employment fence and current revision must remain authoritative.
    for(const x of rows){
     const r=await get(c,"SELECT employee,version,status,generation,policy,employment_hold FROM hc_pin_session.state WHERE tenant=$1 AND employee=$2 FOR UPDATE",[tenant,x.employeeId]);
     if(!r||Number(r.version)!==x.expectedVersion||r.status!=='ACTIVE'||r.employment_hold!==false||r.generation!==x.employmentGeneration||r.policy?.revision!==x.expectedRevision||await verifyEmployment(x.employeeId,x.employmentGeneration)!==true)return fail('STALE');
    }
    if(!same(actor,await auth(context))||plan.expiresAt<=now())return fail('DENIED');
    // Metadata and policy must commit together, not via asynchronous
    // publication or a subsequent request. Failure rolls back both.
    if(await commitRoleMetadata(c,structuredClone(plan.metadata),{previewId:input.previewId,...actor})!==true)throw Error();
    const affected=[];
    for(const x of rows){
     const p=x.permissionSnapshot;
     await c.query("INSERT INTO hc_pin_session.revisions VALUES($1,$2,'permission',$3)",[tenant,x.employeeId,p.revision]);
     const u=await c.query("UPDATE hc_pin_session.state SET version=version+1,policy=$3 WHERE tenant=$1 AND employee=$2 AND version=$4 AND status='ACTIVE' AND NOT employment_hold AND generation=$5 AND policy->>'revision'=$6",[tenant,x.employeeId,p,x.expectedVersion,x.employmentGeneration,x.expectedRevision]);
     if(u.rowCount!==1)throw Error();
     await c.query("UPDATE hc_pin_session.sessions SET revoked=true,revision=revision+1 WHERE tenant=$1 AND employee=$2 AND NOT revoked",[tenant,x.employeeId]);
     const read=await get(c,"SELECT version,policy,employment_hold FROM hc_pin_session.state WHERE tenant=$1 AND employee=$2",[tenant,x.employeeId]);
     const live=await get(c,"SELECT count(*)::int AS n FROM hc_pin_session.sessions WHERE tenant=$1 AND employee=$2 AND NOT revoked",[tenant,x.employeeId]);
     if(Number(read?.version)!==x.expectedVersion+1||read.employment_hold!==false||!equal(read.policy,p)||live.n!==0)throw Error();
     affected.push({employeeId:x.employeeId,revision:p.revision})
    }
    const result={status:'COMMITTED',changeId:input.changeId,affected};
    await c.query("INSERT INTO hc_pin_admin.role_publications(tenant,change_id,actor,binding_digest,preview_id,reason,at_ms,result) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",[tenant,input.changeId,actor.employeeId,actor.bindingDigest,input.previewId,plan.reason,now(),result]);return result
   };
   const r=await execute();committing=true;await c.query('COMMIT');return r
  }catch{bad=true;if(started&&!committing)await c?.query('ROLLBACK').catch(()=>{});return fail(committing?'UNKNOWN':'UNAVAILABLE')}finally{c?.release(bad?Error('CONTROL_CONNECTION_UNAVAILABLE'):undefined)}
 }
 async function changeStatus(context,input){
  if(!exact(input,['changeId'])||!uuid(input.changeId))return fail('INVALID');
  const actor=await auth(context);if(!actor)return fail('DENIED');
  let c;try{
   c=await pool.connect();if(await verifyConnection(c)!==true)return fail('UNAVAILABLE');
   const who=await get(c,"SELECT current_user AS role,current_database() AS db,current_setting('server_version_num')::int AS version",[]);
   if(who?.role!=='hc_pin_control'||who.db!=='hc_owner_stage_test'||who.version<180000||who.version>=190000)return fail('UNAVAILABLE');
   const r=await get(c,'SELECT actor,result FROM hc_pin_admin.role_publications WHERE tenant=$1 AND change_id=$2',[tenant,input.changeId]);
   if(!r||r.actor!==actor.employeeId)return fail('NOT_FOUND');
   if(!same(actor,await auth(context)))return fail('DENIED');
   // Historical receipt only. Current state must be independently loaded.
   return {status:'VERIFIED_RECEIPT',receipt:r.result}
  }catch{return fail('UNAVAILABLE')}finally{c?.release()}
 }
 return Object.freeze({confirm,changeStatus})
}
