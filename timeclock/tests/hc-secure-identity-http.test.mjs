import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:https';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {X509Certificate} from 'node:crypto';
import {createHcSecureIdentityProvider} from '../hcSecureIdentity.js';
import {createHcSecureIdentityHttp} from '../hcSecureIdentityHttp.js';
test('native disposable mTLS identity adapter',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'hc-alpha-'));
 let server;
 try{
  const ssl=(...args)=>execFileSync('openssl',args,{cwd:dir,stdio:'ignore'});
  ssl('req','-x509','-newkey','rsa:2048','-nodes','-keyout','ca.key','-out','ca.crt','-days','1','-subj','/CN=Fictional CA');
  for(const n of ['server','client','other']){
   ssl('req','-newkey','rsa:2048','-nodes','-keyout',n+'.key','-out',n+'.csr','-subj','/CN='+n);
   writeFileSync(join(dir,n+'.ext'),n==='server'?'subjectAltName=IP:127.0.0.1\nextendedKeyUsage=serverAuth\n':'extendedKeyUsage=clientAuth\n');
   ssl('x509','-req','-in',n+'.csr','-CA','ca.crt','-CAkey','ca.key','-CAcreateserial','-out',n+'.crt','-days','1','-extfile',n+'.ext');
  }
  const read=n=>readFileSync(join(dir,n));const ca=read('ca.crt');
  const peerFingerprint=new X509Certificate(read('client.crt')).fingerprint256;
  const credential='fixture-only-service-credential-00000001',audience='fictional-alpha';
  const ids=['42','9223372036854775807'],active=new Set(ids),calls=[],counts=new Map();
  const provider=createHcSecureIdentityProvider({environment:{HC_SECURE_IDENTITY_ENABLED:'true',HC_SECURE_IDENTITY_EMPLOYEE_IDS:JSON.stringify(ids),HC_SECURE_IDENTITY_SERVICE_SECRET:credential,HC_SECURE_IDENTITY_THROTTLE_SECRET:'fixture-only-throttle-credential-0000001',HC_SECURE_IDENTITY_AUDIENCE:audience},pinHash:p=>'fictional:'+p,verifyTransport:async({transport})=>transport.authorized===true&&transport.fingerprint===peerFingerprint,pool:{async query(q){calls.push(q);if(q.text.startsWith('INSERT')){const n=(counts.get(q.values[0])||0)+1;counts.set(q.values[0],n);return {rowCount:1,rows:[{admitted:n<=q.values[1]}]}}const id=q.values[0];return active.has(id)&&(q.values.length===1||q.values[1]==='fictional:1234')?{rowCount:1,rows:[{id,active:true}]}:{rowCount:0,rows:[]}}}});
  let handler=createHcSecureIdentityHttp({enabled:true,provider,peerFingerprint});
  server=createServer({key:read('server.key'),cert:read('server.crt'),ca,requestCert:true,rejectUnauthorized:true},(req,res)=>handler(req,res));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const send=({peer='client',raw='{"employeeId":"42","pin":"1234"}',path='verify-pin',method='POST',headers={},trust=true}={})=>new Promise((resolve,reject)=>{const req=request({hostname:'127.0.0.1',port:server.address().port,path:'/api/timeclock/integrations/hc-secure/'+path,method,ca:trust?ca:undefined,...(peer?{key:read(peer+'.key'),cert:read(peer+'.crt')}:{ }),agent:false,headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(raw),'x-hc-identity-credential':credential,'x-hc-identity-audience':audience,...headers}},res=>{let b='';res.on('data',c=>b+=c);res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(b),cache:res.headers['cache-control']}))});req.on('error',reject);req.end(raw)});
  await t.test('two exact employee IDs and minimal no-store identity',async()=>{for(const employeeId of ids)assert.deepEqual(await send({raw:JSON.stringify({employeeId,pin:'1234'})}),{status:200,body:{employee:{id:employeeId,active:true,employeeNumber:null}},cache:'no-store'})});
  await t.test('missing client certificate and untrusted server certificate',async()=>{const n=calls.length;await assert.rejects(send({peer:null}));await assert.rejects(send({trust:false}));assert.equal(calls.length,n)});
  await t.test('unadmitted CA-valid client and spoofed browser headers',async()=>{const n=calls.length;for(const opts of [{peer:'other'},{headers:{Origin:'https://fictional.example'}},{headers:{Cookie:'fake'}},{headers:{'Sec-Fetch-Site':'same-origin'}}])assert.equal((await send(opts)).status,403);assert.equal(calls.length,n)});
  await t.test('credential, audience and duplicate header denial',async()=>{const n=calls.length;for(const headers of [{'x-hc-identity-credential':'wrong'},{'x-hc-identity-audience':'wrong'},{'x-hc-identity-audience':[audience,audience]}])assert.equal((await send({headers})).status,403);assert.equal(calls.length,n)});
  await t.test('strict route, method, body, content type and size',async()=>{const n=calls.length;for(const opts of [{path:'verify-pin?x=1'},{method:'PUT'},{raw:'{'},{raw:'{"employeeId":"42","employeeId":"42","pin":"1234"}'},{raw:' '.repeat(1025)},{headers:{'Content-Type':'text/plain'}}])assert.equal((await send(opts)).status,403);assert.equal(calls.length,n)});
  await t.test('wrong PIN and ineligible employee',async()=>{assert.equal((await send({raw:'{"employeeId":"42","pin":"9999"}'})).status,403);assert.equal((await send({raw:'{"employeeId":"43","pin":"1234"}'})).status,403)});
  await t.test('employment recheck and default disabled',async()=>{const opts={path:'authorize',raw:'{"employeeId":"42"}'};assert.equal((await send(opts)).status,200);active.delete('42');assert.equal((await send(opts)).status,403);handler=createHcSecureIdentityHttp({provider,peerFingerprint});const n=calls.length;assert.equal((await send()).status,403);assert.equal(calls.length,n)});
 }finally{if(server)await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true});}
});
