import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {reviewIdentityRuntimeRole} from './identity-runtime-review.mjs';

test('CR-03 actual disposable PG catalog: callable PUBLIC routine and search path drift',async()=>{
 const u=new URL(process.env.HC_TEST_DATABASE_URL);
 if(!['postgres:','postgresql:'].includes(u.protocol)||!['localhost','127.0.0.1'].includes(u.hostname)||u.username!=='hc_test'||u.pathname!=='/hc_test'||u.search||u.hash)throw Error('Explicit disposable hc_test required');
 const {default:pg}=await import('pg');const admin=new pg.Pool({connectionString:u.href,max:1});
 const suffix=randomUUID().replaceAll('-',''),role='tc_identity_'+suffix,schema='tc_review_'+suffix,password=randomBytes(24).toString('hex');
 let identity,client,createdRole=false,createdSchema=false,createdLimits=false;
 try{
  assert.equal((await admin.query("SELECT 1 FROM pg_namespace WHERE nspname='hc_security_identity'")).rowCount,0);
  await admin.query("CREATE ROLE "+role+" LOGIN PASSWORD '"+password+"'");createdRole=true;
  await admin.query('CREATE SCHEMA '+schema);createdSchema=true;
  await admin.query('CREATE SCHEMA hc_security_identity');createdLimits=true;
  await admin.query('CREATE TABLE '+schema+'.employees(id bigint PRIMARY KEY,active boolean,pin_hash text); CREATE TABLE hc_security_identity.limits(scope_key text PRIMARY KEY,count int,window_start timestamptz)');
  // Local ephemeral CI DB only. No actual shared privilege changes.
  await admin.query('REVOKE TEMP,CREATE ON DATABASE hc_test FROM PUBLIC; REVOKE CREATE ON SCHEMA public FROM PUBLIC');
  await admin.query('GRANT USAGE ON SCHEMA '+schema+',hc_security_identity TO '+role);
  await admin.query('GRANT SELECT(id,active,pin_hash) ON '+schema+'.employees TO '+role);
  await admin.query('GRANT SELECT(scope_key,count,window_start),INSERT(scope_key,count,window_start),UPDATE(count,window_start) ON hc_security_identity.limits TO '+role);
  const url=new URL(u);url.username=role;url.password=password;
  identity=new pg.Pool({connectionString:url.href,max:1,options:'-c search_path='+schema});client=await identity.connect();
  const input={client,expectedRole:role,expectedDatabase:'hc_test',employeeSchema:schema,verifyConnection:async({client:c})=>c===client};
  const first=await reviewIdentityRuntimeRole(input);
  assert.equal(first.status,'blocked');assert.equal(first.base.tls,false);
  assert.deepEqual(first.checks,{identity:true,login:true,searchPath:true,noCallableUserRoutine:true,noForeignSchemaOwnership:true});
  await admin.query("CREATE FUNCTION "+schema+".probe() RETURNS int LANGUAGE sql AS 'SELECT 1'");
  const callable=await reviewIdentityRuntimeRole(input);
  assert.equal(callable.status,'blocked');assert.equal(callable.checks.noCallableUserRoutine,false);
  await admin.query('REVOKE EXECUTE ON FUNCTION '+schema+'.probe() FROM PUBLIC');
  assert.equal((await reviewIdentityRuntimeRole(input)).checks.noCallableUserRoutine,true);
  await client.query('SET search_path TO '+schema+',public');
  assert.equal((await reviewIdentityRuntimeRole(input)).checks.searchPath,false);
  await client.query('SET search_path TO '+schema);
  assert.equal((await reviewIdentityRuntimeRole(input)).checks.searchPath,true);
 }finally{
  client?.release();await identity?.end();
  if(createdLimits)await admin.query('DROP SCHEMA hc_security_identity CASCADE');
  if(createdSchema)await admin.query('DROP SCHEMA '+schema+' CASCADE');
  if(createdRole){await admin.query('DROP OWNED BY '+role);await admin.query('DROP ROLE '+role);}
  await admin.end();
 }
});
