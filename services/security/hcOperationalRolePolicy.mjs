// Security-owned composition of independently reviewed domain policies.
// Reuses hcRoleMetadata + hcRolePolicyPublisher; no second permission store,
// new login, wildcard grants or browser-supplied permission snapshots.
import {isDeepStrictEqual as equal} from 'node:util';
import {selectHcToolPolicySnapshot} from './hcToolPolicySnapshot.mjs';
const tenant='hobby-corner';
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const atom=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(x)&&x!=='unknown';
const id=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x);
const tools=new Set(['products','scanner','count','orders','preorders','receiving','gw-preorders','ordering','rewards','split','downloads','timeclock','schedule','pto','pay-history','admin','employees','permissions','attendance','payroll','settings','system']);
const validScope=s=>exact(s,['tenant','environment','location','resourceType','resourceId','field'])&&s.tenant===tenant&&s.environment==='test'&&Object.values(s).every(atom);
const legacyKeys=['operationId','scope','kind','expiresAt'];
const rule=(r,t)=> (exact(r,[...legacyKeys,'toolId'])&&r.toolId===t||exact(r,legacyKeys)&&t==='products')&&atom(r.operationId)&&validScope(r.scope)&&['grant','restrict'].includes(r.kind)&&r.expiresAt===null;
const sameTuple=(a,b)=>a.operationId===b.operationId&&equal(a.scope,b.scope);
const empty=()=>({tools:[],operations:[],policy:{toolPolicies:{}}});
const fail=()=>null;
export function createHcOperationalRolePolicy({release,readCurrentRelease,readEmployees,domains,now=Date.now}={}){
 if(!exact(release,['registryRevision','employeeIds','expiresAt','domains'])||!atom(release.registryRevision)||!Number.isSafeInteger(release.expiresAt)||!Array.isArray(release.employeeIds)||release.employeeIds.length>100||!release.employeeIds.every(id)||new Set(release.employeeIds).size!==release.employeeIds.length||!Array.isArray(release.domains)||release.domains.length<1||release.domains.length>tools.size||!Array.isArray(domains)||domains.length!==release.domains.length||![readCurrentRelease,readEmployees,now].every(f=>typeof f==='function'))throw Error('EXPLICIT_RELEASED_TOOL_REGISTRY_REQUIRED');
 const r=structuredClone(release),registry=new Map(),options=[];
 for(const entry of r.domains){
  if(!exact(entry,['toolId','rules'])||!tools.has(entry.toolId)||registry.has(entry.toolId)||!Array.isArray(entry.rules)||entry.rules.length<1||entry.rules.length>100||!entry.rules.every(x=>rule(x,entry.toolId))||entry.rules.some((x,i)=>entry.rules.slice(0,i).some(y=>x.kind===y.kind&&sameTuple(x,y)))||entry.rules.some(x=>!entry.rules.some(y=>x.kind!==y.kind&&sameTuple(x,y)&&x.toolId===y.toolId)))throw Error('EXACT_TOOL_RULE_PAIRS_REQUIRED');
  const adapters=domains.filter(x=>exact(x,['toolId','resolvePolicy'])&&x.toolId===entry.toolId&&typeof x.resolvePolicy==='function');
  if(adapters.length!==1)throw Error('EXACT_DOMAIN_OWNER_RESOLVER_REQUIRED');
  registry.set(entry.toolId,{rules:entry.rules,resolvePolicy:adapters[0].resolvePolicy});options.push(...entry.rules);
 }
 // Preserve a bounded complete options response; no silently truncated catalog.
 if(options.length>400||Buffer.byteLength(JSON.stringify(options))>180000)throw Error('ROLE_OPTIONS_LIMIT_REQUIRES_REVIEWED_PAGING');
 const current=()=>{try{return now()<r.expiresAt&&equal(readCurrentRelease(),r)}catch{return false}};
 const known=x=>options.some(y=>equal(x,y));
 const validDoc=d=>exact(d,['roles','memberships','individual'])&&Array.isArray(d.roles)&&Array.isArray(d.memberships)&&Array.isArray(d.individual)&&d.roles.every(x=>typeof x.active==='boolean'&&Array.isArray(x.rules)&&x.rules.every(known))&&d.memberships.every(m=>r.employeeIds.includes(m.employeeId)&&d.roles.some(x=>x.id===m.roleId&&x.active))&&d.individual.every(x=>r.employeeIds.includes(x.employeeId)&&known(x.rule));
 async function loadOptions(c){
  try{
   if(!current())return null;
   const employees=await readEmployees(c,r.employeeIds.slice());
   if(!Array.isArray(employees)||employees.length!==r.employeeIds.length||!employees.every(x=>exact(x,['employeeId','label'])&&r.employeeIds.includes(x.employeeId)&&typeof x.label==='string'&&x.label===x.label.trim()&&x.label.length>0&&x.label.length<=80)||new Set(employees.map(x=>x.employeeId)).size!==employees.length||!current())return null;
   return {registryRevision:r.registryRevision,employees,rules:structuredClone(options)};
  }catch{return null}
 }
 async function resolveEmployee(d,employeeId){
  const roleIds=d.memberships.filter(x=>x.employeeId===employeeId).map(x=>x.roleId);
  const assigned=[...d.roles.filter(x=>x.active&&roleIds.includes(x.id)).flatMap(x=>x.rules),...d.individual.filter(x=>x.employeeId===employeeId).map(x=>x.rule)];
  const p=empty(),union=new Set();
  for(const [toolId,entry] of registry){
   const selected=assigned.filter(x=>entry.rules.some(y=>equal(x,y)));
   const grants=entry.rules.filter(x=>x.kind==='grant'&&selected.some(y=>equal(x,y))&&!selected.some(y=>y.kind==='restrict'&&sameTuple(x,y)));
   if(!grants.length)continue;
   // The domain's existing authority owns dependencies, policy shape and
   // resource/field interpretation. A partially applicable rule can deny.
   const projected=await entry.resolvePolicy({employeeId,rules:structuredClone(grants)});
   if(projected===null)continue;
   if(!exact(projected,['operations','policy'])||!Array.isArray(projected.operations)||!projected.operations.every(op=>grants.some(g=>g.operationId===op))||!projected.policy||Object.getPrototypeOf(projected.policy)!==Object.prototype)return null;
   p.tools.push(toolId);p.policy.toolPolicies[toolId]=structuredClone(projected);for(const op of projected.operations)union.add(op);
  }
  p.operations=[...union];
  if(selectHcToolPolicySnapshot({revision:'role-plan',...p},p.tools[0]??'products').status==='UNAVAILABLE'||!current())return null;
  return p;
 }
 async function resolvePlan(c,{before,after,intent}={}){
  try{
   if(!current()||!validDoc(before)||!validDoc(after)||!await loadOptions(c))return null;
   const ids=intent.kind==='role.create'?[]:['role.update','role.retire'].includes(intent.kind)?[...new Set(before.memberships.filter(m=>m.roleId===intent.target).map(m=>m.employeeId))].sort():[intent.target];
   if(!['role.create','role.update','role.retire','membership.add','membership.revoke','individual.add','individual.revoke'].includes(intent.kind)||ids.some(x=>!r.employeeIds.includes(x)))return null;
   const affected=[];
   for(const employeeId of ids){
    const row=(await c.query('SELECT version,status,generation,policy,employment_hold FROM hc_pin_session.state WHERE tenant=$1 AND employee=$2',[tenant,employeeId])).rows[0];
    if(!row||row.status!=='ACTIVE'||row.employment_hold!==false||!/^tc1-[a-f0-9]{64}$/.test(row.generation??'')||!atom(row.policy?.revision)||!Number.isSafeInteger(Number(row.version))||Number(row.version)<1)return null;
    const {revision,...existing}=row.policy;
    const previous=await resolveEmployee(before,employeeId),next=await resolveEmployee(after,employeeId);
    // Do not overwrite unmanaged existing assignments or incomplete plans.
    if(!previous||!next||!equal(existing,previous))return null;
    affected.push({employeeId,expectedVersion:Number(row.version),expectedRevision:revision,employmentGeneration:row.generation,permissions:next});
   }
   return current()?{registryRevision:r.registryRevision,affected}:null;
  }catch{return null}
 }
 return Object.freeze({loadOptions,resolvePlan});
}
