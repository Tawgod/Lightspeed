import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {inspectRestrictedIdentityRole,verifyRestrictedIdentityAdmission} from './identity-role-preflight.mjs';

test('read-only identity metadata admission denies unavailable, wrong shape and unapproved connection',async()=>{
 const input={expectedRole:'hc_test_identity',expectedDatabase:'hc_test'};
 let queries=0;const pool={query:async q=>{queries++;assert.deepEqual(q.values,['hc_test_identity','hc_test','public']);return {rowCount:1,rows:[{identity:true,tls:true,role:true,resolution:true,minimum:true,noBroadTable:true,noExtraColumn:true,noSchemaCreate:true,noSequence:true}]}}};
 assert.equal(await verifyRestrictedIdentityAdmission({...input,pool,verifyConnection:()=>false}),false);assert.equal(queries,0);
 assert.equal(await verifyRestrictedIdentityAdmission({...input,pool,verifyConnection:({phase})=>phase==='before-role-read'}),false);
 assert.equal(await verifyRestrictedIdentityAdmission({...input,pool,verifyConnection:()=>true}),true);
 assert.deepEqual(await inspectRestrictedIdentityRole({...input,pool:{query:()=>{throw Error('unavailable')}}}),{status:'unavailable'});
 assert.deepEqual(await inspectRestrictedIdentityRole({...input,pool:{query:()=>({rowCount:1,rows:[{identity:true}]})}}),{status:'unavailable'});
});
test('actual disposable PostgreSQL role evidence: minimum columns, denied privilege drift and non-TLS',async()=>{
 const u=new URL(process.env.HC_TEST_DATABASE_URL);
 if(!['postgres:','postgresql:'].includes(u.protocol)||!['localhost','127.0.0.1'].includes(u.hostname)||u.username!=='hc_test'||u.pathname!=='/hc_test'||u.search||u.hash)throw Error('Explicit disposable hc_test required');
 const {default:pg}=await import('pg');const admin=new pg.Pool({connectionString:u.href,max:1});
 const suffix=randomUUID().replaceAll('-',''),role='tc_identity_'+suffix,schema='tc_preflight_'+suffix,password=randomBytes(24).toString('hex');
 let identity,createdRole=false,createdSchema=false,createdLimits=false;
 try{
  // Dedicated disposable job; never replace or drop an existing limits schema.
  const existing=await admin.query("SELECT 1 FROM pg_namespace WHERE nspname='hc_security_identity'");
  assert.equal(existing.rowCount,0);
  await admin.query("CREATE ROLE "+role+" LOGIN PASSWORD '"+password+"'");createdRole=true;
  await admin.query('CREATE SCHEMA '+schema);createdSchema=true;
  await admin.query('CREATE SCHEMA hc_security_identity');createdLimits=true;
  await admin.query('CREATE TABLE '+schema+'.employees(id bigint PRIMARY KEY,active boolean,pin_hash text,name text); CREATE TABLE '+schema+'.attendance(id bigint); CREATE TABLE hc_security_identity.limits(scope_key text PRIMARY KEY,count int,window_start timestamptz)');
  // The database is the ephemeral CI database. Remove inherited TEMP/CREATE access
  // from this fixture only so a truly restricted login can be measured.
  await admin.query('REVOKE TEMP,CREATE ON DATABASE hc_test FROM PUBLIC; REVOKE CREATE ON SCHEMA public FROM PUBLIC');
  await admin.query('GRANT USAGE ON SCHEMA '+schema+',hc_security_identity TO '+role);
  await admin.query('GRANT SELECT(id,active,pin_hash) ON '+schema+'.employees TO '+role);
  await admin.query('GRANT SELECT(scope_key,count,window_start),INSERT(scope_key,count,window_start),UPDATE(count,window_start) ON hc_security_identity.limits TO '+role);
  const url=new URL(u);url.username=role;url.password=password;
  identity=new pg.Pool({connectionString:url.href,max:1,options:'-c search_path='+schema});
  const config={pool:identity,expectedRole:role,expectedDatabase:'hc_test',employeeSchema:schema};
  const result=await inspectRestrictedIdentityRole(config);
  assert.equal(result.status,'blocked');assert.deepEqual(result.checks,{identity:true,tls:false,role:true,resolution:true,minimum:true,noBroadTable:true,noExtraColumn:true,noSchemaCreate:true,noSequence:true});
  assert.equal(await verifyRestrictedIdentityAdmission({...config,verifyConnection:()=>true}),false);
  assert.equal((await inspectRestrictedIdentityRole({...config,expectedRole:'wrong'})).checks.identity,false);
  await admin.query('GRANT SELECT(name) ON '+schema+'.employees TO '+role);
  assert.equal((await inspectRestrictedIdentityRole(config)).checks.noExtraColumn,false);
  await admin.query('REVOKE SELECT(name) ON '+schema+'.employees FROM '+role);
  await admin.query('GRANT SELECT ON '+schema+'.attendance TO '+role);
  const broad=await inspectRestrictedIdentityRole(config);assert.equal(broad.checks.noBroadTable,false);assert.equal(broad.checks.noExtraColumn,false);
  await admin.query('REVOKE SELECT ON '+schema+'.attendance FROM '+role);
  await admin.query('REVOKE UPDATE(count) ON hc_security_identity.limits FROM '+role);
  assert.equal((await inspectRestrictedIdentityRole(config)).checks.minimum,false);
  await admin.query('GRANT UPDATE(count) ON hc_security_identity.limits TO '+role);
  await admin.query('GRANT CREATE ON SCHEMA '+schema+' TO '+role);
  assert.equal((await inspectRestrictedIdentityRole(config)).checks.noSchemaCreate,false);
  await admin.query('REVOKE CREATE ON SCHEMA '+schema+' FROM '+role);
  await admin.query('GRANT TEMP ON DATABASE hc_test TO '+role);
  assert.equal((await inspectRestrictedIdentityRole(config)).checks.role,false);
 }finally{
  await identity?.end();
  if(createdLimits)await admin.query('DROP SCHEMA hc_security_identity CASCADE');
  if(createdSchema)await admin.query('DROP SCHEMA '+schema+' CASCADE');
  if(createdRole){await admin.query('DROP OWNED BY '+role);await admin.query('DROP ROLE '+role);}
  await admin.end();
 }
});
