import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHcInstoreSession} from '../services/security/hcInstoreSession.mjs';
// Durable local test adapter, not commissioned production storage.
function storeAt(path){
 const db=new DatabaseSync(path);db.exec('CREATE TABLE IF NOT EXISTS sessions(k TEXT PRIMARY KEY, body TEXT NOT NULL, revision INTEGER NOT NULL, revoked INTEGER NOT NULL, idle INTEGER NOT NULL, expiry INTEGER NOT NULL)');
 return {close:()=>db.close(),insert:r=>db.prepare('INSERT INTO sessions VALUES(?,?,?,?,?,?)').run(r.key,JSON.stringify(r),r.revision,0,r.idleUntil,r.expiresAt).changes===1,get:k=>{const r=db.prepare('SELECT * FROM sessions WHERE k=?').get(k);return r?{...JSON.parse(r.body),revision:r.revision,revoked:r.revoked===1,idleUntil:r.idle}:null;},touch:(k,v,t,idle)=>db.prepare('UPDATE sessions SET revision=revision+1,idle=? WHERE k=? AND revision=? AND revoked=0 AND idle>? AND expiry>?').run(idle,k,v,t,t).changes===1,revoke:k=>db.prepare('UPDATE sessions SET revision=revision+1,revoked=1 WHERE k=?').run(k).changes===1};
}
test('isolated persistent session lifecycle',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'hc-session-')),path=join(dir,'sessions.db');let store=storeAt(path),clock=10000,active=true,available=true,loginAdmitted=true,verificationCalls=0;
 const employeeId='9223372036854775807',trusted={},s={tenant:'fictional',environment:'test',site:'shop',device:'desk',audience:'tools',generation:'1'};
 const identity={verifyPin:async(id,pin)=>{verificationCalls++;return !available?{status:'UNAVAILABLE'}:id===employeeId&&pin==='1234'&&active?{status:'VERIFIED',employee:{id,active:true,employeeNumber:null}}:{status:'NOT_VERIFIED'};},checkActive:async id=>!available?{status:'UNAVAILABLE'}:active?{status:'VERIFIED',employee:{id,active:true,employeeNumber:null}}:{status:'INACTIVE'}};
 const options=()=>({enabled:true,identity,store,verifyContext:async req=>req===trusted?s:null,admitLogin:async()=>loginAdmitted,now:()=>clock,idleMs:1000,absoluteMs:3000});
 let service=createHcInstoreSession(options());const login=()=>service.login(trusted,{employeeId,pin:'1234'});let token;
 try{
 await t.test('disabled, missing trust, throttle, invalid ID and PIN',async()=>{assert.equal((await createHcInstoreSession({...options(),enabled:false}).login(trusted,{employeeId,pin:'1234'})).status,'UNAVAILABLE');assert.equal((await service.login({}, {employeeId,pin:'1234'})).status,'NOT_VERIFIED');loginAdmitted=false;assert.equal((await login()).status,'NOT_VERIFIED');loginAdmitted=true;assert.equal((await service.login(trusted,{employeeId:42,pin:'1234'})).status,'NOT_VERIFIED');assert.equal(verificationCalls,0);assert.equal((await service.login(trusted,{employeeId,pin:'9999'})).status,'NOT_VERIFIED');});
 await t.test('exact identity, opaque token, reuse and reopen durable store',async()=>{const r=await login();assert.equal(r.status,'AUTHENTICATED');assert.equal(r.employee.id,employeeId);token=r.token;assert.match(token,/^[A-Za-z0-9_-]{43}$/);const inspect=new DatabaseSync(path);try{assert.equal(JSON.stringify(inspect.prepare('SELECT * FROM sessions').all()).includes(token),false);}finally{inspect.close();}assert.equal((await service.verify(trusted,token)).status,'AUTHENTICATED');store.close();store=storeAt(path);service=createHcInstoreSession(options());assert.equal((await service.verify(trusted,token)).status,'AUTHENTICATED');assert.equal((await service.verify({},token)).status,'NOT_VERIFIED');});
 await t.test('all trust scope changes denied',async()=>{for(const k of Object.keys(s)){const old=s[k];s[k]='other';assert.equal((await service.verify(trusted,token)).status,'NOT_VERIFIED');s[k]=old;}});
 await t.test('unavailable identity and store fail closed',async()=>{available=false;assert.equal((await service.verify(trusted,token)).status,'UNAVAILABLE');assert.equal((await login()).status,'UNAVAILABLE');available=true;const bad=createHcInstoreSession({...options(),store:{...store,get(){throw Error('private');}}});assert.deepEqual(await bad.verify(trusted,token),{status:'UNAVAILABLE'});});
 await t.test('idle and absolute expiration',async()=>{clock=10999;assert.equal((await service.verify(trusted,token)).status,'AUTHENTICATED');clock=11998;assert.equal((await service.verify(trusted,token)).status,'AUTHENTICATED');clock=12997;assert.equal((await service.verify(trusted,token)).status,'AUTHENTICATED');clock=13000;assert.equal((await service.verify(trusted,token)).status,'NOT_VERIFIED');token=(await login()).token;clock+=1000;assert.equal((await service.verify(trusted,token)).status,'NOT_VERIFIED');});
 await t.test('logout survives reopen, inactive denies subsequent checks',async()=>{token=(await login()).token;assert.equal((await service.logout(trusted,token)).status,'LOGGED_OUT');store.close();store=storeAt(path);service=createHcInstoreSession(options());assert.equal((await service.verify(trusted,token)).status,'NOT_VERIFIED');assert.equal((await service.logout(trusted,token)).status,'LOGGED_OUT');token=(await login()).token;active=false;try{assert.equal((await service.verify(trusted,token)).status,'NOT_VERIFIED')}finally{active=true};assert.equal((await service.verify(trusted,token)).status,'NOT_VERIFIED');});
 await t.test('concurrent logout during employee recheck blocks verification',{timeout:5000},async()=>{const r=await login();assert.equal(r.status,'AUTHENTICATED');token=r.token;let release,entered;const waiting=new Promise(r=>entered=r),gate=new Promise(r=>release=r);const slow=createHcInstoreSession({...options(),identity:{...identity,checkActive:async id=>{entered();await gate;return identity.checkActive(id);}}});const check=slow.verify(trusted,token);try{await waiting;assert.equal((await service.logout(trusted,token)).status,'LOGGED_OUT')}finally{release()}assert.equal((await check).status,'NOT_VERIFIED');});
 }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});

import {createServer} from 'node:https';
import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {X509Certificate} from 'node:crypto';
import {createHcSecureIdentityProvider} from '../timeclock/hcSecureIdentity.js';
import {createHcSecureIdentityHttp} from '../timeclock/hcSecureIdentityHttp.js';
import {createHcInstoreTimeclockClient} from '../services/security/hcInstoreTimeclockClient.mjs';
test('existing Timeclock PIN through native mTLS into shared durable test session',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'hc-session-tls-'));let server,store;
 try{
  const ssl=(...args)=>execFileSync('openssl',args,{cwd:dir,stdio:'ignore'});
  ssl('req','-x509','-newkey','rsa:2048','-nodes','-keyout','ca.key','-out','ca.crt','-days','1','-subj','/CN=Fictional CA');
  for(const n of ['server','client']){
   ssl('req','-newkey','rsa:2048','-nodes','-keyout',n+'.key','-out',n+'.csr','-subj','/CN='+n);
   writeFileSync(join(dir,n+'.ext'),n==='server'?'subjectAltName=IP:127.0.0.1\nextendedKeyUsage=serverAuth\n':'extendedKeyUsage=clientAuth\n');
   ssl('x509','-req','-in',n+'.csr','-CA','ca.crt','-CAkey','ca.key','-CAcreateserial','-out',n+'.crt','-days','1','-extfile',n+'.ext');
  }
  const read=n=>readFileSync(join(dir,n)),ca=read('ca.crt'),cert=read('client.crt'),key=read('client.key');
  const peerFingerprint=new X509Certificate(cert).fingerprint256;
  const credential='fixture-only-service-credential-00000001',audience='fictional-alpha';
  const employeeId='9223372036854775807';let active=true,requests=0;
  const provider=createHcSecureIdentityProvider({environment:{HC_SECURE_IDENTITY_ENABLED:'true',HC_SECURE_IDENTITY_EMPLOYEE_IDS:JSON.stringify([employeeId]),HC_SECURE_IDENTITY_SERVICE_SECRET:credential,HC_SECURE_IDENTITY_THROTTLE_SECRET:'fixture-only-throttle-credential-0000001',HC_SECURE_IDENTITY_AUDIENCE:audience},pinHash:p=>'fictional:'+p,verifyTransport:async({transport})=>transport.authorized===true&&transport.fingerprint===peerFingerprint,pool:{async query(q){if(q.text.startsWith('INSERT'))return {rowCount:1,rows:[{admitted:true}]};return active&&q.values[0]===employeeId&&(q.values.length===1||q.values[1]==='fictional:1234')?{rowCount:1,rows:[{id:employeeId,active:true}]}:{rowCount:0,rows:[]};}}});
  let handler=createHcSecureIdentityHttp({enabled:true,provider,peerFingerprint});
  server=createServer({key:read('server.key'),cert:read('server.crt'),ca,requestCert:true,rejectUnauthorized:true},(req,res)=>{requests++;handler(req,res);});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const client=createHcInstoreTimeclockClient({enabled:true,origin:'https://127.0.0.1:'+server.address().port,ca,cert,key,credential,audience});
  const path=join(dir,'sessions.db'),trusted={},scope={tenant:'fictional',environment:'test',site:'shop',device:'desk',audience:'tools',generation:'1'};
  store=storeAt(path);const options=()=>({enabled:true,identity:client,store,verifyContext:async req=>req===trusted?scope:null,admitLogin:async()=>true});let session=createHcInstoreSession(options()),token;
  await t.test('untrusted request does not reach Timeclock, invalid PIN denied',async()=>{assert.equal((await session.login({}, {employeeId,pin:'1234'})).status,'NOT_VERIFIED');assert.equal(requests,0);assert.equal((await session.login(trusted,{employeeId,pin:'9999'})).status,'NOT_VERIFIED');assert.equal(requests,1);});
  await t.test('actual identity path creates session and rechecks active on reuse after reopen',async()=>{const r=await session.login(trusted,{employeeId,pin:'1234'});assert.equal(r.status,'AUTHENTICATED');assert.equal(r.employee.id,employeeId);token=r.token;store.close();store=storeAt(path);session=createHcInstoreSession(options());assert.equal((await session.verify(trusted,token)).employee.id,employeeId);assert.equal(requests,3);});
  await t.test('ambiguous Timeclock 403 denies access without inventing an inactive observation',async()=>{active=false;try{assert.equal((await session.verify(trusted,token)).status,'UNAVAILABLE')}finally{active=true}assert.equal((await session.verify(trusted,token)).status,'AUTHENTICATED');assert.equal(requests,5);});
  await t.test('authenticated exact inactive observation permanently revokes the test session',async()=>{
   // Exercise the existing client contract for an independently authenticated
   // explicit inactive observation. The older fixture provider's 403 is
   // deliberately ambiguous and cannot assert inactivity.
   const prior=handler;
   handler=(req,res)=>{req.resume();res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store','Connection':'close'});res.end(JSON.stringify({employee:{id:employeeId,active:false,employeeNumber:null}}))};
   try{assert.equal((await session.verify(trusted,token)).status,'NOT_VERIFIED')}finally{handler=prior}
   assert.equal((await session.verify(trusted,token)).status,'NOT_VERIFIED');assert.equal(requests,6);
  });
 }finally{if(server)await new Promise(resolve=>server.close(resolve));store?.close();rmSync(dir,{recursive:true,force:true});}
});
