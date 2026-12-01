// Timeclock integration fixture: exact Security dependency checkout under .security-source.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {X509Certificate,createHash} from 'node:crypto';
import {startIdentityLoopback} from './identity-loopback.mjs';
import {createHcInstoreTimeclockClient} from '../../.security-source/services/security/hcInstoreTimeclockClient.mjs';
import {createHcInstoreSession} from '../../.security-source/services/security/hcInstoreSession.mjs';

test('Timeclock listener to Security session lifecycle with fictional adapters',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'tc-session-'));
  const openssl=(...args)=>execFileSync('openssl',args,{cwd:dir,stdio:'ignore'});
  let listener;
  try {
    openssl('req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=Fixture CA','-keyout','ca.key','-out','ca.pem');
    for(const name of ['server','client']){
      openssl('req','-newkey','rsa:2048','-nodes','-subj','/CN='+name,'-keyout',name+'.key','-out',name+'.csr',...(name==='server'?['-addext','subjectAltName=IP:127.0.0.1']:[]));
      openssl('x509','-req','-in',name+'.csr','-CA','ca.pem','-CAkey','ca.key','-CAcreateserial','-days','1','-copy_extensions','copy','-out',name+'.pem');
    }
    const read=name=>readFileSync(join(dir,name),'utf8');
    const ca=read('ca.pem'),credential='s'.repeat(32),audience='fictional-test';
    const environment={HC_SECURE_IDENTITY_ENABLED:'true',DATABASE_URL:'postgresql://attendance:fictional@db.invalid/timeclock',HC_SECURE_IDENTITY_DATABASE_URL:'postgresql://identity:fictional@db.invalid/timeclock',HC_SECURE_IDENTITY_DATABASE_CA:ca,HC_SECURE_IDENTITY_EMPLOYEE_IDS:'["42","43"]',HC_SECURE_IDENTITY_SERVICE_SECRET:credential,HC_SECURE_IDENTITY_THROTTLE_SECRET:'t'.repeat(32),HC_SECURE_IDENTITY_AUDIENCE:audience};
    const active=new Set(['42','43']);let calls=0,pinReads=0,activeReads=0,limiterWrites=0,throttled=false,dbError=false;
    const pool={async query({text,values}){calls++;if(dbError)throw Error('fictional database failure');if(text.startsWith('INSERT INTO hc_security_identity.limits')){limiterWrites++;return {rowCount:1,rows:[{admitted:!throttled}]};}assert.match(text,/^SELECT id::text AS id,active FROM employees/);if(values.length===1)activeReads++;else pinReads++;return active.has(values[0])&&(values.length===1||values[1]==='fixture:1234')?{rowCount:1,rows:[{id:values[0],active:true}]}:{rowCount:0,rows:[]};},async end(){}};
    listener=await startIdentityLoopback({environment,createPool:()=>pool,pinHash:p=>'fixture:'+p,tls:{ca,key:read('server.key'),cert:read('server.pem')},peerFingerprint:new X509Certificate(read('client.pem')).fingerprint256});
    const identity=createHcInstoreTimeclockClient({enabled:true,origin:listener.origin,ca,cert:read('client.pem'),key:read('client.key'),credential,audience});
    const records=new Map();
    const store={async insert(r){if(records.has(r.key))return false;records.set(r.key,structuredClone(r));return true;},async get(k){return structuredClone(records.get(k)??null);},async touch(k,rev,now,idleUntil){const r=records.get(k);if(!r||r.revoked||r.revision!==rev||now>=r.idleUntil||now>=r.expiresAt)return false;r.revision++;r.idleUntil=idleUntil;return true;},async revoke(k){const r=records.get(k);if(!r)return false;r.revoked=true;r.revision++;return true;}};
    const trusted={},scope={tenant:'fixture',environment:'test',site:'store',device:'device',audience,generation:'1'};
    const make=()=>createHcInstoreSession({enabled:true,identity,store,verifyContext:req=>req===trusted?scope:null,admitLogin:()=>true});
    const session=make(),login=id=>session.login(trusted,{employeeId:id,pin:'1234'}),verify=token=>session.verify(trusted,token),key=token=>createHash('sha256').update(token).digest('hex');
    await t.test('wrong PIN and untrusted context cannot establish sessions',async()=>{assert.equal((await session.login(trusted,{employeeId:'42',pin:'9999'})).status,'NOT_VERIFIED');const before=calls;assert.equal((await session.login({}, {employeeId:'42',pin:'1234'})).status,'NOT_VERIFIED');assert.equal(calls,before);assert.equal(records.size,0);});
    await t.test('two employee logins use canonical identities and digest-only records',async()=>{for(const id of ['42','43']){const r=await login(id);assert.equal(r.status,'AUTHENTICATED');assert.deepEqual(r.employee,{id,active:true,employeeNumber:null});assert.equal(records.has(r.token),false);assert.equal(records.get(key(r.token)).employeeId,id);assert.equal((await make().verify(trusted,r.token)).status,'AUTHENTICATED');}});
    await t.test('logout and employment deactivation revoke only the relevant session',async()=>{const a=await login('42'),b=await login('43');assert.equal((await session.logout(trusted,a.token)).status,'LOGGED_OUT');assert.equal((await verify(a.token)).status,'NOT_VERIFIED');assert.equal((await verify(b.token)).status,'AUTHENTICATED');active.delete('43');assert.equal((await verify(b.token)).status,'NOT_VERIFIED');active.add('43');assert.equal((await verify(b.token)).status,'NOT_VERIFIED');});
    await t.test('simulated limiter denial currently revokes active session: known integration blocker',async()=>{const a=await login('42');throttled=true;try{assert.equal((await verify(a.token)).status,'NOT_VERIFIED');assert.equal(records.get(key(a.token)).revoked,true);}finally{throttled=false;}assert.equal((await verify(a.token)).status,'NOT_VERIFIED');});
    await t.test('simulated database failure also currently revokes active session: known blocker',async()=>{const a=await login('42');dbError=true;try{assert.equal((await verify(a.token)).status,'NOT_VERIFIED');assert.equal(records.get(key(a.token)).revoked,true);}finally{dbError=false;}});
    await t.test('measure current repeated session verification cost (not product or inventory handler)',async t=>{
      const beforeLogin={pinReads,activeReads,limiterWrites,calls};const a=await login('42');assert.equal(a.status,'AUTHENTICATED');
      assert.equal(pinReads-beforeLogin.pinReads,1);assert.equal(activeReads-beforeLogin.activeReads,0);assert.equal(limiterWrites-beforeLogin.limiterWrites,1);assert.equal(calls-beforeLogin.calls,2);
      for(const phases of [5,7]){
        const before={pinReads,activeReads,limiterWrites,calls};const start=performance.now();const workflows=10;
        // These are simulated phase counts from the Security owner's prior measurements,
        // not execution of Core or the Security product/inventory authority callbacks.
        for(let i=0;i<workflows;i++)for(let p=0;p<phases;p++)assert.equal((await verify(a.token)).status,'AUTHENTICATED');
        const elapsedMs=performance.now()-start;
        const count={workflows,phases,activeReads:activeReads-before.activeReads,pinReads:pinReads-before.pinReads,limiterWrites:limiterWrites-before.limiterWrites,dbCalls:calls-before.calls,elapsedMs:Number(elapsedMs.toFixed(3))};
        t.diagnostic(JSON.stringify(count));assert.equal(count.activeReads,workflows*phases);assert.equal(count.pinReads,0);assert.equal(count.limiterWrites,count.activeReads);assert.equal(count.dbCalls,2*count.activeReads);
      }
    });
    await t.test('concurrent verification of one current session measures CAS contention',async t=>{
      const a=await login('42');assert.equal(a.status,'AUTHENTICATED');const before={activeReads,limiterWrites,calls};
      const results=await Promise.all([verify(a.token),verify(a.token)]);const statuses=results.map(r=>r.status).sort();
      assert.deepEqual(statuses,['AUTHENTICATED','NOT_VERIFIED']);assert.equal(records.get(key(a.token)).revoked,false);
      assert.equal(activeReads-before.activeReads,2);assert.equal(limiterWrites-before.limiterWrites,2);assert.equal(calls-before.calls,4);assert.equal((await verify(a.token)).status,'AUTHENTICATED');
      t.diagnostic(JSON.stringify({concurrent:2,statuses,activeReads:2,limiterWrites:2,dbCalls:4,sessionRevoked:false}));
    });
    await t.test('network unavailability denies access without revoking the session',async()=>{const a=await login('42');await listener.close();assert.equal((await verify(a.token)).status,'UNAVAILABLE');assert.equal(records.get(key(a.token)).revoked,false);});
  }finally{try{await listener?.close();}finally{rmSync(dir,{recursive:true,force:true});}}
});
