// Unmounted control-plane candidate. Uses the EXISTING PIN admission/session
// rows. Only the reviewed control custodian may supply a database connection.
// No client identity, raw device fingerprint, session token or grant in JSON.
import {createHash,randomBytes,randomUUID} from 'node:crypto';
const tenant='hobby-corner',targetDeployment={projectId:'120de974-f2e8-46be-9a00-8eb8b1be4cc4',environmentId:'8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c',serviceId:'8ef9adc0-2a4d-46c0-92cf-ba54834e33b5'};
const plain=x=>x&&Object.getPrototypeOf(x)===Object.prototype;
const exact=(x,k)=>plain(x)&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const sha=x=>createHash('sha256').update(x).digest('hex');
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const label=(x,n)=>typeof x==='string'&&x===x.trim()&&x.length>0&&x.length<=n&&!/[\x00-\x1f\x7f]/.test(x);
const atom=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const site=x=>['store','home'].includes(x);
const num=x=>{const n=Number(x);if(!Number.isSafeInteger(n)||n<0)throw Error('UNAVAILABLE');return n};
const fail=status=>({status});
const rev=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export const hcDeviceMaxDays=365;
const DAY=86400000;
const validDuration=x=>Number.isSafeInteger(x)&&x>=1&&x<=hcDeviceMaxDays;
const cleanIntent=x=>{
 if(!(exact(x,['kind','target','expectedRevision','reason','label'])||exact(x,['kind','target','expectedRevision','reason','label','durationDays']))||!['approve','deny','rename','revoke'].includes(x.kind)||!rev(x.expectedRevision)||!label(x.reason,250))return null;
 if(['approve','deny'].includes(x.kind)){if(!exact(x.target,['requestId'])||!uuid(x.target.requestId)||x.label!==null)return null}
 else if(!exact(x.target,['site','device','generation'])||!site(x.target.site)||!atom(x.target.device)||!atom(x.target.generation)||(x.kind==='rename'?!label(x.label,80):x.label!==null))return null;
 if(Object.hasOwn(x,'durationDays')&&(x.kind==='approve'?!validDuration(x.durationDays):x.durationDays!==null))return null;
 return structuredClone(x);
};
const requestView=r=>({requestId:r.request_id,site:r.site,label:r.label,status:r.status,expiresAt:num(r.expires_at),revision:sha(JSON.stringify([r.request_id,String(r.revision),r.status,String(r.expires_at)]))});
const deviceView=r=>({site:r.site,device:r.device,generation:r.generation,label:r.label??r.device,active:r.active,expiresAt:num(r.not_after),revision:sha(JSON.stringify([r.site,r.device,r.generation,r.active,String(r.not_after),r.label??r.device,String(r.label_revision??0)]))});
const READ='workstations.read',MANAGE='workstations.manage';
const tokenValid=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x)&&Buffer.from(x,'base64url').length===32&&Buffer.from(x,'base64url').toString('base64url')===x;
export function createHcDeviceAdmin({enabled=false,deployment,pool,verifyConnection,authorizeAdmin,verifyEnrollmentIngress,reserveEnrollmentRequest,now=Date.now,enrollmentMs=7*86400000}={}){
 if(enabled!==true)return null;
 if(!Object.keys(targetDeployment).every(k=>deployment?.[k]===targetDeployment[k])||typeof pool?.connect!=='function'||![verifyConnection,authorizeAdmin,verifyEnrollmentIngress,reserveEnrollmentRequest,now].every(f=>typeof f==='function')||!Number.isSafeInteger(enrollmentMs)||enrollmentMs<60000||enrollmentMs>hcDeviceMaxDays*DAY)throw Error('REVIEWED_CONTROL_REQUIRED');
 const get=async(c,sql,args)=>(await c.query(sql,args)).rows[0]??null;
 async function tx(fn){
  let c,started=false,committing=false,bad=false;
  try{c=await pool.connect();if(await verifyConnection(c)!==true)throw Error();const who=await get(c,"SELECT current_user AS role,current_database() AS db,current_setting('server_version_num')::int AS version",[]);if(who?.role!=='hc_pin_control'||who.db!=='hc_owner_stage_test'||who.version<180000||who.version>=190000)throw Error();
   await c.query('BEGIN');started=true;
   await c.query("SELECT pg_advisory_xact_lock(hashtextextended('hc.secure.session/1:hobby-corner',0::bigint))");
   const r=await fn(c);committing=true;await c.query('COMMIT');return r
  }catch{bad=true;if(started&&!committing)await c?.query('ROLLBACK').catch(()=>{});return fail(committing?'UNKNOWN':'UNAVAILABLE')}finally{c?.release(bad?Error('CONTROL_CONNECTION_UNAVAILABLE'):undefined)}
 }
 async function admin(context,operation,target){
  try{const a=await authorizeAdmin(context,{operation,target,requireStrong:operation===MANAGE});
   if(!exact(a,['employeeId','binding','method','expiresAt'])||typeof a.employeeId!=='string'||!/^[1-9][0-9]{0,18}$/.test(a.employeeId)||!label(a.binding,256)||a.binding.length<16||!['passkey','security-key','oidc-mfa','totp'].includes(a.method)||operation===MANAGE&&a.method==='totp'||!Number.isSafeInteger(a.expiresAt)||a.expiresAt<=now())return null;
   return {employeeId:a.employeeId,bindingDigest:sha(a.binding)}
  }catch{return null}
 }
 const same=(a,b)=>a&&b&&a.employeeId===b.employeeId&&a.bindingDigest===b.bindingDigest;
 const readDevice=(c,t)=>get(c,"SELECT d.site,d.device,d.generation,d.active,d.not_after,l.label,l.revision AS label_revision FROM hc_pin_admission.devices d LEFT JOIN hc_pin_admin.device_labels l USING(tenant,site,device,generation) WHERE d.tenant=$1 AND d.site=$2 AND d.device=$3 AND d.generation=$4",[tenant,t.site,t.device,t.generation]);
 const readRequest=(c,id)=>get(c,"SELECT request_id,site,label,status,revision,expires_at FROM hc_pin_admin.device_requests WHERE tenant=$1 AND request_id=$2",[tenant,id]);
 async function inspect(c,i){const r=i.target.requestId?await readRequest(c,i.target.requestId):await readDevice(c,i.target);return r?(i.target.requestId?requestView(r):deviceView(r)):null}
 const applicable=(i,v)=>v&&v.revision===i.expectedRevision&&(i.target.requestId?v.status==='pending'&&v.expiresAt>now():v.active===true&&v.expiresAt>now());
 // Called ONLY by authenticated gateway enrollment ingress. Transport must
 // enforce exact canonical origin, anti-CSRF, body cap, unadmitted browser,
 // rate limit and cookie scope. The raw new cookie is a private server return.
 async function requestDevice(context,input){
  if(!exact(input,['site','label'])||!site(input.site)||!label(input.label,80))return fail('INVALID');
  try{const ingress=await verifyEnrollmentIngress(context);if(!exact(ingress,['unadmitted','bucket'])||ingress.unadmitted!==true||!label(ingress.bucket,512)||await reserveEnrollmentRequest(ingress.bucket)!==true)return fail('DENIED');
   const token=randomBytes(32).toString('base64url'),requestId=randomUUID(),t=now(),expiresAt=t+900000;
   const r=await tx(async c=>{const cap=await get(c,"SELECT count(*)::int AS n FROM hc_pin_admin.device_requests WHERE tenant=$1 AND status='pending' AND expires_at>$2",[tenant,now()]);if(cap.n>=100)return fail('UNAVAILABLE');
    const q=await c.query("INSERT INTO hc_pin_admin.device_requests(tenant,request_id,fingerprint,site,label,created_at,expires_at,status) VALUES($1,$2,$3,$4,$5,$6,$7,'pending') RETURNING request_id",[tenant,requestId,sha(token),input.site,input.label,t,expiresAt]);if(q.rowCount!==1)throw Error();return {status:'PENDING',requestId,expiresAt}});
   return r.status==='PENDING'?{...r,deviceCookie:token}:r
  }catch{return fail('UNAVAILABLE')}
 }
 // The ingress verifier MUST obtain the cookie from the exact admitted
 // gateway request, never from JSON. No raw fingerprint or token in response.
 async function requestStatus(context){
  try{
   const ingress=await verifyEnrollmentIngress(context);
   if(!exact(ingress,['unadmitted','bucket','deviceCookie'])||!label(ingress.bucket,512)||!tokenValid(ingress.deviceCookie)||await reserveEnrollmentRequest(ingress.bucket)!==true)return fail('DENIED');
   return tx(async c=>{
    const r=await get(c,"SELECT request_id,status,expires_at FROM hc_pin_admin.device_requests WHERE tenant=$1 AND fingerprint=$2",[tenant,sha(ingress.deviceCookie)]);
    if(!r){const d=await get(c,"SELECT active,not_after FROM hc_pin_admission.devices WHERE tenant=$1 AND fingerprint=$2",[tenant,sha(ingress.deviceCookie)]);return d?.active===true&&num(d.not_after)>now()?{status:'APPROVED',expiresAt:num(d.not_after)}:d?fail('EXPIRED'):fail('NOT_FOUND');}
    if(r.status==='approved'){
     const d=await get(c,"SELECT active,not_after FROM hc_pin_admission.devices WHERE tenant=$1 AND fingerprint=$2",[tenant,sha(ingress.deviceCookie)]);
     return d?.active===true&&num(d.not_after)>now()?{status:'APPROVED',expiresAt:num(d.not_after)}:fail('EXPIRED');
    }
    if(r.status==='denied')return fail('DENIED');
    return num(r.expires_at)>now()?{status:'PENDING',requestId:r.request_id,expiresAt:num(r.expires_at)}:fail('EXPIRED');
   });
  }catch{return fail('UNAVAILABLE')}
 }
 async function changeStatus(context,input){
  if(!exact(input,['changeId'])||!uuid(input.changeId))return fail('INVALID');
  const a=await admin(context,MANAGE,null);if(!a)return fail('DENIED');
  return tx(async c=>{
   const r=await get(c,"SELECT actor,target,result FROM hc_pin_admin.device_audit WHERE tenant=$1 AND change_id=$2",[tenant,input.changeId]);
   if(!r||r.actor!==a.employeeId)return fail('NOT_FOUND');
   const target=JSON.parse(r.target);
   if(!same(a,await admin(context,MANAGE,target)))return fail('DENIED');
   // Historical receipt and independent current readback are distinguished.
   const current=await inspect(c,{target:r.result.device?{site:r.result.device.site,device:r.result.device.device,generation:r.result.device.generation}:target});
   return {status:'VERIFIED_RECEIPT',receipt:r.result,current};
  });
 }
 async function list(context){
  const a=await admin(context,READ,null);if(!a)return fail('DENIED');
  return tx(async c=>{
   const devices=(await c.query("SELECT d.site,d.device,d.generation,d.active,d.not_after,l.label,l.revision AS label_revision FROM hc_pin_admission.devices d LEFT JOIN hc_pin_admin.device_labels l USING(tenant,site,device,generation) WHERE d.tenant=$1 AND d.active AND d.not_after>$2 ORDER BY d.site,d.device LIMIT 101",[tenant,now()])).rows;
   const pending=(await c.query("SELECT request_id,site,label,status,revision,expires_at FROM hc_pin_admin.device_requests WHERE tenant=$1 AND status='pending' AND expires_at>$2 ORDER BY created_at LIMIT 101",[tenant,now()])).rows;
   if(devices.length>100||pending.length>100)return fail('UNAVAILABLE');
   if(!same(a,await admin(context,READ,null)))return fail('DENIED');return {status:'OK',devices:devices.map(deviceView),pending:pending.map(requestView)}
  })
 }
 async function preview(context,input){
  const i=cleanIntent(input);if(!i)return fail('INVALID');
  const a=await admin(context,MANAGE,i.target);if(!a)return fail('DENIED');
  return tx(async c=>{const current=await inspect(c,i);if(!applicable(i,current))return fail('STALE');
   if(!same(a,await admin(context,MANAGE,i.target)))return fail('DENIED');
   const previewId=randomUUID(),expiresAt=now()+120000;
   await c.query("INSERT INTO hc_pin_admin.device_previews VALUES($1,$2,$3,$4,$5,$6)",[tenant,previewId,a.employeeId,a.bindingDigest,i,expiresAt]);
   return {status:'PREVIEW',previewId,expiresAt,intent:i,current,impact:i.kind==='revoke'?'Remove device access and revoke its sessions':i.kind==='approve'?'Authorize the requesting browser for '+(i.durationDays??enrollmentMs/DAY)+' day(s) from confirmation':i.kind==='deny'?'Reject the pending browser request':'Change only the display nickname'}
  })
 }
 async function confirm(context,input){
  if(!exact(input,['previewId','changeId','confirmed'])||!uuid(input.previewId)||!uuid(input.changeId)||input.confirmed!==true)return fail('INVALID');
  return tx(async c=>{
   const p=await get(c,"SELECT actor,binding_digest,intent,expires_at FROM hc_pin_admin.device_previews WHERE tenant=$1 AND preview_id=$2",[tenant,input.previewId]),i=cleanIntent(p?.intent);
   if(!i)return fail('STALE');
   const a=await admin(context,MANAGE,i.target);if(!a||a.employeeId!==p.actor||a.bindingDigest!==p.binding_digest)return fail('DENIED');
   const digest=sha(JSON.stringify([input.previewId,i.kind,i.target.requestId??[i.target.site,i.target.device,i.target.generation],i.expectedRevision,i.reason,i.label,...(Object.hasOwn(i,'durationDays')?[i.durationDays]:[])]));
   const previous=await get(c,"SELECT actor,intent_digest,result FROM hc_pin_admin.device_audit WHERE tenant=$1 AND change_id=$2",[tenant,input.changeId]);
   if(previous)return previous.actor===a.employeeId&&previous.intent_digest===digest?previous.result:fail('STALE');
   if(num(p.expires_at)<=now()||!applicable(i,await inspect(c,i)))return fail('STALE');
   // Never retire the last currently admitted store device, even by Owner.
   // Explicit recovery/last-device procedure is a separate existing boundary.
   if(i.kind==='revoke'&&i.target.site==='store'){
    const count=await get(c,"SELECT count(*)::int AS n FROM hc_pin_admission.devices WHERE tenant=$1 AND site='store' AND active AND not_after>$2",[tenant,now()]);
    if(count.n<=1)return fail('LAST_STORE_DEVICE')
   }
   if(!same(a,await admin(context,MANAGE,i.target)))return fail('DENIED');
   if(num(p.expires_at)<=now()||!applicable(i,await inspect(c,i)))return fail('STALE');
   let result;
   if(i.kind==='approve'){
    const r=await get(c,"SELECT fingerprint,site,label FROM hc_pin_admin.device_requests WHERE tenant=$1 AND request_id=$2",[tenant,i.target.requestId]);
    const device='pc-'+randomUUID(),generation='g-'+randomUUID(),expiresAt=now()+(i.durationDays===undefined?enrollmentMs:i.durationDays*DAY);
    await c.query("INSERT INTO hc_pin_admission.devices VALUES($1,$2,$3,$4,$5,true,$6)",[tenant,r.fingerprint,r.site,device,generation,expiresAt]);
    await c.query("INSERT INTO hc_pin_admin.device_labels(tenant,site,device,generation,label) VALUES($1,$2,$3,$4,$5)",[tenant,r.site,device,generation,r.label]);
    await c.query("UPDATE hc_pin_admin.device_requests SET status='approved',revision=revision+1 WHERE tenant=$1 AND request_id=$2",[tenant,i.target.requestId]);
    const v=deviceView(await readDevice(c,{site:r.site,device,generation}));
    if(!v.active||v.expiresAt!==expiresAt||v.label!==r.label||(await readRequest(c,i.target.requestId)).status!=='approved')throw Error();
    result={status:'COMMITTED',changeId:input.changeId,device:v}
   }else if(i.kind==='deny'){
    await c.query("UPDATE hc_pin_admin.device_requests SET status='denied',revision=revision+1 WHERE tenant=$1 AND request_id=$2",[tenant,i.target.requestId]);
    const v=requestView(await readRequest(c,i.target.requestId));if(v.status!=='denied')throw Error();result={status:'COMMITTED',changeId:input.changeId,request:v}
   }else{
    const {site,device,generation}=i.target,args=[tenant,site,device,generation];
    if(i.kind==='rename')await c.query("INSERT INTO hc_pin_admin.device_labels(tenant,site,device,generation,label) VALUES($1,$2,$3,$4,$5) ON CONFLICT(tenant,site,device,generation) DO UPDATE SET label=excluded.label,revision=hc_pin_admin.device_labels.revision+1",[...args,i.label]);
    else{
     const q=await c.query("UPDATE hc_pin_admission.devices SET active=false WHERE tenant=$1 AND site=$2 AND device=$3 AND generation=$4 AND active",args);if(q.rowCount!==1)throw Error();
     await c.query("UPDATE hc_pin_session.sessions SET revoked=true,revision=revision+1 WHERE tenant=$1 AND scope->>'site'=$2 AND scope->>'device'=$3 AND scope->>'generation'=$4 AND NOT revoked",args);
     const live=await get(c,"SELECT count(*)::int AS n FROM hc_pin_session.sessions WHERE tenant=$1 AND scope->>'site'=$2 AND scope->>'device'=$3 AND scope->>'generation'=$4 AND NOT revoked",args);if(live.n!==0)throw Error()
    }
    const v=deviceView(await readDevice(c,i.target));if(i.kind==='rename'?v.label!==i.label||!v.active:v.active)throw Error();
    result={status:'COMMITTED',changeId:input.changeId,device:v}
   }
   await c.query("INSERT INTO hc_pin_admin.device_audit VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",[tenant,input.changeId,a.employeeId,i.kind,JSON.stringify(i.target),digest,i.reason,now(),result]);
   return result
  })
 }
 return Object.freeze({requestDevice,requestStatus,changeStatus,list,preview,confirm})
}
