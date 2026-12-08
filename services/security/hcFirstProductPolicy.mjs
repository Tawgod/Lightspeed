// Exact initial bounded-read policy adapter. This consumes explicit owner
// release choices, not titles, identities invented from PIN, or Core aliases.
// It does not create employee rows, grant membership or persist policy.
import {isDeepStrictEqual as equal} from 'node:util';
const tenant='hobby-corner',tool='products',op='catalog.product.read',profile='hc.product.first-read/1';
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const id=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x);
const atom=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const label=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(x);
const fieldsAllowed=['productId','variantId','name','sku','description','retail','wholesale'];
const fields=x=>Array.isArray(x)&&x.includes('productId')&&x.includes('variantId')&&x.every(k=>fieldsAllowed.includes(k))&&new Set(x).size===x.length;
const empty=()=>({tools:[],operations:[],policy:{toolPolicies:{}}});
export function createHcFirstProductPolicy({release,readCurrentRelease,readEmployees,now=Date.now}={}){
 if(!exact(release,['reference','registryRevision','scope','target','fields','expiresAt','sites','employeeIds'])||!label(release.reference)||!label(release.registryRevision)||!exact(release.scope,['tenant','environment','location','sourceRef','revision'])||release.scope.tenant!==tenant||release.scope.environment!=='test'||!Object.values(release.scope).every(label)||!exact(release.target,['id','variantId'])||!atom(release.target.id)||!(release.target.variantId===null||atom(release.target.variantId))||!fields(release.fields)||!Number.isSafeInteger(release.expiresAt)||!Array.isArray(release.sites)||release.sites.length<1||!release.sites.every(s=>['store','home'].includes(s))||new Set(release.sites).size!==release.sites.length||!Array.isArray(release.employeeIds)||release.employeeIds.length>100||!release.employeeIds.every(id)||new Set(release.employeeIds).size!==release.employeeIds.length||![readCurrentRelease,readEmployees,now].every(f=>typeof f==='function'))throw Error('EXPLICIT_REVIEWED_RELEASE_REQUIRED');
 const r=structuredClone(release);
 const current=()=>{try{return now()<r.expiresAt&&equal(readCurrentRelease(),r)}catch{return false}};
 const rule=(field,kind)=>({operationId:op,scope:{tenant,environment:'test',location:r.scope.location,resourceType:'product',resourceId:r.target.id,field},kind,expiresAt:null});
 const options=r.fields.flatMap(f=>[rule(f,'grant'),rule(f,'restrict')]);
 const knownRule=x=>options.some(v=>equal(v,x));
 const validDoc=d=>exact(d,['roles','memberships','individual'])&&Array.isArray(d.roles)&&Array.isArray(d.memberships)&&Array.isArray(d.individual)&&d.roles.every(v=>typeof v.active==='boolean'&&Array.isArray(v.rules)&&v.rules.every(knownRule))&&d.memberships.every(m=>r.employeeIds.includes(m.employeeId)&&d.roles.some(v=>v.id===m.roleId&&v.active))&&d.individual.every(v=>r.employeeIds.includes(v.employeeId)&&knownRule(v.rule));
 function resolved(d,employeeId){
  const roleIds=d.memberships.filter(m=>m.employeeId===employeeId).map(m=>m.roleId);
  const all=[...d.roles.filter(v=>v.active&&roleIds.includes(v.id)).flatMap(v=>v.rules),...d.individual.filter(v=>v.employeeId===employeeId).map(v=>v.rule)];
  return project(all);
 }
 function project(all){
  const fs=r.fields.filter(f=>all.some(x=>equal(x,rule(f,'grant')))&&!all.some(x=>equal(x,rule(f,'restrict'))));
  // An operation without its canonical identity fields is not a grant.
  if(!fields(fs))return empty();
  return {tools:[tool],operations:[op],policy:{toolPolicies:{[tool]:{operations:[op],policy:{profile,reference:r.reference,scope:r.scope,target:r.target,fields:fs}}}}}
 }
 async function loadOptions(c){
  if(!current())return null;
  const e=await readEmployees(c,r.employeeIds.slice());
  if(!Array.isArray(e)||e.length!==r.employeeIds.length||!e.every(x=>exact(x,['employeeId','label'])&&r.employeeIds.includes(x.employeeId)&&typeof x.label==='string'&&x.label.length>0&&x.label.length<=80)||new Set(e.map(x=>x.employeeId)).size!==e.length||!current())return null;
  return {registryRevision:r.registryRevision,employees:e,rules:structuredClone(options)}
 }
 async function resolvePlan(c,{before,after,intent}={}){
  if(!current()||!validDoc(before)||!validDoc(after)||!await loadOptions(c))return null;
  const ids=intent.kind==='role.create'?[]:['role.update','role.retire'].includes(intent.kind)?[...new Set(before.memberships.filter(m=>m.roleId===intent.target).map(m=>m.employeeId))].sort():[intent.target];
  if(ids.some(x=>!r.employeeIds.includes(x)))return null;
  const affected=[];
  for(const employeeId of ids){
   const row=(await c.query('SELECT version,status,generation,policy,employment_hold FROM hc_pin_session.state WHERE tenant=$1 AND employee=$2',[tenant,employeeId])).rows[0];
   if(!row||row.status!=='ACTIVE'||row.employment_hold!==false||!/^tc1-[a-f0-9]{64}$/.test(row.generation??'')||!label(row.policy?.revision)||!Number.isSafeInteger(Number(row.version)))return null;
   const {revision,...existing}=row.policy;
   // Never overwrite unrelated or previously unmanaged policy assignments.
   if(!equal(existing,resolved(before,employeeId)))return null;
   affected.push({employeeId,expectedVersion:Number(row.version),expectedRevision:revision,employmentGeneration:row.generation,permissions:resolved(after,employeeId)});
  }
  return current()?{registryRevision:r.registryRevision,affected}:null
 }
 const eligibleContext=c=>c?.tenant===tenant&&c.environment==='test'&&r.sites.includes(c.site);
 const readScope=q=>current()&&r.employeeIds.includes(q.employeeId)&&eligibleContext(q.context)?{site:q.context.site,scope:structuredClone(r.scope)}:null;
 function readGrant(q,p){
  if(!current()||q.operation!==op||!r.employeeIds.includes(q.employeeId)||!eligibleContext(q.context)||!equal(q.scope,r.scope)||!equal(q.target,r.target)||!exact(p,['revision','tools','operations','policy'])||!equal(p.tools,[tool])||!equal(p.operations,[op])||!label(p.revision))return null;
  const v=p.policy;
  if(!exact(v,['profile','reference','scope','target','fields'])||v.profile!==profile||v.reference!==r.reference||!equal(v.scope,r.scope)||!equal(v.target,r.target)||!fields(v.fields)||v.fields.some(f=>!r.fields.includes(f)))return null;
  return {...structuredClone(q),revision:p.revision,allowed:true,restricted:false,fields:v.fields.slice(),identifierKinds:[],supplierIds:[]}
 }
 function checkAuthorityFence(q){
  const d=q?.decision;
  return current()&&q.route==='product.read'&&q.tool===tool&&d?.operation===op&&r.employeeIds.includes(d.employeeId)&&eligibleContext(d.context)&&equal(d.scope,r.scope)&&equal(d.target,r.target)&&fields(d.fields)&&d.fields.every(f=>r.fields.includes(f))&&(!q.projection||q.projection.revision===r.scope.revision&&Object.keys(q.projection.data??{}).every(f=>d.fields.includes(f)))?'CURRENT':'DENIED'
 }
 // Reuse the same field projection when the operational role composer supplies
 // independently released exact grants; no additional product policy shape.
 function resolvePolicy({employeeId,rules}={}){
  if(!current()||!r.employeeIds.includes(employeeId)||!Array.isArray(rules)||!rules.every(x=>knownRule(x)&&x.kind==='grant'))throw Error('PRODUCT_ROLE_RULES_NOT_CURRENT');
  return project(rules).policy.toolPolicies[tool]??null;
 }
 return Object.freeze({loadOptions,resolvePlan,resolvePolicy,readScope,readGrant,checkAuthorityFence});
}
