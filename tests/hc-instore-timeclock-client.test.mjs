import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {X509Certificate} from 'node:crypto';
import {createHcSecureIdentityProvider} from '../timeclock/hcSecureIdentity.js';
import {createHcSecureIdentityHttp} from '../timeclock/hcSecureIdentityHttp.js';
import {createHcInstoreTimeclockClient} from '../services/security/hcInstoreTimeclockClient.mjs';
test('server client against exact native identity adapter',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'hc-client-'));let server;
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
  const ids=['42','9223372036854775807'],active=new Set(ids),calls=[];let requests=0;
  const provider=createHcSecureIdentityProvider({environment:{HC_SECURE_IDENTITY_ENABLED:'true',HC_SECURE_IDENTITY_EMPLOYEE_IDS:JSON.stringify(ids),HC_SECURE_IDENTITY_SERVICE_SECRET:credential,HC_SECURE_IDENTITY_THROTTLE_SECRET:'fixture-only-throttle-credential-0000001',HC_SECURE_IDENTITY_AUDIENCE:audience},pinHash:p=>'fictional:'+p,verifyTransport:async({transport})=>transport.authorized===true&&transport.fingerprint===peerFingerprint,pool:{async query(q){calls.push(q);if(q.text.startsWith('INSERT'))return {rowCount:1,rows:[{admitted:true}]};const id=q.values[0];return active.has(id)&&(q.values.length===1||q.values[1]==='fictional:1234')?{rowCount:1,rows:[{id,active:true}]}:{rowCount:0,rows:[]};}}});
  let handler=createHcSecureIdentityHttp({enabled:true,provider,peerFingerprint});
  server=createServer({key:read('server.key'),cert:read('server.crt'),ca,requestCert:true,rejectUnauthorized:true},(req,res)=>{requests++;handler(req,res);});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const options={enabled:true,origin:'https://127.0.0.1:'+server.address().port,ca,cert,key,credential,audience};
  const client=createHcInstoreTimeclockClient(options);
  await t.test('exact IDs and active recheck, no role or grant',async()=>{for(const id of ids)assert.deepEqual(await client.verifyPin(id,'1234'),{status:'VERIFIED',employee:{id,active:true,employeeNumber:null}});assert.equal((await client.checkActive('42')).status,'VERIFIED');active.delete('42');assert.deepEqual(await client.checkActive('42'),{status:'NOT_VERIFIED'});active.add('42');});
  await t.test('wrong PIN and invalid selectors',async()=>{assert.deepEqual(await client.verifyPin('42','9999'),{status:'NOT_VERIFIED'});const n=requests;for(const id of [42,'042','9223372036854775808'])assert.deepEqual(await client.checkActive(id),{status:'NOT_VERIFIED'});assert.deepEqual(await client.verifyPin('42','123'),{status:'NOT_VERIFIED'});assert.equal(requests,n);});
  await t.test('wrong audience, no database access',async()=>{const n=calls.length;assert.deepEqual(await createHcInstoreTimeclockClient({...options,audience:'wrong'}).checkActive('42'),{status:'NOT_VERIFIED'});assert.equal(calls.length,n);});
  await t.test('disabled or invalid config and untrusted CA',async()=>{const n=requests;for(const config of [{enabled:false},{origin:options.origin+'/unexpected'},{ca:null},{ca:cert}])assert.deepEqual(await createHcInstoreTimeclockClient({...options,...config}).checkActive('42'),{status:'UNAVAILABLE'});assert.equal(requests,n);});
  await t.test('malformed success, extra data, redirected or oversized response fail closed',async()=>{for(const [status,body] of [[200,'{"employee":{"id":"43","active":true,"employeeNumber":null}}'],[200,'{"employee":{"id":"42","active":true,"employeeNumber":null,"role":"owner"}}'],[302,'{}'],[200,'x'.repeat(1025)]]){handler=(req,res)=>{req.resume();res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','Location':options.origin+'/other'});res.end(body);};const n=requests;assert.deepEqual(await client.checkActive('42'),{status:'UNAVAILABLE'});assert.equal(requests,n+1);}});
  await t.test('bounded deadline, no retry',async()=>{handler=req=>req.resume();const n=requests;assert.deepEqual(await createHcInstoreTimeclockClient({...options,deadlineMs:150}).checkActive('42'),{status:'UNAVAILABLE'});assert.equal(requests,n+1);});
 }finally{if(server)await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true});}
});
