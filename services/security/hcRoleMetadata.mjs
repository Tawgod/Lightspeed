// Durable role metadata, not a second permission evaluator. The existing
// Security owner supplies exact released options and resolves complete policies.
import {createHash,randomUUID} from 'node:crypto';
import {isDeepStrictEqual as equal} from 'node:util';
const tenant='hobby-corner',sha=x=>createHash('sha256').update(x).digest('hex');
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const id=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x);
const label=(x,n)=>typeof x==='string'&&x===x.trim()&&x.length>0&&x.length<=n&&!/[\x00-\x1f\x7f]/.test(x);
// Owner is the independently verified Security owner, not a mutable custom role.
// Normalize compatibility forms, case, punctuation, whitespace and invisible formatting.
export const isReservedOwnerLabel=x=>typeof x==='string'&&x.normalize('NFKD').toLowerCase().replace(/[\p{P}\p{S}\p{Z}\p{M}\p{Cf}\s]/gu,'')==='owner';
const customRoleLabel=x=>label(x,80)&&!isReservedOwnerLabel(x);
const rule=x=>(exact(x,['operationId','scope','kind','expiresAt'])||exact(x,['toolId','operationId','scope','kind','expiresAt'])&&typeof x.toolId==='string'&&/^[a-z][a-z-]{0,39}$/.test(x.toolId))&&label(x.operationId,150)&&['grant','restrict'].includes(x.kind)&&x.expiresAt===null&&exact(x.scope,['tenant','environment','location','resourceType','resourceId','field'])&&x.scope.tenant===tenant&&x.scope.environment==='test'&&Object.values(x.scope).every(v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(v));
const rules=(x,max=100)=>Array.isArray(x)&&x.length<=max&&x.every(rule)&&!x.some((v,i)=>x.slice(0,i).some(y=>equal(v,y)));
const document=x=>exact(x,['roles','memberships','individual'])&&Array.isArray(x.roles)&&x.roles.length<=100&&x.roles.every(r=>exact(r,['id','label','active','rules'])&&uuid(r.id)&&label(r.label,80)&&typeof r.active==='boolean'&&rules(r.rules))&&new Set(x.roles.map(r=>r.id)).size===x.roles.length&&Array.isArray(x.memberships)&&x.memberships.length<=1000&&x.memberships.every(m=>exact(m,['employeeId','roleId'])&&id(m.employeeId)&&x.roles.some(r=>r.id===m.roleId&&r.active))&&!x.memberships.some((v,i)=>x.memberships.slice(0,i).some(y=>equal(v,y)))&&Array.isArray(x.individual)&&x.individual.length<=1000&&x.individual.every(r=>exact(r,['employeeId','rule'])&&id(r.employeeId)&&rule(r.rule))&&!x.individual.some((v,i)=>x.individual.slice(0,i).some(y=>equal(v,y)));
const blank=()=>({roles:[],memberships:[],individual:[]});
const fail=status=>({status});
function propose(old,i){
 if(!exact(i,['kind','target','value','expectedRevision','reason'])||!uuid(i.expectedRevision)||!label(i.reason,250))return null;
 const n=structuredClone(old),t=i.target,v=i.value;
 switch(i.kind){
 case 'role.create':if(t!==null||!exact(v,['label','rules'])||!customRoleLabel(v.label)||!rules(v.rules))return null;n.roles.push({id:randomUUID(),label:v.label,active:true,rules:v.rules});break;
 case 'role.update':{const r=n.roles.find(r=>r.id===t&&r.active);if(!r||!exact(v,['label','rules'])||!customRoleLabel(v.label)||!rules(v.rules))return null;Object.assign(r,v);break}
 case 'role.retire':{const r=n.roles.find(r=>r.id===t&&r.active);if(!r||v!==null)return null;r.active=false;n.memberships=n.memberships.filter(m=>m.roleId!==t);break}
 case 'membership.add':if(!id(t)||!uuid(v)||!n.roles.some(r=>r.id===v&&r.active))return null;n.memberships.push({employeeId:t,roleId:v});break;
 case 'membership.revoke':if(!id(t)||!uuid(v)||!n.memberships.some(m=>m.employeeId===t&&m.roleId===v))return null;n.memberships=n.memberships.filter(m=>m.employeeId!==t||m.roleId!==v);break;
 case 'individual.add':if(!id(t)||!rule(v))return null;n.individual.push({employeeId:t,rule:v});break;
 case 'individual.revoke':if(!id(t)||!rule(v)||!n.individual.some(m=>m.employeeId===t&&equal(m.rule,v)))return null;n.individual=n.individual.filter(m=>m.employeeId!==t||!equal(m.rule,v));break;
 default:return null;
 }
 return document(n)&&!equal(n,old)?n:null
}
// The resolver must attest to a released registry and every affected employee.
function affectedIds(before,i){
 if(i.kind==='role.create')return [];
 if(i.kind==='role.update'||i.kind==='role.retire')return [...new Set(before.memberships.filter(m=>m.roleId===i.target).map(m=>m.employeeId))].sort();
 return [i.target];
}
function resolved(p,before,i){
 return exact(p,['registryRevision','affected'])&&label(p.registryRevision,150)&&Array.isArray(p.affected)&&p.affected.length<=100&&p.affected.every(x=>id(x?.employeeId))&&equal(p.affected.map(x=>x.employeeId).sort(),affectedIds(before,i));
}
export function createHcRoleMetadata({pool,verifyConnection,authorizeAdmin,resolvePlan,loadOptions=null,now=Date.now}={}){
 if(typeof pool?.connect!=='function'||![verifyConnection,authorizeAdmin,resolvePlan,now].every(f=>typeof f==='function')||loadOptions!==null&&typeof loadOptions!=='function')throw Error('REVIEWED_ROLE_CONTROL_REQUIRED');
 const get=async(c,s,a)=>(await c.query(s,a)).rows[0]??null;
 const auth=async(ctx,write)=>{try{const a=await authorizeAdmin(ctx,{operation:write?'permissions.manage':'permissions.read',requireStrong:write});return exact(a,['employeeId','binding','method','expiresAt'])&&id(a.employeeId)&&label(a.binding,256)&&a.binding.length>=16&&(write?['passkey','security-key','oidc-mfa']:['passkey','security-key','oidc-mfa','totp']).includes(a.method)&&Number.isSafeInteger(a.expiresAt)&&a.expiresAt>now()?{actor:a.employeeId,bindingDigest:sha(a.binding)}:null}catch{return null}};
 const tx=async(fn)=>{let c,begun=false,commit=false,bad=false;try{c=await pool.connect();if(await verifyConnection(c)!==true)throw Error();const who=await get(c,"SELECT current_user AS role,current_database() AS db,current_setting('server_version_num')::int AS version",[]);if(who?.role!=='hc_pin_control'||who.db!=='hc_owner_stage_test'||who.version<180000||who.version>=190000)throw Error();await c.query('BEGIN');begun=true;await c.query("SELECT pg_advisory_xact_lock(hashtextextended('hc.secure.session/1:hobby-corner',0::bigint))");const r=await fn(c);commit=true;await c.query('COMMIT');return r}catch{bad=true;if(begun&&!commit)await c?.query('ROLLBACK').catch(()=>{});return fail(commit?'UNKNOWN':'UNAVAILABLE')}finally{c?.release(bad?Error('CONTROL_CONNECTION_UNAVAILABLE'):undefined)}};
 const current=async c=>{const r=await get(c,'SELECT revision,document FROM hc_pin_admin.role_registry WHERE tenant=$1',[tenant]);return r&&uuid(r.revision)&&document(r.document)?r:null};
 // No automatic empty initialization: the custodian must explicitly create an
 // approved baseline or migrate existing assignments before enabling this.
 async function list(ctx){const a=await auth(ctx,false);if(!a)return fail('DENIED');return tx(async c=>{const r=await current(c);if(!r)return fail('UNAVAILABLE');return equal(a,await auth(ctx,false))?{status:'OK',revision:r.revision,document:r.document}:fail('DENIED')})}
 // Existing Timeclock directory and approved operation registry supply
 // options; no guessed employee, permission alias, or freeform scope.
 async function options(ctx){
  if(!loadOptions)return fail('UNAVAILABLE');
  const a=await auth(ctx,false);if(!a)return fail('DENIED');
  return tx(async c=>{
   const r=await current(c);if(!r)return fail('UNAVAILABLE');
   const o=await loadOptions(c,{actor:a.actor,revision:r.revision});
   if(!exact(o,['registryRevision','employees','rules'])||!label(o.registryRevision,150)||!Array.isArray(o.employees)||o.employees.length>100||!o.employees.every(e=>exact(e,['employeeId','label'])&&id(e.employeeId)&&label(e.label,80))||new Set(o.employees.map(e=>e.employeeId)).size!==o.employees.length||!rules(o.rules,400)||Buffer.byteLength(JSON.stringify(o.rules))>180000||!equal(a,await auth(ctx,false)))return fail('UNAVAILABLE');
   return {status:'OK',revision:r.revision,...o};
  })
 }
 async function preview(ctx,i){const a=await auth(ctx,true);if(!a)return fail('DENIED');return tx(async c=>{const old=await current(c);if(!old||old.revision!==i?.expectedRevision)return fail('STALE');const next=propose(old.document,i);if(!next)return fail('INVALID');const plan=await resolvePlan(c,{before:old.document,after:next,intent:i,actor:a.actor});if(!resolved(plan,old.document,i)||plan.affected.some(x=>x.employeeId===a.actor)||!equal(a,await auth(ctx,true)))return fail('DENIED');const previewId=randomUUID(),expiresAt=now()+120000,metadata={expectedRevision:old.revision,revision:randomUUID(),document:next};await c.query('INSERT INTO hc_pin_admin.role_previews VALUES($1,$2,$3,$4,$5,$6,$7)',[tenant,previewId,a.actor,a.bindingDigest,expiresAt,i,{resolution:plan,metadata}]);return {status:'PREVIEW',previewId,expiresAt,intent:i,affectedCount:plan.affected.length}})}
 async function loadApprovedPlan(c,{previewId,employeeId,bindingDigest}){const p=await get(c,'SELECT actor,binding_digest,expires_at,intent,plan FROM hc_pin_admin.role_previews WHERE tenant=$1 AND preview_id=$2',[tenant,previewId]),old=await current(c);if(!p||!old||p.actor!==employeeId||p.binding_digest!==bindingDigest||Number(p.expires_at)<=now()||p.plan?.metadata?.expectedRevision!==old.revision||!document(p.plan.metadata.document))return null;const fresh=await resolvePlan(c,{before:old.document,after:p.plan.metadata.document,intent:p.intent,actor:employeeId});if(!resolved(fresh,old.document,p.intent)||!equal(fresh,p.plan.resolution))return null;return {previewId,actor:employeeId,bindingDigest,expiresAt:Number(p.expires_at),reason:p.intent.reason,affected:fresh.affected,metadata:p.plan.metadata}}
 async function commitRoleMetadata(c,m){if(!exact(m,['expectedRevision','revision','document'])||!uuid(m.expectedRevision)||!uuid(m.revision)||!document(m.document))return false;const r=await c.query('UPDATE hc_pin_admin.role_registry SET revision=$2,document=$3 WHERE tenant=$1 AND revision=$4',[tenant,m.revision,m.document,m.expectedRevision]);const read=await current(c);return r.rowCount===1&&read?.revision===m.revision&&equal(read.document,m.document)}
 return Object.freeze({list,options,preview,loadApprovedPlan,commitRoleMetadata})
}
