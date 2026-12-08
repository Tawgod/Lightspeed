import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {buildContinuityInsert,buildContinuityReadback} from '../scripts/hc-device-continuity-local.mjs';

test('continuity plan rejects malformed or reused identity before any SQL',()=>{
 const p={oldDevice:'StoreFixture',newDevice:'FixtureReplacement',oldExpiry:Date.now()+86400000,generation:'g-'+'a'.repeat(32),fingerprint:'b'.repeat(64)};
 for(const q of [{...p,newDevice:p.oldDevice},{...p,oldDevice:"' OR true"},{...p,oldExpiry:Infinity},{...p,fingerprint:'bad'},{...p,generation:'bad'}]){
  assert.throws(()=>buildContinuityInsert(q),/INVALID_REVIEWED_DEVICE_PLAN/);
  assert.throws(()=>buildContinuityReadback(q),/INVALID_REVIEWED_DEVICE_PLAN/);
 }
 const sql=buildContinuityInsert(p);
 assert.match(sql,/SET LOCAL ROLE hc_pin_control/);
 assert.match(sql,/pg_advisory_xact_lock/);
 assert.match(sql,/to_regnamespace\('hc_pin_admin'\) IS NOT NULL/);
 assert.doesNotMatch(sql,/\b(?:UPDATE|DELETE|ALTER|CREATE|DROP|GRANT|TRUNCATE)\b/i);
 assert.match(buildContinuityReadback(p),/BEGIN READ ONLY/);
});

test('disposable PG18 actual control-role re-enrollment preserves old device, rejects stale and duplicate attempts, verifies exact result',()=>{
 const u=new URL(process.env.HC_PIN_TEST_DATABASE_URL??'http://invalid');
 if(process.env.GITHUB_ACTIONS!=='true'||u.protocol!=='postgres:'||u.hostname!=='localhost'||u.username!=='hc_test'||u.pathname!=='/hc_owner_stage_test'||u.search||u.hash)throw Error('Disposable CI PG18 only');
 function sql(s,ok=true){
  const p=spawnSync('psql',['-X','-qAt','-v','ON_ERROR_STOP=1','-d',u.href],{input:s,encoding:'utf8',timeout:20000,maxBuffer:1024*1024});
  assert.equal(!!p.error,false);
  if(ok)assert.equal(p.status,0,p.stderr);
  else assert.notEqual(p.status,0);
  return p.stdout.trim();
 }
 sql('REVOKE ALL ON DATABASE hc_owner_stage_test FROM PUBLIC; REVOKE ALL ON SCHEMA public FROM PUBLIC;');
 sql(readFileSync(new URL('../services/security/migrations/hc-pin-existing-secure-pg18-review.sql',import.meta.url),'utf8'));
 const oldExpiry=Date.now()+2*86400000,p={oldDevice:'StoreFixture',newDevice:'FixtureReplacement',oldExpiry,generation:'g-'+'a'.repeat(32),fingerprint:'b'.repeat(64)};
 const old='c'.repeat(64);
 sql("INSERT INTO hc_pin_admission.devices VALUES('hobby-corner','"+old+"','store','StoreFixture','fixture-old',true,"+oldExpiry+");");
 const oldQuery="SELECT row_to_json(d)::text FROM hc_pin_admission.devices d WHERE device='StoreFixture';";
 const before=sql(oldQuery);
 const roleQuery="SELECT rolname||':'||rolcanlogin||':'||rolsuper||':'||rolcreaterole||':'||rolbypassrls FROM pg_roles WHERE rolname IN ('hc_pin_control','hc_pin_session_runtime','hc_pin_admission_runtime') ORDER BY rolname;";
 const roles=sql(roleQuery);
 assert.equal(sql(buildContinuityReadback(p)),'');
 sql(buildContinuityInsert({...p,oldExpiry:oldExpiry+1}),false);
 assert.equal(sql("SELECT count(*) FROM hc_pin_admission.devices;"),'1');
 const result=sql(buildContinuityInsert(p));
 assert.match(result,/HC_DEVICE_CONTINUITY:COMMITTED/);
 const read=sql(buildContinuityReadback(p));
 const expires=Number(read.match(/HC_DEVICE_CONTINUITY_READBACK:(\d+)/)?.[1]);
 assert.ok(expires>Date.now()+604000000&&expires<=Date.now()+604800000);
 assert.equal(sql(oldQuery),before);
 assert.equal(sql(roleQuery),roles);
 assert.equal(sql("SELECT count(*) FROM hc_pin_admission.devices;"),'2');
 assert.equal(sql(buildContinuityReadback({...p,fingerprint:'d'.repeat(64)})),'');
 sql(buildContinuityInsert(p),false);
 sql(buildContinuityInsert({...p,fingerprint:'d'.repeat(64),generation:'g-'+'d'.repeat(32)}),false);
 assert.equal(sql("SELECT count(*) FROM hc_pin_admission.devices;"),'2');
 const expired=Date.now()-10000;
 sql("INSERT INTO hc_pin_admission.devices VALUES('hobby-corner','"+"e".repeat(64)+"','store','ExpiredFixture','fixture-expired',true,"+expired+");");
 sql(buildContinuityInsert({...p,oldDevice:'ExpiredFixture',oldExpiry:expired,newDevice:'DeniedReplacement',fingerprint:'f'.repeat(64)}),false);
 sql("BEGIN; SET LOCAL ROLE hc_pin_admission_runtime; INSERT INTO hc_pin_admission.devices VALUES('hobby-corner','"+"9".repeat(64)+"','store','DeniedRuntime','fixture-denied',true,"+oldExpiry+"); COMMIT;",false);
 assert.equal(sql("SELECT count(*) FROM hc_pin_session.sessions;"),'0');
 sql("CREATE SCHEMA hc_pin_admin;");
 sql(buildContinuityInsert({...p,newDevice:'SettingsAlreadyExists',fingerprint:'f'.repeat(64)}),false);
 sql(buildContinuityReadback(p),false);
 assert.equal(sql("SELECT count(*) FROM hc_pin_admission.devices;"),'3');
 assert.equal(sql(oldQuery),before);
});
