// Native actual listener/provider/HTTP and exact Security client. Fictional database only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {X509Certificate} from 'node:crypto';
import {startIdentityLoopback} from './identity-loopback.mjs';
import {createHcInstoreTimeclockClient} from '../../.security-source/services/security/hcInstoreTimeclockClient.mjs';

test('reciprocal definitive inactive and unavailable outcomes over actual mTLS',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'tc-outcome-'));
 const openssl=(...args)=>execFileSync('openssl',args,{cwd:dir,stdio:'ignore'});
 let listener;
 try{
  openssl('req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=Fixture CA','-keyout','ca.key','-out','ca.pem');
  for(const name of ['server','client','other']){
   openssl('req','-newkey','rsa:2048','-nodes','-subj','/CN='+name,'-keyout',name+'.key','-out',name+'.csr',...(name==='server'?['-addext','subjectAltName=IP:127.0.0.1']:[]));
   openssl('x509','-req','-in',name+'.csr','-CA','ca.pem','-CAkey','ca.key','-CAcreateserial','-days','1','-copy_extensions','copy','-out',name+'.pem');
  }
  const read=name=>readFileSync(join(dir,name),'utf8'),ca=read('ca.pem'),credential='s'.repeat(32),audience='fictional-test';
  const environment={HC_SECURE_IDENTITY_ENABLED:'true',DATABASE_URL:'postgresql://attendance:fictional@db.invalid/timeclock',HC_SECURE_IDENTITY_DATABASE_URL:'postgresql://identity:fictional@db.invalid/timeclock',HC_SECURE_IDENTITY_DATABASE_CA:ca,HC_SECURE_IDENTITY_EMPLOYEE_IDS:'["42","43"]',HC_SECURE_IDENTITY_SERVICE_SECRET:credential,HC_SECURE_IDENTITY_THROTTLE_SECRET:'t'.repeat(32),HC_SECURE_IDENTITY_AUDIENCE:audience};
  let mode='active',reads=0,limits=0;
  const pool={async query({text,values}){
   if(text.startsWith('INSERT INTO hc_security_identity.limits')){limits++;assert.ok([5,120].includes(values[1]));return {rowCount:1,rows:[{admitted:mode!=='limited'}]};}
   reads++;assert.equal(values[0],'42');if(mode==='dbError')throw Error('fixture DB failure');
   if(values.length===2){assert.match(text,/active IS TRUE AND pin_hash=\$2$/);return mode==='active'&&values[1]==='fixture:1234'?{rowCount:1,rows:[{id:'42',active:true}]}:{rowCount:0,rows:[]};}
   assert.equal(text,'SELECT id::text AS id,active FROM employees WHERE id=$1::bigint');
   if(mode==='missing')return {rowCount:0,rows:[]};
   if(mode==='malformed')return {rowCount:1,rows:[{id:'42',active:null}]};
   if(mode==='mismatch')return {rowCount:1,rows:[{id:'43',active:false}]};
   return {rowCount:1,rows:[{id:'42',active:mode==='active'}]};
  },async end(){}};
  listener=await startIdentityLoopback({environment,createPool:()=>pool,pinHash:p=>'fixture:'+p,tls:{ca,key:read('server.key'),cert:read('server.pem')},peerFingerprint:new X509Certificate(read('client.pem')).fingerprint256});
  const client=(name='client',overrides={})=>createHcInstoreTimeclockClient({enabled:true,origin:listener.origin,ca,cert:read(name+'.pem'),key:read(name+'.key'),credential,audience,...overrides});
  const identity=client();
  await t.test('active PIN and status verify; wrong PIN remains generic',async()=>{assert.equal((await identity.verifyPin('42','1234')).status,'VERIFIED');assert.equal((await identity.checkActive('42')).status,'VERIFIED');assert.equal((await identity.verifyPin('42','9999')).status,'NOT_VERIFIED');});
  await t.test('only exact inactive employee yields definitive INACTIVE; PIN never reveals it',async()=>{mode='inactive';assert.deepEqual(await identity.checkActive('42'),{status:'INACTIVE'});assert.equal((await identity.verifyPin('42','1234')).status,'NOT_VERIFIED');mode='active';assert.equal((await identity.checkActive('42')).status,'VERIFIED');});
  await t.test('DB exception, missing and malformed rows, wrong identity and quota are unavailable',async()=>{for(const m of ['dbError','missing','malformed','mismatch','limited']){mode=m;assert.deepEqual(await identity.checkActive('42'),{status:'UNAVAILABLE'},m);}mode='active';assert.equal((await identity.checkActive('42')).status,'VERIFIED');});
  await t.test('unauthorized service, wrong peer and unenrolled employee never query DB',async()=>{const before=[reads,limits];assert.equal((await client('other').checkActive('42')).status,'UNAVAILABLE');assert.equal((await client('client',{credential:'x'.repeat(32)}).checkActive('42')).status,'UNAVAILABLE');assert.equal((await identity.checkActive('44')).status,'UNAVAILABLE');assert.deepEqual([reads,limits],before);});
  await t.test('concurrent definitive reads remain correctly classified',async()=>{mode='inactive';assert.deepEqual((await Promise.all([identity.checkActive('42'),identity.checkActive('42')])).map(r=>r.status),['INACTIVE','INACTIVE']);mode='active';assert.equal((await identity.checkActive('42')).status,'VERIFIED');});
  await t.test('closed transport is unavailable',async()=>{await listener.close();assert.equal((await identity.checkActive('42')).status,'UNAVAILABLE');});
 }finally{try{await listener?.close();}finally{rmSync(dir,{recursive:true,force:true});}}
});
