import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {X509Certificate} from 'node:crypto';
import {startAdmittedIdentityLoopback} from './admitted-identity-loopback.mjs';
import {createHcInstoreTimeclockClient} from '../../../.session-security-source/services/security/hcInstoreTimeclockClient.mjs';

test('admitted owner loopback fails closed before opening pool or listener; existing mTLS and readiness withdrawal',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'tc-admitted-'));
 try{
  const openssl=(...args)=>execFileSync('openssl',args,{cwd:dir,stdio:'ignore'});
  openssl('req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=Fixture CA','-keyout','ca.key','-out','ca.pem');
  for(const n of ['server','client']){
   openssl('req','-newkey','rsa:2048','-nodes','-subj','/CN='+n,'-keyout',n+'.key','-out',n+'.csr',...(n==='server'?['-addext','subjectAltName=IP:127.0.0.1']:[]));
   openssl('x509','-req','-in',n+'.csr','-CA','ca.pem','-CAkey','ca.key','-CAcreateserial','-days','1','-copy_extensions','copy','-out',n+'.pem');
  }
  const read=n=>readFileSync(join(dir,n),'utf8'),ca=read('ca.pem'),credential='s'.repeat(32),audience='test-fixture';
  const environment={HC_SECURE_IDENTITY_ENABLED:'true',DATABASE_URL:'postgresql://attendance:unused@fixture.invalid/hc_test',HC_SECURE_IDENTITY_DATABASE_URL:'postgresql://identity:unused@fixture.invalid/hc_test',HC_SECURE_IDENTITY_DATABASE_CA:ca,HC_SECURE_IDENTITY_EMPLOYEE_IDS:'["42"]',HC_SECURE_IDENTITY_SERVICE_SECRET:credential,HC_SECURE_IDENTITY_THROTTLE_SECRET:'t'.repeat(32),HC_SECURE_IDENTITY_AUDIENCE:audience};
  let pools=0,ends=0,queries=0,drift=false,denyPhase=null,connection=true;
  const pool=()=>({async query({text,values}){
   queries++;
   if(text.includes('WITH targets AS'))return {rowCount:1,rows:[{identity:true,tls:true,role:true,resolution:true,minimum:true,noBroadTable:true,noExtraColumn:!drift,noSchemaCreate:true,noSequence:true}]};
   if(text.startsWith('INSERT INTO hc_security_identity.limits'))return {rowCount:1,rows:[{admitted:true}]};
   assert.equal(values[0],'42');return {rowCount:1,rows:[{id:'42',active:true}]};
  },async end(){ends++;}});
  const options={enabled:true,environmentKind:'test',environment,createPool:()=>{pools++;return pool();},pinHash:p=>'fixture:'+p,tls:{ca,cert:read('server.pem'),key:read('server.key')},peerFingerprint:new X509Certificate(read('client.pem')).fingerprint256,expectedRole:'identity',expectedDatabase:'hc_test',verifyCommissioning:({phase})=>phase!==denyPhase,verifyConnection:()=>connection};
  await t.test('disabled/non-test and withdrawn startup do not create pool',async()=>{
   assert.equal(await startAdmittedIdentityLoopback({...options,enabled:false}),null);assert.equal(await startAdmittedIdentityLoopback({...options,environmentKind:'production'}),null);
   denyPhase='before-pool';await assert.rejects(startAdmittedIdentityLoopback(options));assert.equal(pools,0);denyPhase=null;
  });
  await t.test('role drift and connection withdrawal close restricted pool without opening listener',async()=>{
   drift=true;await assert.rejects(startAdmittedIdentityLoopback(options));assert.equal(ends,1);drift=false;
   connection=false;const before=queries;await assert.rejects(startAdmittedIdentityLoopback(options));assert.equal(queries,before);assert.equal(ends,2);connection=true;
  });
  await t.test('withdrawal after opening listener cleans up exactly once',async()=>{
   denyPhase='after-listen';await assert.rejects(startAdmittedIdentityLoopback(options));assert.equal(ends,3);denyPhase=null;
  });
  await t.test('existing encrypted listener works; readiness detects drift, closes, no second pool',async()=>{
   const runtime=await startAdmittedIdentityLoopback(options);
   try{
    const client=createHcInstoreTimeclockClient({enabled:true,origin:runtime.origin,ca,cert:read('client.pem'),key:read('client.key'),credential,audience});
    assert.equal((await client.verifyPin('42','1234')).status,'VERIFIED');assert.equal(await runtime.verifyReady(),true);assert.equal(pools,4);
    drift=true;assert.equal(await runtime.verifyReady(),false);assert.equal(await runtime.verifyReady(),false);assert.equal((await client.checkActive('42')).status,'UNAVAILABLE');
   }finally{await runtime.close();}assert.equal(ends,4);
  });
 }finally{rmSync(dir,{recursive:true,force:true});}
});
