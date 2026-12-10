// Reusable real-API client for the proposed HC Security Settings routes.
// Never issues credentials or derives permissions. No background polling,
// per-action session preflight, localStorage, optimistic writes or auto-retry.
const prefix='/HobbyCorner/private/security/';
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const str=(x,n=250)=>typeof x==='string'&&x.length>0&&x.length<=n&&!/[\x00-\x1f\x7f]/.test(x);
const ms=x=>Number.isSafeInteger(x)&&x>=0;
const rev=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const atom=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const device=x=>exact(x,['site','device','generation','label','active','expiresAt','revision'])&&['store','home'].includes(x.site)&&atom(x.device)&&atom(x.generation)&&str(x.label,100)&&typeof x.active==='boolean'&&ms(x.expiresAt)&&rev(x.revision);
const pending=x=>exact(x,['requestId','site','label','status','expiresAt','revision'])&&uuid(x.requestId)&&['store','home'].includes(x.site)&&str(x.label,80)&&['pending','approved','denied'].includes(x.status)&&ms(x.expiresAt)&&rev(x.revision);
const rule=x=>(exact(x,['operationId','scope','kind','expiresAt'])||exact(x,['toolId','operationId','scope','kind','expiresAt'])&&typeof x.toolId==='string'&&/^[a-z][a-z-]{0,39}$/.test(x.toolId))&&str(x.operationId,150)&&['grant','restrict'].includes(x.kind)&&x.expiresAt===null&&exact(x.scope,['tenant','environment','location','resourceType','resourceId','field'])&&Object.values(x.scope).every(v=>str(v,150));
const employee=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x);
const role=x=>exact(x,['id','label','active','rules'])&&uuid(x.id)&&str(x.label,80)&&typeof x.active==='boolean'&&Array.isArray(x.rules)&&x.rules.length<=100&&x.rules.every(rule);
const roleDoc=x=>exact(x,['roles','memberships','individual'])&&Array.isArray(x.roles)&&x.roles.length<=100&&x.roles.every(role)&&Array.isArray(x.memberships)&&x.memberships.length<=1000&&x.memberships.every(m=>exact(m,['employeeId','roleId'])&&employee(m.employeeId)&&uuid(m.roleId))&&Array.isArray(x.individual)&&x.individual.length<=1000&&x.individual.every(m=>exact(m,['employeeId','rule'])&&employee(m.employeeId)&&rule(m.rule));
const equals=(a,b)=>a===b||a&&b&&typeof a==='object'&&typeof b==='object'&&Array.isArray(a)===Array.isArray(b)&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&equals(a[k],b[k]));
const errors=new Set(['DENIED','NOT_FOUND','INVALID','STALE','EXPIRED','LAST_STORE_DEVICE','UNAVAILABLE','UNKNOWN']);
export function createHcSecuritySettingsClient({fetchImpl=globalThis.fetch,randomId=()=>globalThis.crypto.randomUUID(),now=Date.now}={}){
 if(typeof fetchImpl!=='function'||typeof randomId!=='function'||typeof now!=='function')throw Error('INVALID_CLIENT');
 let epoch=0,preview=null,uncertain=null,confirming=false,inflight=null;
 const failure=status=>({status});
 async function call(route,input,validate){
  const method=input===undefined?'GET':'POST';
  try{
   const r=await fetchImpl(prefix+route,{method,cache:'no-store',credentials:'same-origin',redirect:'error',headers:{'X-HC-Action':'1',...(method==='POST'?{'Content-Type':'application/json'}:{})},...(method==='POST'?{body:JSON.stringify(input)}:{})});
   const p=await r.json();
   if(r.status===200&&validate(p))return p;
   if(r.status!==200&&exact(p,['status'])&&errors.has(p.status))return failure(p.status);
   return failure('UNAVAILABLE')
  }catch{return failure('UNAVAILABLE')}
 }
 const devices=()=>call('devices',undefined,p=>exact(p,['status','devices','pending'])&&p.status==='OK'&&Array.isArray(p.devices)&&p.devices.length<=100&&p.devices.every(device)&&Array.isArray(p.pending)&&p.pending.length<=100&&p.pending.every(pending));
 const roles=()=>call('roles',undefined,p=>exact(p,['status','revision','document'])&&p.status==='OK'&&uuid(p.revision)&&roleDoc(p.document));
 const roleOptions=()=>call('role/options',undefined,p=>exact(p,['status','revision','registryRevision','employees','rules'])&&p.status==='OK'&&uuid(p.revision)&&str(p.registryRevision,150)&&Array.isArray(p.employees)&&p.employees.length<=100&&p.employees.every(e=>exact(e,['employeeId','label'])&&employee(e.employeeId)&&str(e.label,80))&&Array.isArray(p.rules)&&p.rules.length<=400&&p.rules.every(rule));
 async function load(){
  if(inflight)return inflight;
  const e=epoch;const p=Promise.all([devices(),roles()]).then(([devices,roles])=>e===epoch?{devices,roles}:null);
  inflight=p;p.finally(()=>{if(inflight===p)inflight=null});return p
 }
 function invalidate(){epoch++;preview=null;inflight=null}
 async function requestPreview(kind,intent){
  if(uncertain||confirming||!['device','role'].includes(kind))return failure('UNAVAILABLE');
  const e=++epoch;preview=null;const original=structuredClone(intent);
  const p=await call(kind+'/preview',original,p=>p?.status==='PREVIEW'&&uuid(p.previewId)&&ms(p.expiresAt)&&p.expiresAt>now()&&equals(p.intent,original)&&(kind==='device'?exact(p,['status','previewId','expiresAt','intent','current','impact'])&&(device(p.current)||pending(p.current))&&str(p.impact):exact(p,['status','previewId','expiresAt','intent','affectedCount'])&&ms(p.affectedCount)&&p.affectedCount<=100));
  if(e!==epoch)return failure('STALE');
  if(p.status==='PREVIEW')preview={kind,value:structuredClone(p)};
  return p
 }
 const receipt=(kind,r,id)=>r?.status==='COMMITTED'&&r.changeId===id&&(kind==='device'?(exact(r,['status','changeId','device'])&&device(r.device)||exact(r,['status','changeId','request'])&&pending(r.request)):exact(r,['status','changeId','affected'])&&Array.isArray(r.affected)&&r.affected.length<=100&&r.affected.every(x=>exact(x,['employeeId','revision'])&&employee(x.employeeId)&&str(x.revision,150)));
 async function confirm(){
  if(uncertain||confirming||!preview||preview.value.expiresAt<=now())return failure('STALE');
  const p=preview,id=randomId();if(!uuid(id))return failure('INVALID');preview=null;confirming=true;uncertain={kind:p.kind,id};
  const r=await call(p.kind+'/confirm',{previewId:p.value.previewId,changeId:id,confirmed:true},v=>receipt(p.kind,v,id));confirming=false;
  if(r.status==='COMMITTED')return {status:'COMMITTED_REPORTED',changeId:id}; // independent status readback required
  if(['DENIED','INVALID','STALE','EXPIRED','LAST_STORE_DEVICE'].includes(r.status)){uncertain=null;return r}
  return {status:'UNKNOWN',changeId:id}
 }
 async function inspect(){
  if(!uncertain||confirming)return failure('INVALID');
  const u=uncertain;
  const r=await call(u.kind+'/change-status',{changeId:u.id},p=>p?.status==='VERIFIED_RECEIPT'&&receipt(u.kind,p.receipt,u.id)&&(u.kind==='device'?exact(p,['status','receipt','current'])&&(p.current===null||device(p.current)||pending(p.current)):exact(p,['status','receipt'])));
  if(r.status!=='VERIFIED_RECEIPT')return {status:'UNKNOWN',changeId:u.id};
  // Device receipt is historical; label current state separately. Role
  // receipt requires independent fresh registry read, not UI-derived policy.
  const fresh=u.kind==='device'?await devices():await roles();
  if(fresh.status!=='OK')return {status:'READBACK_UNVERIFIED',changeId:u.id};
  uncertain=null;return {status:'RECEIPT_VERIFIED',receipt:r.receipt,current:r.current??null,fresh}
 }
 const requestDevice=(site,label)=>call('device/request',{site,label},p=>exact(p,['status','requestId','expiresAt'])&&p.status==='PENDING'&&uuid(p.requestId)&&ms(p.expiresAt));
 const requestStatus=()=>call('device/status',undefined,p=>p?.status==='PENDING'&&exact(p,['status','requestId','expiresAt'])&&uuid(p.requestId)&&ms(p.expiresAt)||p?.status==='APPROVED'&&exact(p,['status','expiresAt'])&&ms(p.expiresAt));
 return Object.freeze({load,devices,roles,roleOptions,requestPreview,confirm,inspect,invalidate,requestDevice,requestStatus,getUncertain:()=>uncertain?{...uncertain}:null})
}
