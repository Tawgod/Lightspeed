import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewIdentityRuntimeRole} from './identity-runtime-review.mjs';
const base={identity:true,tls:true,role:true,resolution:true,minimum:true,noBroadTable:true,noExtraColumn:true,noSchemaCreate:true,noSequence:true};
const extra={identity:true,login:true,searchPath:true,noCallableUserRoutine:true,noForeignSchemaOwnership:true};
const options=(baseRow=base,extraRow=extra)=>{
  const queries=[]; const phases=[];
  const client={async query(q){queries.push(q);return {rowCount:1,rows:[queries.length===1?baseRow:extraRow]};}};
  return {queries,phases,args:{client,expectedRole:'hc_timeclock_identity_dev',expectedDatabase:'fictional_db',verifyConnection:async({client:c,phase})=>{assert.equal(c,client);phases.push(phase);return true;}}};
};
test('review uses same supplied client and parameters, only sanitized booleans',async()=>{
  const x=options();const r=await reviewIdentityRuntimeRole(x.args);
  assert.equal(r.status,'ready');assert.deepEqual(x.phases,['before-review','before-confirm']);
  assert.equal(x.queries.length,2);assert.deepEqual(x.queries[1].values,['hc_timeclock_identity_dev','fictional_db','public']);
  assert.match(x.queries[1].text,/has_function_privilege/);assert.match(x.queries[1].text,/current_schemas/);
  assert.deepEqual(r.checks,extra);assert.deepEqual(r.base,base);
});
test('PUBLIC callable routine, role login, schema ownership and path drift block',async()=>{
  for (const field of ['noCallableUserRoutine','login','searchPath','noForeignSchemaOwnership','identity']){
    const x=options(base,{...extra,[field]:false});assert.equal((await reviewIdentityRuntimeRole(x.args)).status,'blocked');
  }
});
test('base role or TLS denial stays denied',async()=>{
  for(const field of ['tls','role','minimum']){const x=options({...base,[field]:false});assert.equal((await reviewIdentityRuntimeRole(x.args)).status,'blocked');}
});
test('connection withdrawal denies without initial query or confirmation',async()=>{
  const x=options();x.args.verifyConnection=async()=>false;assert.deepEqual(await reviewIdentityRuntimeRole(x.args),{status:'unavailable'});assert.equal(x.queries.length,0);
  const y=options();y.args.verifyConnection=async({phase})=>phase==='before-review';assert.deepEqual(await reviewIdentityRuntimeRole(y.args),{status:'unavailable'});assert.equal(y.queries.length,2);
});
test('malformed results, unexpected fields and unsafe schema denied',async()=>{
  for(const row of [{...extra,private:'fictional'}, {...extra,login:'true'},null]){const x=options(base,row);assert.deepEqual(await reviewIdentityRuntimeRole(x.args),{status:'unavailable'});}
  const x=options();x.args.employeeSchema='pg_catalog';assert.equal((await reviewIdentityRuntimeRole(x.args)).status,'unavailable');assert.equal(x.queries.length,0);
});
