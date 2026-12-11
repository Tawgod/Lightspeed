// Owner-only Settings consumer. The Owner session cookie is managed by the
// Security service; employee PIN state, credentials and permission decisions
// never enter this client.
const prefix='/HobbyCorner/private/security/';
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const str=(x,n=250)=>typeof x==='string'&&x===x.trim()&&x.length>0&&x.length<=n&&!/[\x00-\x1f\x7f]/.test(x);
const ms=x=>Number.isSafeInteger(x)&&x>=0;
const rule=x=>(exact(x,['operationId','scope','kind','expiresAt'])||exact(x,['toolId','operationId','scope','kind','expiresAt'])&&typeof x.toolId==='string'&&/^[a-z][a-z-]{0,39}$/.test(x.toolId))&&str(x.operationId,150)&&['grant','restrict'].includes(x.kind)&&x.expiresAt===null&&exact(x.scope,['tenant','environment','location','resourceType','resourceId','field'])&&x.scope.tenant==='hobby-corner'&&x.scope.environment==='test'&&Object.values(x.scope).every(v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(v));
const employee=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x);
const role=x=>exact(x,['id','label','active','rules'])&&uuid(x.id)&&str(x.label,80)&&typeof x.active==='boolean'&&Array.isArray(x.rules)&&x.rules.length<=100&&x.rules.every(rule);
const roleDoc=x=>exact(x,['roles','memberships','individual'])&&Array.isArray(x.roles)&&x.roles.length<=100&&x.roles.every(role)&&Array.isArray(x.memberships)&&x.memberships.length<=1000&&x.memberships.every(m=>exact(m,['employeeId','roleId'])&&employee(m.employeeId)&&uuid(m.roleId))&&Array.isArray(x.individual)&&x.individual.length<=1000&&x.individual.every(m=>exact(m,['employeeId','rule'])&&employee(m.employeeId)&&rule(m.rule));
const equals=(a,b)=>a===b||a&&b&&typeof a==='object'&&typeof b==='object'&&Array.isArray(a)===Array.isArray(b)&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&equals(a[k],b[k]));
const errors=new Set(['DENIED','NOT_FOUND','INVALID','STALE','EXPIRED','UNAVAILABLE','UNKNOWN','SESSION_REQUIRED','NOT_VERIFIED','RATE_LIMITED','ALREADY_SIGNED_IN','LOGGED_OUT']);
export function createHcSecuritySettingsClient({fetchImpl=globalThis.fetch,randomId=()=>globalThis.crypto.randomUUID(),now=Date.now}={}){
 if(typeof fetchImpl!=='function'||typeof randomId!=='function'||typeof now!=='function')throw Error('INVALID_CLIENT');
 let epoch=0,preview=null,uncertain=null,confirming=false,inflight=null,owner=null;
 const failure=status=>({status});
 async function call(route,input,validate){
  const method=input===undefined?'GET':'POST';
  try{
   const r=await fetchImpl(prefix+route,{method,cache:'no-store',credentials:'same-origin',redirect:'error',headers:{'X-HC-Action':'1',...(method==='POST'?{'Content-Type':'application/json'}:{})},...(method==='POST'?{body:JSON.stringify(input)}:{})});
   const p=await r.json();
   if(r.status===200&&validate(p))return p;
   if(exact(p,['status'])&&errors.has(p.status)){if(p.status==='SESSION_REQUIRED'){owner=null;preview=null;uncertain=null}return failure(p.status)}
   return failure('UNAVAILABLE')
  }catch{return failure('UNAVAILABLE')}
 }
 async function ownerSession(){
  const r=await call('owner/session',undefined,p=>exact(p,['status','owner','expiresAt'])&&p.status==='AUTHENTICATED'&&p.owner==='Owner'&&ms(p.expiresAt)&&p.expiresAt>now());
  owner=r.status==='AUTHENTICATED'?{owner:'Owner',expiresAt:r.expiresAt}:null;
  if(!owner){preview=null;uncertain=null}
  return owner?{status:'AUTHENTICATED',...owner}:r
 }
 async function ownerLogin(password){
  if(typeof password!=='string'||password.length===0||password.length>512)return failure('INVALID');
  const r=await call('owner/login',{password},p=>exact(p,['status','owner','expiresAt'])&&p.status==='AUTHENTICATED'&&p.owner==='Owner'&&ms(p.expiresAt)&&p.expiresAt>now());
  owner=r.status==='AUTHENTICATED'?{owner:'Owner',expiresAt:r.expiresAt}:null;
  preview=null;uncertain=null;inflight=null;
  return owner?{status:'AUTHENTICATED',...owner}:r
 }
 async function ownerLogout(){
  const r=await call('owner/logout',{},p=>exact(p,['status'])&&p.status==='LOGGED_OUT');
  owner=null;preview=null;uncertain=null;confirming=false;epoch++;inflight=null;
  return r
 }
 function requireOwner(){return owner&&owner.expiresAt>now()?null:failure('SESSION_REQUIRED')}
 const roles=()=>{const denied=requireOwner();return denied??call('roles',undefined,p=>exact(p,['status','revision','document'])&&p.status==='OK'&&uuid(p.revision)&&roleDoc(p.document))};
 const roleOptions=()=>{const denied=requireOwner();return denied??call('role/options',undefined,p=>exact(p,['status','revision','registryRevision','employees','rules'])&&p.status==='OK'&&uuid(p.revision)&&str(p.registryRevision,150)&&Array.isArray(p.employees)&&p.employees.length<=100&&p.employees.every(e=>exact(e,['employeeId','label'])&&employee(e.employeeId)&&str(e.label,80))&&Array.isArray(p.rules)&&p.rules.length<=400&&p.rules.every(rule))};
 async function load(){
  if(inflight)return inflight;
  const e=epoch;const p=(async()=>{const auth=await ownerSession();if(e!==epoch)return null;if(auth.status!=='AUTHENTICATED')return {owner:auth,roles:failure('SESSION_REQUIRED')};const current=await roles();return e===epoch?{owner:auth,roles:current}:null})();
  inflight=p;p.finally(()=>{if(inflight===p)inflight=null});return p
 }
 function invalidate(){epoch++;preview=null;inflight=null}
 async function requestPreview(kind,intent){
  if(requireOwner()||uncertain||confirming||kind!=='role')return failure('SESSION_REQUIRED');
  const e=++epoch;preview=null;const original=structuredClone(intent);
  const p=await call('role/preview',original,v=>v?.status==='PREVIEW'&&uuid(v.previewId)&&ms(v.expiresAt)&&v.expiresAt>now()&&equals(v.intent,original)&&ms(v.affectedCount)&&v.affectedCount<=100);
  if(e!==epoch)return failure('STALE');
  if(p.status==='PREVIEW')preview={kind:'role',value:structuredClone(p)};
  return p
 }
 const receipt=(r,id)=>r?.status==='COMMITTED'&&r.changeId===id&&exact(r,['status','changeId','affected'])&&Array.isArray(r.affected)&&r.affected.length<=100&&r.affected.every(x=>exact(x,['employeeId','revision'])&&employee(x.employeeId)&&str(x.revision,150));
 async function confirm(){
  if(requireOwner())return failure('SESSION_REQUIRED');
  if(uncertain||confirming||!preview||preview.value.expiresAt<=now())return failure('STALE');
  const p=preview,id=randomId();if(!uuid(id))return failure('INVALID');preview=null;confirming=true;uncertain={kind:'role',id};
  const r=await call('role/confirm',{previewId:p.value.previewId,changeId:id,confirmed:true},v=>receipt(v,id));confirming=false;
  if(r.status==='COMMITTED')return {status:'COMMITTED_REPORTED',changeId:id};
  if(['DENIED','INVALID','STALE','EXPIRED'].includes(r.status)){uncertain=null;return r}
  return {status:'UNKNOWN',changeId:id}
 }
 async function inspect(){
  if(requireOwner())return failure('SESSION_REQUIRED');
  if(!uncertain||confirming)return failure('INVALID');
  const u=uncertain;
  const r=await call('role/change-status',{changeId:u.id},p=>p?.status==='VERIFIED_RECEIPT'&&receipt(p.receipt,u.id)&&exact(p,['status','receipt']));
  if(r.status!=='VERIFIED_RECEIPT')return {status:'UNKNOWN',changeId:u.id};
  const fresh=await roles();
  if(fresh.status!=='OK')return {status:'READBACK_UNVERIFIED',changeId:u.id};
  uncertain=null;return {status:'RECEIPT_VERIFIED',receipt:r.receipt,fresh}
 }
 return Object.freeze({load,ownerSession,ownerLogin,ownerLogout,roles,roleOptions,requestPreview,confirm,inspect,invalidate,getOwner:()=>owner?{...owner}:null,getUncertain:()=>uncertain?{...uncertain}:null})
}
