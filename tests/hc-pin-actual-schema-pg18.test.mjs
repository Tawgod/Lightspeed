// Native PG18 migration and same existing engine verification. Never points at a
// Railway host or actual employee. Operational acceptance remains actual PIN.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import pg from 'pg';
import {sessionRoleCatalogSql,fingerprintHcSessionRoleCatalog,verifyHcSessionRuntimeRole} from '../services/security/hcSessionRuntimeRole.mjs';
import {createHcOperationalSessionPgRuntime} from '../services/security/hcContinuousSessionPg.mjs';
import {createHcPinAuthorityDispatcher} from '../services/security/hcPinAuthorityHandler.mjs';
import {createHcOwnerLocalPinSession} from '../services/security/hcOwnerLocalPinSession.mjs';
import {createHcPinAdmissionPg} from '../services/security/hcPinAdmissionPg.mjs';
const deployment={projectId:'120de974-f2e8-46be-9a00-8eb8b1be4cc4',environmentId:'8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c',serviceId:'8ef9adc0-2a4d-46c0-92cf-ba54834e33b5'};
const tenant='hobby-corner',audience='hc-tools';
test('actual disposable PG18 additive schema, least privilege, replay, shared session and policy',async()=>{
 const u=new URL(process.env.HC_PIN_TEST_DATABASE_URL??'http://invalid');
 if(process.env.GITHUB_ACTIONS!=='true'||u.protocol!=='postgres:'||u.hostname!=='localhost'||u.username!=='hc_test'||u.pathname!=='/hc_owner_stage_test'||u.search||u.hash)throw Error('Disposable CI PG18 only');
 const dba=new pg.Pool({connectionString:u.href}),password='disposable_ci_pin_only';let sp,ap;
 try{
  // These PUBLIC revokes apply ONLY to disposable database, not actual migration.
  await dba.query('REVOKE ALL ON DATABASE hc_owner_stage_test FROM PUBLIC; REVOKE ALL ON SCHEMA public FROM PUBLIC');
  await dba.query(readFileSync(new URL('../services/security/migrations/hc-pin-existing-secure-pg18-review.sql',import.meta.url),'utf8'));
  await dba.query("ALTER ROLE hc_pin_session_runtime LOGIN PASSWORD '"+password+"'; ALTER ROLE hc_pin_admission_runtime LOGIN PASSWORD '"+password+"'");
  const mk=role=>{const a=new URL(u);a.username=role;a.password=password;return new pg.Pool({connectionString:a.href,max:4})};
  sp=mk('hc_pin_session_runtime');ap=mk('hc_pin_admission_runtime');
  const get=async(pool,schema)=>(await pool.query(sessionRoleCatalogSql,[schema])).rows[0].catalog;
  const catalog=await get(sp,'hc_pin_session'),review={database:'hc_owner_stage_test',role:'hc_pin_session_runtime',schema:'hc_pin_session',catalogDigest:fingerprintHcSessionRoleCatalog(catalog),tenant,lockProtocol:'hc.secure.session/1'};
  const client=await sp.connect();try{assert.equal(await verifyHcSessionRuntimeRole({enabled:true,environment:'test',deployment,client,review}),true)}finally{client.release()}
  const ac=await get(ap,'hc_pin_admission');assert.equal(ac.foreignAccess,false);assert.equal(ac.userRoutineAccess,false);assert.equal(ac.privileged,false);assert.equal(ac.databaseTemp,false);
  const gen='tc1-'+'a'.repeat(64),policy={revision:'p1',tools:[],operations:[],policy:{toolPolicies:{}}},scope={tenant,environment:'test',site:'store',device:'pc',audience,generation:'g1'};
  await dba.query("INSERT INTO hc_pin_session.settings VALUES($1,1,900000)",[tenant]);
  await dba.query("INSERT INTO hc_pin_session.state(tenant,employee,version,status,generation,policy) VALUES($1,'42',1,'ACTIVE',$2,$3)",[tenant,gen,policy]);
  await dba.query("INSERT INTO hc_pin_admission.devices VALUES($1,$2,'store','pc','g1',true,$3)",[tenant,'b'.repeat(64),Date.now()+60000]);
  await dba.query("INSERT INTO hc_pin_admission.links VALUES($1,'hc-web-secure','v1',true)",[tenant]);
  const admission=createHcPinAdmissionPg({deployment,pool:ap,verifyConnection:async c=>(await c.query('SELECT current_user AS role')).rows[0].role==='hc_pin_admission_runtime',tenant,audience});
  assert.equal(await admission.preflight(),true);assert.equal(await admission.verifyLink('hc-web-secure','v1'),true);assert.equal((await admission.readEnrollment('b'.repeat(64))).device,'pc');
  const nonce={linkId:'hc-web-secure',requestId:'c'.repeat(32),expiresAt:Date.now()+10000};
  const votes=await Promise.all(Array.from({length:6},()=>admission.consumeReplay(nonce)));assert.equal(votes.filter(Boolean).length,1);
  await assert.rejects(ap.query("UPDATE hc_pin_admission.devices SET active=false"));
  await assert.rejects(sp.query("UPDATE hc_pin_session.state SET status='INACTIVE'"));
  const session=createHcOperationalSessionPgRuntime({enabled:true,environment:'test',deployment,tenant,pool:sp,review,verifyTransport:async c=>(await c.query('SELECT current_user AS role')).rows[0].role==='hc_pin_session_runtime',verifyControlPlane:async()=>true,isCurrent:()=>admission.verifyLink('hc-web-secure','v1')});
  assert.equal(await session.preflight(),true);const state=await session.continuousSession.readState({employeeId:'42',scope});assert.equal(state.employmentGeneration,gen);
  const now=Date.now(),key='d'.repeat(64),record={key,employeeId:'42',scope,employmentGeneration:gen,permissionSnapshot:policy,createdAt:now,lastActivityAt:now,idleUntil:now+900000,expiresAt:now+28800000,revision:0,revoked:false};
  assert.equal(await session.store.insert(record),true);assert.deepEqual((await session.store.readCurrent(key,scope)).record,record);
  assert.equal(await session.store.revoke(key),true);assert.equal((await session.store.get(key)).revoked,true);
  await assert.rejects(sp.query("UPDATE hc_pin_session.sessions SET revoked=false,revision=revision+1"));
  // Exercise the composite operation with the real restricted PG session,
  // admission and replay ports, synthetic identity only.
  const employee={id:'42',canLookup:true,employmentGeneration:gen};
  let pinCalls=0;
  const runtime=createHcOwnerLocalPinSession({tenant,audience,resolveLoginBucket:admission.resolveLoginBucket,authenticatePin:async pin=>{pinCalls++;return pin==='0123'?{status:'VERIFIED',employee}:{status:'NOT_VERIFIED'}},authority:{isCurrent:()=>admission.verifyLink('hc-web-secure','v1'),verifyCaller:async()=>true,legacyIdentity:{authorize:async()=>employee},admitLogin:async()=>true,store:session.store,continuousSession:session.continuousSession}});
  const base='/HobbyCorner/private/session',req=(method,path,body='',cookie='')=>({scope,deadline:Date.now()+7000,method,path,body,cookie});
  const login=await runtime.browser(req('POST',base+'/login','{"pin":"0123"}'));assert.equal(login.status,200);assert.equal(JSON.parse(login.body).session.employeeId,'42');assert.equal(pinCalls,1);
  const cookie=login.cookie.split(';')[0];assert.equal((await runtime.browser(req('GET',base,'',cookie))).status,200);
  assert.equal((await runtime.browser(req('POST',base+'/logout','',cookie))).status,200);
  assert.equal((await runtime.browser(req('GET',base,'',cookie))).status,401);
  // Bound owner operation with real durable gateway replay reservation and
  // measured-like remote identity delays, without actual employee credentials.
  const delay=ms=>new Promise(r=>setTimeout(r,ms));let identityChecks=0;
  const authorize=async()=>{identityChecks++;await delay(600);return employee};
  const matches=async state=>{if(!state||state.status!=='ACTIVE')return state;const a=await authorize();return a.employmentGeneration===state.employmentGeneration?state:{...state,status:'INACTIVE'}};
  const continuousSession={...session.continuousSession,async readState(x){return matches(await session.continuousSession.readState(x))}};
  const store={...session.store,async readCurrent(k,s){const v=await session.store.readCurrent(k,s);return {...v,state:await matches(v.state)}}};
  const authority={ownerLocalBrowser:true,preflight:session.preflight,isCurrent:()=>admission.verifyLink('hc-web-secure','v1'),verifyCaller:async()=>true,readEnrollment:admission.readEnrollment,consumeNonce:admission.consumeNonce,admitLogin:async x=>(await continuousSession.readState(x)).status==='ACTIVE',legacyIdentity:{reserveAndVerifyPin:async pin=>{await delay(1100);return pin==='0123'?{status:'VERIFIED',employee}:{status:'NOT_VERIFIED'}},authorize},store,continuousSession};
  const dispatcher=createHcPinAuthorityDispatcher({enabled:true,deployment,tenant,audience,authority,resolveLoginBucket:admission.resolveLoginBucket,ownerLocalBrowser:true});
  const make=(method,path,body='',cookie='',nonce='e'.repeat(32))=>({proof:{method,path,fingerprint:'b'.repeat(64),site:'store',device:'pc',generation:'g1',issuedAt:Date.now(),nonce},body,cookie});
  const invoke=x=>dispatcher.dispatch({operation:'browserSessionBound',body:{args:[x]}});
  const attempt=make('POST',base+'/login','{"pin":"0123"}');
  const started=Date.now(),bound=await invoke(attempt);assert.equal(bound.status,200);assert.ok(Date.now()-started<6500);
  console.log('HC_BOUND_FIXTURE '+JSON.stringify({elapsedMs:Date.now()-started,identityChecks}));
  assert.equal((await invoke(attempt)).status,403);
  const boundCookie=bound.cookie.split(';')[0];
  assert.equal((await invoke(make('GET',base,'',boundCookie,'f'.repeat(32)))).status,200);
  assert.equal((await invoke(make('POST',base+'/logout','',boundCookie,'1'.repeat(32)))).status,200);
  // Real restricted session role with a narrowly assigned synthetic tool
  // policy. Control changes are disposable DBA fixtures, never runtime writes.
  const op='catalog.product.read',p2={revision:'p2',tools:['products'],operations:[op],policy:{toolPolicies:{products:{operations:[op],policy:{target:'P'}}}}};
  await dba.query("UPDATE hc_pin_session.state SET version=version+1,policy=$2 WHERE tenant=$1 AND employee='42'",[tenant,p2]);
  const auth=await runtime.invoke('login',scope,Date.now()+7000,{pin:'0123'});assert.equal(auth.status,'AUTHENTICATED');
  let reads=0;
  const tool=runtime.createReadConsumer([{id:'product-read',tool:'products',operation:op,decode:x=>x?.id==='P'?{id:'P'}:null,authorize:async(ctx,p)=>({context:ctx,allowed:p.policy.target===ctx.target.id,scope:{fields:['productId','name']}}),read:async()=>{reads++;return {productId:'P',name:'Synthetic',hidden:'never disclose'}},project:async(_c,_s,v)=>({productId:v.productId,name:v.name})}]);
  const request=()=>({scope,deadline:Date.now()+7000,token:auth.token,routeId:'product-read',input:{id:'P'}});
  assert.deepEqual(await tool.execute(request()),{status:'AUTHORIZED',data:{productId:'P',name:'Synthetic'}});
  await dba.query("UPDATE hc_pin_session.state SET version=version+1,policy=$2 WHERE tenant=$1 AND employee='42'",[tenant,{...p2,revision:'p3',tools:[],operations:[],policy:{toolPolicies:{}}}]);
  assert.equal((await tool.execute(request())).status,'SESSION_REQUIRED');assert.equal(reads,1);
  await dba.query("UPDATE hc_pin_admission.devices SET active=false WHERE tenant=$1",[tenant]);
  assert.equal((await invoke(make('GET',base,'','','2'.repeat(32)))).status,403);assert.equal(await admission.readEnrollment('b'.repeat(64)),null);
  await dba.query("UPDATE hc_pin_admission.links SET active=false WHERE tenant=$1",[tenant]);assert.equal(await session.preflight(),false);
 }finally{await sp?.end();await ap?.end();await dba.end()}
});
