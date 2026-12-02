import test from 'node:test';
import assert from 'node:assert/strict';
import {startDevelopmentPinFixture} from './development-pin-fixture.mjs';
import {createHcInstoreTimeclockClient} from '../../.security-source/services/security/hcInstoreTimeclockClient.mjs';
const createIdentityClient=createHcInstoreTimeclockClient;
test('explicit test environment only',async()=>{assert.equal(await startDevelopmentPinFixture(),null);assert.equal(await startDevelopmentPinFixture({enabled:true,environment:'production',createIdentityClient}),null);await assert.rejects(startDevelopmentPinFixture({enabled:true,environment:'test'}),/Security identity client/);});
test('real Timeclock mTLS transport, fictional identities and bounded PIN retries',async t=>{
 let now=1000000;
 const f=await startDevelopmentPinFixture({enabled:true,environment:'test',createIdentityClient,now:()=>now});
 try{
  assert.equal(f.profiles.length,5);assert.equal(new Set(f.profiles.filter(p=>p.hasPin).map(p=>f.fixturePin(p.employeeId))).size,4);assert.equal(f.fixturePin('91005'),null);assert.ok(f.profiles.every(p=>!Object.hasOwn(p,'pin')&&!Object.hasOwn(p,'permissions')));
  await t.test('three distinct active profiles verified through actual encrypted client',async()=>{for(const id of ['91001','91002','91003'])assert.deepEqual(await f.identity.verifyPin(id,f.fixturePin(id)),{status:'VERIFIED',employee:{id,active:true,employeeNumber:null}});assert.equal(f.metrics().pinReads,3);});
  await t.test('inactive and missing PIN denied; status remains distinct',async()=>{assert.equal((await f.identity.verifyPin('91004',f.fixturePin('91004'))).status,'NOT_VERIFIED');assert.equal((await f.identity.checkActive('91004')).status,'INACTIVE');assert.equal((await f.identity.verifyPin('91005','0000')).status,'NOT_VERIFIED');assert.equal((await f.identity.checkActive('91005')).status,'VERIFIED');});
  await t.test('wrong employee PIN and quota enforced, recovery after fixture window',async()=>{const id='91001',wrong=f.fixturePin('91002'),pin=f.fixturePin(id);for(let i=0;i<4;i++)assert.equal((await f.identity.verifyPin(id,wrong)).status,'NOT_VERIFIED');const before=f.metrics();assert.equal((await f.identity.verifyPin(id,pin)).status,'NOT_VERIFIED');assert.equal(f.metrics().pinReads,before.pinReads);assert.equal(f.metrics().limiterWrites,before.limiterWrites+1);now+=900000;assert.equal((await f.identity.verifyPin(id,pin)).status,'VERIFIED');});
  await t.test('unenrolled ID denied without database call',async()=>{const before=f.metrics();assert.equal((await f.identity.verifyPin('91006','0000')).status,'NOT_VERIFIED');assert.deepEqual(f.metrics(),before);});
 }finally{await f.close();}
 assert.equal(f.fixturePin('91001'),null);assert.equal((await f.identity.verifyPin('91001','0000')).status,'UNAVAILABLE');await f.close();
});
