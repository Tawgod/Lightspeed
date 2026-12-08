import {createHcOperationalAdminPorts} from '../services/security/hcOperationalAdminPorts.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual as equal} from 'node:util';
import {createHash,randomUUID} from 'node:crypto';
import pg from 'pg';
import {createHcRoleMetadata} from '../services/security/hcRoleMetadata.mjs';
import {createHcEnrollmentRate} from '../services/security/hcEnrollmentRate.mjs';
import {createHcAdminBoundary} from '../services/security/hcAdminBoundary.mjs';
import {createHcRolePolicyPublisher} from '../services/security/hcRolePolicyPublisher.mjs';
import {createHcDeviceAdmin} from '../services/security/hcDeviceAdmin.mjs';
import {createHcPinAdmissionPg} from '../services/security/hcPinAdmissionPg.mjs';
import {sessionRoleCatalogSql,fingerprintHcSessionRoleCatalog} from '../services/security/hcSessionRuntimeRole.mjs';
const deployment={projectId:'120de974-f2e8-46be-9a00-8eb8b1be4cc4',environmentId:'8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c',serviceId:'8ef9adc0-2a4d-46c0-92cf-ba54834e33b5'};
const tenant='hobby-corner',sha=x=>createHash('sha256').update(x).digest('hex');
test('device lifecycle operates on existing admission and session tables; isolated control role',async()=>{
 const u=new URL(process.env.HC_PIN_TEST_DATABASE_URL??'http://invalid');
 if(process.env.GITHUB_ACTIONS!=='true'||u.protocol!=='postgres:'||u.hostname!=='localhost'||u.username!=='hc_test'||u.pathname!=='/hc_owner_stage_test'||u.search||u.hash)throw Error('Disposable CI PG18 only');
 const dba=new pg.Pool({connectionString:u.href});let cp,ap,sp;
 try{
  await dba.query('REVOKE ALL ON DATABASE hc_owner_stage_test FROM PUBLIC; REVOKE ALL ON SCHEMA public FROM PUBLIC');
  const sql=n=>readFileSync(new URL('../services/security/migrations/'+n,import.meta.url),'utf8');
  await dba.query(sql('hc-pin-existing-secure-pg18-review.sql'));
  const pw='disposable_ci_device_only';
  await dba.query("ALTER ROLE hc_pin_control LOGIN PASSWORD '"+pw+"'; ALTER ROLE hc_pin_session_runtime LOGIN PASSWORD '"+pw+"'; ALTER ROLE hc_pin_admission_runtime LOGIN PASSWORD '"+pw+"'");
  const mk=role=>{const a=new URL(u);a.username=role;a.password=pw;return new pg.Pool({connectionString:a.href,max:4})};
  cp=mk('hc_pin_control');ap=mk('hc_pin_admission_runtime');sp=mk('hc_pin_session_runtime');
  const catalog=async(pool,schema)=>fingerprintHcSessionRoleCatalog((await pool.query(sessionRoleCatalogSql,[schema])).rows[0].catalog);
  const ac=await catalog(ap,'hc_pin_admission'),sc=await catalog(sp,'hc_pin_session');
  await dba.query(sql('hc-pin-admin-device-review.sql'));
  assert.equal(await catalog(ap,'hc_pin_admission'),ac);assert.equal(await catalog(sp,'hc_pin_session'),sc);
  await assert.rejects(ap.query('SELECT * FROM hc_pin_admin.device_requests'));await assert.rejects(sp.query('SELECT * FROM hc_pin_admin.device_labels'));
  const now=Date.now(),old='a'.repeat(64);
  await dba.query("INSERT INTO hc_pin_admission.devices VALUES($1,$2,'store','Wedge','g1',true,$3)",[tenant,old,now+86400000]);
  const admission=createHcPinAdmissionPg({deployment,pool:ap,verifyConnection:async()=>true});
  let actor='42',method='passkey',allowed=true,ingress=true,rate=true,t=now;
  const api=createHcDeviceAdmin({enabled:true,deployment,pool:cp,verifyConnection:async()=>true,now:()=>t,authorizeAdmin:async(_c,{operation})=>allowed?{employeeId:actor,binding:'verified-session-binding-42',method,expiresAt:t+60000}:null,verifyEnrollmentIngress:async c=>({unadmitted:ingress,bucket:'verified-ingress',...(c?.deviceCookie?{deviceCookie:c.deviceCookie}:{})}),reserveEnrollmentRequest:async()=>rate});
  const ctx={},request=()=>api.requestDevice(ctx,{site:'store',label:'Counter Two'});
  assert.equal((await api.requestDevice(ctx,{site:'bad',label:'X'})).status,'INVALID');
  ingress=false;assert.equal((await request()).status,'DENIED');ingress=true;
  rate=false;assert.equal((await request()).status,'DENIED');rate=true;
  const pending=await request();assert.equal(pending.status,'PENDING');assert.match(pending.deviceCookie,/^[A-Za-z0-9_-]{43}$/);assert.equal(await admission.readEnrollment(sha(pending.deviceCookie)),null);
  assert.equal((await api.requestStatus({deviceCookie:pending.deviceCookie})).status,'PENDING');
  allowed=false;assert.equal((await api.list(ctx)).status,'DENIED');allowed=true;
  let list=await api.list(ctx);assert.equal(list.devices[0].label,'Wedge');assert.equal(list.pending.length,1);
  assert.doesNotMatch(JSON.stringify(list),/fingerprint|deviceCookie|bindingDigest/);
  const intent=(kind,target,expectedRevision,label=null)=>({kind,target,expectedRevision,reason:'Disposable acceptance',label});
  const r=list.pending[0],approve={...intent('approve',{requestId:r.requestId},r.revision),durationDays:90};
  for(const durationDays of [0,-1,366,1.5,'30',null])assert.equal((await api.preview(ctx,{...approve,durationDays})).status,'INVALID');
  method='totp';assert.equal((await api.preview(ctx,approve)).status,'DENIED');method='passkey';
  const pv=await api.preview(ctx,approve);assert.equal(pv.status,'PREVIEW');
  const change={previewId:pv.previewId,changeId:randomUUID(),confirmed:true};
  actor='99';assert.equal((await api.confirm(ctx,change)).status,'DENIED');actor='42';
  const votes=await Promise.all([api.confirm(ctx,change),api.confirm(ctx,change)]);
  assert.equal(votes[0].status,'COMMITTED');assert.deepEqual(votes[0],votes[1]);
  const d=votes[0].device,deviceTarget={site:d.site,device:d.device,generation:d.generation};
  assert.equal((await admission.readEnrollment(sha(pending.deviceCookie))).device,d.device);
  assert.equal(d.expiresAt,t+90*86400000);
  assert.equal((await api.list(ctx)).pending.length,0);
  assert.equal((await api.requestStatus({deviceCookie:pending.deviceCookie})).status,'APPROVED');
  assert.equal((await api.changeStatus(ctx,{changeId:change.changeId})).status,'VERIFIED_RECEIPT');
  assert.equal((await api.confirm(ctx,{...change,changeId:randomUUID()})).status,'STALE');
  const rename=intent('rename',deviceTarget,d.revision,'Counter West'),rp=await api.preview(ctx,rename);
  const renamed=await api.confirm(ctx,{previewId:rp.previewId,changeId:randomUUID(),confirmed:true});assert.equal(renamed.status,'COMMITTED');assert.equal(renamed.device.label,'Counter West');
  assert.equal((await api.preview(ctx,rename)).status,'STALE');
  // Seed an actual session row for this device, verify canonical revocation.
  const gen='tc1-'+'a'.repeat(64),policy={revision:'p1',tools:[],operations:[],policy:{toolPolicies:{}}},scope={tenant,environment:'test',audience:'hc-tools',...deviceTarget};
  await dba.query("INSERT INTO hc_pin_session.state(tenant,employee,version,status,generation,policy) VALUES($1,'42',1,'ACTIVE',$2,$3)",[tenant,gen,policy]);
  await dba.query("INSERT INTO hc_pin_session.sessions VALUES($1,$2,'42',$3,$4,$5,$6,$6,$7,$8,0,false)",[tenant,'d'.repeat(64),scope,gen,policy,now,now+900000,now+28800000]);
  const vp=await api.preview(ctx,intent('revoke',deviceTarget,renamed.device.revision));
  const revoked=await api.confirm(ctx,{previewId:vp.previewId,changeId:randomUUID(),confirmed:true});assert.equal(revoked.status,'COMMITTED');assert.equal(revoked.device.active,false);
  assert.equal(await admission.readEnrollment(sha(pending.deviceCookie)),null);
  assert.equal((await api.requestStatus({deviceCookie:pending.deviceCookie})).status,'EXPIRED');
  assert.equal((await dba.query("SELECT revoked FROM hc_pin_session.sessions WHERE key=$1",['d'.repeat(64)])).rows[0].revoked,true);
  list=await api.list(ctx);const w=list.devices[0];assert.equal(w.label,'Wedge');
  const wp=await api.preview(ctx,intent('revoke',{site:w.site,device:w.device,generation:w.generation},w.revision));
  assert.equal((await api.confirm(ctx,{previewId:wp.previewId,changeId:randomUUID(),confirmed:true})).status,'LAST_STORE_DEVICE');
  assert.ok(await admission.readEnrollment(old));
  const p2=await request(),q2=(await api.list(ctx)).pending[0],dp=await api.preview(ctx,intent('deny',{requestId:q2.requestId},q2.revision));
  assert.equal((await api.confirm(ctx,{previewId:dp.previewId,changeId:randomUUID(),confirmed:true})).status,'COMMITTED');
  assert.equal(await admission.readEnrollment(sha(p2.deviceCookie)),null);
  const p3=await request(),q3=(await api.list(ctx)).pending[0],xp=await api.preview(ctx,intent('approve',{requestId:q3.requestId},q3.revision));t+=120001;
  assert.equal((await api.confirm(ctx,{previewId:xp.previewId,changeId:randomUUID(),confirmed:true})).status,'STALE');assert.equal(await admission.readEnrollment(sha(p3.deviceCookie)),null);
  assert.equal((await dba.query("SELECT count(*)::int AS n FROM hc_pin_admin.device_audit")).rows[0].n,4);
  // Same control transaction: role metadata plus effective policy publication
  // into the existing session state. Resolver/role metadata are fictional
  // callbacks, not an approved actual role registry.
  await dba.query("CREATE TABLE hc_pin_admin.test_role_metadata(id text PRIMARY KEY); GRANT SELECT,INSERT ON hc_pin_admin.test_role_metadata TO hc_pin_control");
  await dba.query("INSERT INTO hc_pin_session.state(tenant,employee,version,status,generation,policy) VALUES($1,'43',1,'ACTIVE',$2,$3)",[tenant,gen,policy]);
  for(const e of ['42','43'])await dba.query("INSERT INTO hc_pin_session.sessions VALUES($1,$2,$3,$4,$5,$6,$7,$7,$8,$9,0,false)",[tenant,sha('test-session-'+e),e,{tenant,environment:'test',audience:'hc-tools',site:'store',device:'Wedge',generation:'g1'},gen,policy,now,now+900000,now+28800000]);
  actor='99';method='passkey';const rolePreview=randomUUID(),roleChange=randomUUID(),op='catalog.product.read';
  const makePlan=()=>({previewId:rolePreview,actor:'99',bindingDigest:sha('verified-session-binding-42'),expiresAt:t+60000,reason:'Synthetic role assignment',metadata:{id:'mock-role-change'},affected:['42','43'].map(employeeId=>({employeeId,expectedVersion:1,expectedRevision:'p1',employmentGeneration:gen,permissions:{tools:['products'],operations:[op],policy:{toolPolicies:{products:{operations:[op],policy:{target:'P'}}}}}}))});
  let plan=makePlan(),metadataOk=false;
  const publisher=createHcRolePolicyPublisher({enabled:true,deployment,pool:cp,verifyConnection:async()=>true,now:()=>t,authorizeAdmin:async()=>({employeeId:actor,binding:'verified-session-binding-42',method,expiresAt:t+60000}),loadApprovedPlan:async()=>plan,verifyEmployment:async()=>true,commitRoleMetadata:async(c,m)=>{await c.query('INSERT INTO hc_pin_admin.test_role_metadata VALUES($1)',[m.id]);return metadataOk}});
  const confirm={previewId:rolePreview,changeId:roleChange,confirmed:true};
  method='totp';assert.equal((await publisher.confirm(ctx,confirm)).status,'DENIED');method='passkey';
  plan.affected[1].expectedVersion=2;assert.equal((await publisher.confirm(ctx,confirm)).status,'STALE');plan=makePlan();
  assert.equal((await publisher.confirm(ctx,confirm)).status,'UNAVAILABLE'); // metadata insert rolls back
  assert.equal((await dba.query('SELECT count(*)::int AS n FROM hc_pin_admin.test_role_metadata')).rows[0].n,0);
  assert.equal((await dba.query("SELECT count(*)::int AS n FROM hc_pin_session.state WHERE policy->>'revision'='p1'")).rows[0].n,2);
  metadataOk=true;
  const result=await publisher.confirm(ctx,confirm);assert.equal(result.status,'COMMITTED');assert.equal(result.affected.length,2);
  assert.deepEqual(await publisher.confirm(ctx,confirm),result);
  assert.equal((await publisher.confirm(ctx,{...confirm,changeId:randomUUID()})).status,'STALE');
  assert.equal((await dba.query('SELECT count(*)::int AS n FROM hc_pin_admin.test_role_metadata')).rows[0].n,1);
  assert.equal((await dba.query("SELECT count(*)::int AS n FROM hc_pin_session.state WHERE policy->'tools'=$1::jsonb",['["products"]'])).rows[0].n,2);
  assert.equal((await dba.query("SELECT count(*)::int AS n FROM hc_pin_session.sessions WHERE NOT revoked")).rows[0].n,0);
  // Durable role registry, exact scope selection and policy publication using
  // real metadata storage and a deliberately synthetic approved resolver.
  const auth=async()=>({employeeId:actor,binding:'verified-session-binding-42',method,expiresAt:t+60000});
  const baseline=randomUUID();
  const scopeRule={operationId:op,scope:{tenant,environment:'test',location:'store',resourceType:'product',resourceId:'P',field:'name'},kind:'grant',expiresAt:null};
  const emptyPermissions={tools:[],operations:[],policy:{toolPolicies:{}}};
  const grantPermissions={tools:['products'],operations:[op],policy:{toolPolicies:{products:{operations:[op],policy:{target:'P'}}}}};
  let registryRev='fixture-registry-1',omit=false;
  const resolvePlan=async(c,{before,after,intent})=>{
   if(after.roles.some(r=>r.rules.some(x=>x.operationId!==op||!equal(x.scope,scopeRule.scope))))return null;
   const ids=intent.kind==='role.create'?[]:intent.kind==='role.update'||intent.kind==='role.retire'?before.memberships.filter(m=>m.roleId===intent.target).map(m=>m.employeeId):[intent.target];
   const affected=[];
   for(const employeeId of omit?[]:ids){
    const q=(await c.query('SELECT version,generation,policy FROM hc_pin_session.state WHERE tenant=$1 AND employee=$2',[tenant,employeeId])).rows[0];
    const granted=after.memberships.some(m=>m.employeeId===employeeId&&after.roles.some(r=>r.id===m.roleId&&r.active&&r.rules.length));
    affected.push({employeeId,expectedVersion:Number(q.version),expectedRevision:q.policy.revision,employmentGeneration:q.generation,permissions:granted?grantPermissions:emptyPermissions});
   }
   return {registryRevision:registryRev,affected};
  };
  const roleMeta=createHcRoleMetadata({pool:cp,verifyConnection:async()=>true,authorizeAdmin:auth,now:()=>t,resolvePlan,loadOptions:async()=>({registryRevision:registryRev,employees:[{employeeId:'42',label:'Fixture employee'}],rules:[scopeRule]})});
  assert.equal((await roleMeta.list(ctx)).status,'UNAVAILABLE'); // never auto-initialize
  await dba.query('INSERT INTO hc_pin_admin.role_registry VALUES($1,$2,$3)',[tenant,baseline,{roles:[],memberships:[],individual:[]}]);
  assert.equal((await roleMeta.options(ctx)).status,'OK');
  const pub=createHcRolePolicyPublisher({enabled:true,deployment,pool:cp,verifyConnection:async()=>true,authorizeAdmin:auth,now:()=>t,verifyEmployment:async()=>true,loadApprovedPlan:roleMeta.loadApprovedPlan,commitRoleMetadata:roleMeta.commitRoleMetadata});
  const roleIntent=(kind,target,value,expectedRevision)=>({kind,target,value,expectedRevision,reason:'Synthetic role management'});
  const save=async pv=>pub.confirm(ctx,{previewId:pv.previewId,changeId:randomUUID(),confirmed:true});
  const create=await roleMeta.preview(ctx,roleIntent('role.create',null,{label:'Fixture role',rules:[scopeRule]},baseline));assert.equal(create.status,'PREVIEW');
  registryRev='fixture-registry-2';assert.equal((await save(create)).status,'STALE');registryRev='fixture-registry-1';
  assert.equal((await save(create)).status,'COMMITTED');
  let rl=await roleMeta.list(ctx);assert.equal(rl.document.roles.length,1);const roleId=rl.document.roles[0].id;
  omit=true;assert.equal((await roleMeta.preview(ctx,roleIntent('membership.add','42',roleId,rl.revision))).status,'DENIED');omit=false;
  const assign=await roleMeta.preview(ctx,roleIntent('membership.add','42',roleId,rl.revision));assert.equal(assign.status,'PREVIEW');
  const assigned=await save(assign);assert.equal(assigned.status,'COMMITTED');assert.equal(assigned.affected.length,1);
  assert.equal((await pub.changeStatus(ctx,{changeId:assigned.changeId})).status,'VERIFIED_RECEIPT');
  rl=await roleMeta.list(ctx);assert.equal(rl.document.memberships.length,1);
  const retire=await roleMeta.preview(ctx,roleIntent('role.retire',roleId,null,rl.revision));assert.equal(retire.affectedCount,1);assert.equal((await save(retire)).status,'COMMITTED');
  rl=await roleMeta.list(ctx);assert.equal(rl.document.roles[0].active,false);assert.equal(rl.document.memberships.length,0);
  assert.deepEqual((await dba.query("SELECT policy->'tools' AS tools FROM hc_pin_session.state WHERE employee='42'")).rows[0].tools,[]);
  // Global and per-source enrollment limits survive separate adapter instances.
  const reserve=createHcEnrollmentRate({pool:cp,verifyConnection:async()=>true,now:()=>t});
  const votes2=await Promise.all(Array.from({length:10},()=>reserve('synthetic-source')));
  assert.equal(votes2.filter(Boolean).length,6);assert.equal(await reserve('synthetic-source'),false);
  t+=60000;assert.equal(await reserve('synthetic-source'),true);
  const boundary=createHcAdminBoundary({enabled:true,deviceAdmin:api,roleMetadata:roleMeta,rolePublisher:pub,admit:async()=>ctx});
  const req=(path,method='GET',body='')=>({path:'/HobbyCorner/private/security/'+path,method,body,origin:method==='GET'?'':'https://timcorp-projects.com',fetchSite:'same-origin',action:'1',contentType:'application/json'});
  assert.equal((await boundary.handle(req('devices'))).status,200);
  assert.equal((await boundary.handle(req('role/options'))).status,200);
  assert.equal((await boundary.handle({...req('devices'),fetchSite:'cross-site'})).status,403);
  assert.equal((await boundary.handle(req('roles?extra=1'))).status,404);
  const enroll=await boundary.handle(req('device/request','POST',JSON.stringify({site:'home',label:'Synthetic home'})));
  assert.equal(enroll.status,200);assert.match(enroll.cookie,/^__Secure-hc-device=.*HttpOnly; SameSite=Strict/);assert.doesNotMatch(enroll.body,/deviceCookie/);
  // Production composition uses existing PG role/device APIs and the same
  // passive owner-local session binding. No pre-created role or PIN-only admin.
  let strongMethod='passkey';
  const binding='c'.repeat(64);
  const composed=createHcOperationalAdminPorts({runtime:{verifyAdminSession:async()=>({status:'AUTHENTICATED',employeeId:'99',active:true,binding,expiresAtMs:t+60000,permissionRevision:'fixture-admin'})},deployment,pool:cp,verifyConnection:async()=>true,verifyBoundFactor:async()=>({verified:true,employeeId:'99',binding,method:strongMethod,authenticatedAtMs:t,expiresAtMs:t+60000}),canAdmin:async()=>true,readFreshness:async()=>60000,verifyEmployment:async()=>true,rolePolicy:{resolvePlan,loadOptions:async()=>({registryRevision:registryRev,employees:[{employeeId:'42',label:'Fixture employee'}],rules:[scopeRule]})},now:()=>t});
  assert.equal(await composed.verifyEnrollmentStart({fingerprint:old}),false);
  const existingPending=enroll.cookie.split('=')[1].split(';')[0];
  assert.equal(await composed.verifyEnrollmentStart({fingerprint:sha(existingPending)}),false);
  assert.equal(await composed.verifyEnrollmentStart({fingerprint:null}),true);
  const realBoundary=composed.createAdminBoundary({admit:async()=>ctx});
  const currentRoles=JSON.parse((await realBoundary.handle(req('roles'))).body);
  assert.equal(currentRoles.status,'OK');
  for(const label of ['Owner',' OWNER ','O.w.n.e.r','O_W_N_E_R','Owner!','Ｏｗｎｅｒ','O\u200bwner','Ówner','Ow ner']){
   const reserved=roleIntent('role.create',null,{label,rules:[]},currentRoles.revision);
   assert.equal(JSON.parse((await realBoundary.handle(req('role/preview','POST',JSON.stringify(reserved)))).body).status,'INVALID');
  }
  const custom=roleIntent('role.create',null,{label:'My own role',rules:[scopeRule]},currentRoles.revision);
  strongMethod='totp';assert.equal((await realBoundary.handle(req('role/preview','POST',JSON.stringify(custom)))).status,403);
  strongMethod='passkey';
  const customPreview=JSON.parse((await realBoundary.handle(req('role/preview','POST',JSON.stringify(custom)))).body);
  assert.equal(customPreview.status,'PREVIEW');
  assert.equal(JSON.parse((await realBoundary.handle(req('role/confirm','POST',JSON.stringify({previewId:customPreview.previewId,changeId:randomUUID(),confirmed:true})))).body).status,'COMMITTED');
  const customRoles=JSON.parse((await realBoundary.handle(req('roles'))).body);
  const activeRole=customRoles.document.roles.filter(x=>x.active)[0];assert.equal(activeRole.label,'My own role');
  assert.equal(JSON.parse((await realBoundary.handle(req('role/preview','POST',JSON.stringify(roleIntent('role.update',activeRole.id,{label:'O-w-n-e-r',rules:[scopeRule]},customRoles.revision))))).body).status,'INVALID');
  await assert.rejects(cp.query('DELETE FROM hc_pin_admin.role_publications'));
  await assert.rejects(cp.query('DELETE FROM hc_pin_admin.device_audit'));await assert.rejects(cp.query("UPDATE hc_pin_admin.device_audit SET reason='changed'"));
 }finally{await cp?.end();await ap?.end();await sp?.end();await dba.end()}
});
