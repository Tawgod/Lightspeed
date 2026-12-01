import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {X509Certificate} from 'node:crypto';
import {request} from 'node:https';
import {startIdentityLoopback} from './identity-loopback.mjs';

test('disabled composition never constructs a pool or listener',async()=>{
  assert.equal(await startIdentityLoopback({createPool(){throw new Error('unexpected');}}),null);
});
test('direct loopback mTLS composition',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'tc-mtls-'));
  const openssl=(...args)=>execFileSync('openssl',args,{cwd:dir,stdio:'ignore'});
  let listener;
  try{
    openssl('req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=Fixture CA','-keyout','ca.key','-out','ca.pem');
    for(const name of ['server','client','other']){
      openssl('req','-newkey','rsa:2048','-nodes','-subj','/CN='+name,'-keyout',name+'.key','-out',name+'.csr',...(name==='server'?['-addext','subjectAltName=IP:127.0.0.1']:[]));
      openssl('x509','-req','-in',name+'.csr','-CA','ca.pem','-CAkey','ca.key','-CAcreateserial','-days','1','-copy_extensions','copy','-out',name+'.pem');
    }
    const read=name=>readFileSync(join(dir,name),'utf8');
    const ca=read('ca.pem'),secret='s'.repeat(32),audience='fictional-test';
    const environment={HC_SECURE_IDENTITY_ENABLED:'true',DATABASE_URL:'postgresql://attendance:fictional@db.invalid/timeclock',HC_SECURE_IDENTITY_DATABASE_URL:'postgresql://identity:fictional@db.invalid/timeclock',HC_SECURE_IDENTITY_DATABASE_CA:ca,HC_SECURE_IDENTITY_EMPLOYEE_IDS:'["42"]',HC_SECURE_IDENTITY_SERVICE_SECRET:secret,HC_SECURE_IDENTITY_THROTTLE_SECRET:'t'.repeat(32),HC_SECURE_IDENTITY_AUDIENCE:audience};
    let calls=0,ended=0,active=true,options;
    const pool={async query({text,values}){calls++;if(text.startsWith('INSERT INTO hc_security_identity.limits'))return {rowCount:1,rows:[{admitted:true}]};assert.match(text,/^SELECT id::text AS id,active FROM employees/);return active&&values[0]==='42'&&(values.length===1||values[1]==='fixture:1234')?{rowCount:1,rows:[{id:'42',active:true}]}:{rowCount:0,rows:[]};},async end(){ended++;}};
    listener=await startIdentityLoopback({environment,createPool:o=>{options=o;return pool;},pinHash:p=>'fixture:'+p,tls:{ca,key:read('server.key'),cert:read('server.pem')},peerFingerprint:new X509Certificate(read('client.pem')).fingerprint256});
    const call=(op,body,{peer='client',credential=secret,headers={}}={})=>new Promise((resolve,reject)=>{const data=JSON.stringify(body);const req=request(listener.origin+'/api/timeclock/integrations/hc-secure/'+op,{method:'POST',ca,...(peer?{key:read(peer+'.key'),cert:read(peer+'.pem')}:{}),headers:{'content-type':'application/json','content-length':Buffer.byteLength(data),'x-hc-identity-credential':credential,'x-hc-identity-audience':audience,...headers},agent:false,timeout:4000},res=>{let raw='';res.on('data',c=>raw+=c);res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(raw)}));});req.on('error',reject);req.on('timeout',()=>req.destroy(new Error('timeout')));req.end(data);});
    await t.test('restricted options passed and loopback only',()=>{assert.match(listener.origin,/^https:\/\/127\.0\.0\.1:\d+$/);assert.equal(options.ssl.rejectUnauthorized,true);assert.equal(options.connectionString,environment.HC_SECURE_IDENTITY_DATABASE_URL);});
    await t.test('valid PIN and minimal identity projection',async()=>{assert.deepEqual(await call('verify-pin',{employeeId:'42',pin:'1234'}),{status:200,body:{employee:{id:'42',active:true,employeeNumber:null}}});});
    await t.test('wrong PIN and inactive employee denied',async()=>{assert.equal((await call('verify-pin',{employeeId:'42',pin:'9999'})).status,403);assert.equal((await call('authorize',{employeeId:'42'})).status,200);active=false;assert.equal((await call('authorize',{employeeId:'42'})).status,403);active=true;});
    await t.test('wrong peer, browser headers and wrong credential denied before DB',async()=>{const before=calls;for(const opts of [{peer:'other'},{headers:{origin:'https://fixture.invalid'}},{credential:'wrong'}])assert.equal((await call('authorize',{employeeId:'42'},opts)).status,403);assert.equal(calls,before);});
    await t.test('missing client cert cannot reach DB',async()=>{const before=calls;await assert.rejects(call('authorize',{employeeId:'42'},{peer:null}));assert.equal(calls,before);});
    await t.test('shutdown closes listener and pool once',async()=>{await listener.close();await listener.close();assert.equal(ended,1);await assert.rejects(call('authorize',{employeeId:'42'}));});
  }finally{try{await listener?.close();}finally{rmSync(dir,{recursive:true,force:true});}}
});
