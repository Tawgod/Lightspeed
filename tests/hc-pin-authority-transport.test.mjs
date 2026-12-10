import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:https';
import {createHash,randomBytes,X509Certificate} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createReviewedPinAuthority} from '../shared-web/private-pin-config/ports.mjs';
import {createHcPinAuthorityHandler} from '../.security-source/services/security/hcPinAuthorityHandler.mjs';
import {createHcExistingPinIdentity} from '../.security-source/services/security/hcExistingPinIdentity.mjs';
const owner={projectId:'120de974-f2e8-46be-9a00-8eb8b1be4cc4',environmentId:'8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c',serviceId:'8ef9adc0-2a4d-46c0-92cf-ba54834e33b5'};
const web={projectId:'bb6eb74e-5990-44d0-abb5-d65ed89e4154',environmentId:'64f32196-52c6-4f42-a299-406e181adde8'};
const scope={tenant:'hc',environment:'test',audience:'tools',site:'store',device:'pc',generation:'g1'};
const employeeId='9007199254740993';
const fingerprint=pem=>createHash('sha256').update(new X509Certificate(pem).raw).digest('hex');
async function rig(){
 const dir=mkdtempSync(join(tmpdir(),'hc-pin-authority-test-'));
 const ssl=(...args)=>execFileSync('openssl',args,{cwd:dir,stdio:'ignore',timeout:10000});
 let server,client;
 try{
  ssl('req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=Disposable CA','-keyout','ca.key','-out','ca.pem');
  for(const n of ['server','client','other']){
   ssl('req','-newkey','rsa:2048','-nodes','-subj','/CN='+n,'-keyout',n+'.key','-out',n+'.csr',...(n==='server'?['-addext','subjectAltName=IP:127.0.0.1']:[]));
   ssl('x509','-req','-in',n+'.csr','-CA','ca.pem','-CAkey','ca.key','-CAcreateserial','-days','1','-copy_extensions','copy','-out',n+'.pem');
  }
  const read=n=>readFileSync(join(dir,n),'utf8');
  const ca=read('ca.pem'),cert=read('server.pem'),key=read('server.key');
  let current=true,ready=true,caller=true,limited=false,withdrawAfterReserve=false,bucket='device:hc:store:pc';const calls={reserve:0,verify:0,authorize:0},nonces=new Set(),rows=new Map();
  const state={employeeId,status:'ACTIVE',employmentGeneration:'g1',permissionRevision:'p1'},policy={revision:'p1',tools:[],operations:[],policy:{toolPolicies:{}}};
  const authority={preflight:()=>ready,isCurrent:()=>current,verifyCaller:()=>caller,readEnrollment:f=>({fingerprint:f,active:true,site:'store',device:'pc',generation:'g1',notAfter:Date.now()+60000}),consumeNonce:n=>{if(nonces.has(n))return false;nonces.add(n);return true},reserveLogin:({pin,ip})=>{calls.reserve++;assert.match(pin,/^\d{4}$/);assert.equal(ip,bucket);if(withdrawAfterReserve)current=false;return !limited},legacyIdentity:{verifyPin:pin=>{calls.verify++;if(pin!=='0123')throw Object.assign(Error('wrong'),{status:401});return {id:employeeId,canLookup:true,canApprove:true}},authorize:id=>{calls.authorize++;return {id,canLookup:true}}},admitLogin:()=>true,store:{insert:r=>{rows.set(r.key,r);return true},get:k=>rows.get(k)??null,readCurrent:k=>({record:rows.get(k)??null,state,idleMs:900000}),touch:()=>true,expireIfDue:()=>true,revoke:k=>rows.delete(k)},continuousSession:{readState:()=>state,loadPermissions:()=>policy,readIdleMs:()=>900000}};
  const handle=createHcPinAuthorityHandler({enabled:true,deployment:owner,tenant:'hc',audience:'tools',authority,peerFingerprint:fingerprint(read('client.pem')),admitCaller:()=>true,resolveLoginBucket:s=>s.device==='pc'&&s.generation==='g1'&&current?bucket:null});
  server=createServer({ca,cert,key,requestCert:true,rejectUnauthorized:true,minVersion:'TLSv1.3',maxVersion:'TLSv1.3'},async(req,res)=>{if(!await handle(req,res)){res.writeHead(404);res.end()}});await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const env={HC_PIN_AUTHORITY_ORIGIN:'https://127.0.0.1:'+server.address().port,HC_PIN_AUTHORITY_CA_PEM:ca,HC_PIN_AUTHORITY_CLIENT_CERT_PEM:read('client.pem'),HC_PIN_AUTHORITY_CLIENT_KEY_PEM:read('client.key'),HC_PIN_AUTHORITY_SERVER_SHA256:fingerprint(cert),HC_PIN_GATEWAY_KEY_HEX:randomBytes(32).toString('hex'),HC_PIN_TENANT:'hc',HC_PIN_AUDIENCE:'tools'};
  client=await createReviewedPinAuthority({environment:env,deployment:web});
  const identity=createHcExistingPinIdentity({enabled:true,legacyIdentity:client.legacyIdentity,verifyCaller:client.verifyCaller});
  return {client,identity,calls,env,read,limit:()=>limited=true,unready:()=>ready=false,withdraw:()=>current=false,withdrawDuringReserve:()=>withdrawAfterReserve=true,callerOff:()=>caller=false,close:async()=>{await client.close();await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true})}};
 }catch(err){await client?.close();if(server?.listening)await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true});throw err}
}
test('native mTLS exact owner preflight and combined existing PIN verification preserve limiter',async()=>{const x=await rig();try{assert.equal(await x.client.preflight(),true);assert.equal(await x.client.isCurrent(),true);assert.equal(await x.client.verifyCaller(),true);assert.deepEqual(await x.identity.verifyPinOnly('0123',scope),{status:'VERIFIED',employee:{id:employeeId,active:true,employeeNumber:null}});assert.equal((await x.identity.checkActive(employeeId)).status,'VERIFIED');assert.deepEqual(x.calls,{reserve:1,verify:1,authorize:1});assert.equal((await x.identity.verifyPinOnly('9999',scope)).status,'NOT_VERIFIED');x.limit();assert.equal((await x.identity.verifyPinOnly('0123',scope)).status,'RATE_LIMITED');assert.deepEqual(x.calls,{reserve:3,verify:2,authorize:1});assert.equal((await x.identity.verifyPinOnly('0123',{...scope,device:'unknown'})).status,'UNAVAILABLE');assert.equal(x.calls.reserve,3);assert.equal(x.client.legacyIdentity.verifyPin,undefined)}finally{await x.close()}});
test('owner nonce, coherent session and policy ports delegate without granting access',async()=>{const x=await rig();try{const k='a'.repeat(64),n='b'.repeat(32);assert.equal(await x.client.consumeNonce(n,Date.now()+5000),true);assert.equal(await x.client.consumeNonce(n,Date.now()+5000),false);const r={key:k,employeeId,scope};assert.equal(await x.client.store.insert(r),true);assert.deepEqual(await x.client.store.get(k),r);assert.deepEqual((await x.client.store.readCurrent(k,scope)).record,r);assert.equal(await x.client.continuousSession.readIdleMs(scope),900000);assert.deepEqual((await x.client.continuousSession.loadPermissions({employeeId,scope})).tools,[]);await assert.rejects(x.client.store.readCurrent(k,{...scope,tenant:'other'}));assert.equal(await x.client.store.revoke(k),true);assert.equal(await x.client.store.get(k),null);x.withdraw();assert.equal(await x.client.isCurrent(),false);await assert.rejects(x.client.store.get(k))}finally{await x.close()}});
test('withdrawal after shared reservation denies without invoking raw verifier',async()=>{const x=await rig();try{x.withdrawDuringReserve();assert.equal((await x.identity.verifyPinOnly('0123',scope)).status,'UNAVAILABLE');assert.deepEqual(x.calls,{reserve:1,verify:0,authorize:0})}finally{await x.close()}});
test('missing config, wrong deployment, wrong server pin, other client cert, unready authority fail closed',async()=>{const x=await rig();try{await assert.rejects(createReviewedPinAuthority({environment:{},deployment:web}));await assert.rejects(createReviewedPinAuthority({environment:x.env,deployment:owner}));const bad=await createReviewedPinAuthority({environment:{...x.env,HC_PIN_AUTHORITY_SERVER_SHA256:'0'.repeat(64)},deployment:web});try{assert.equal(await bad.preflight(),false)}finally{await bad.close()}const other=await createReviewedPinAuthority({environment:{...x.env,HC_PIN_AUTHORITY_CLIENT_CERT_PEM:x.read('other.pem'),HC_PIN_AUTHORITY_CLIENT_KEY_PEM:x.read('other.key')},deployment:web});try{assert.equal(await other.preflight(),false)}finally{await other.close()}x.unready();assert.equal(await x.client.preflight(),false);assert.deepEqual(x.calls,{reserve:0,verify:0,authorize:0})}finally{await x.close()}});

 // Web reciprocal: same real mTLS client and owner dispatcher, full Security
 // gateway receiver, browser session and existing Web listener. Test authority
 // callbacks remain disposable synthetic inputs, never operational evidence.
test('combined owner transport and mounted PIN session end to end',async()=>{
 const x=await rig();let server;
 try{
  const {createCommissioningDashboard}=await import('../shared-web/commissioning-dashboard.mjs');
  const {createGatewayPinRuntime}=await import('../shared-web/gateway-pin-runtime.mjs');
  const gateway=await import('../.security-source/services/security/hcGatewayPinAdmission.mjs');
  const handler=await import('../.security-source/services/security/hcGatewayPinHandler.mjs');
  const identity=await import('../.security-source/services/security/hcExistingPinIdentity.mjs');
  const browser=await import('../.security-source/services/security/hcHostedBrowserSession.mjs');
  const pinRuntime=await createGatewayPinRuntime({enabled:true,deployment:web,authority:x.client,security:{...gateway,...handler,...identity,...browser}});
  server=createCommissioningDashboard({pinRuntime});await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin='http://127.0.0.1:'+server.address().port,base='/HobbyCorner/private/session';
  const enrollment={fingerprint:'a'.repeat(64),active:true,site:'store',device:'pc',generation:'g1',notAfter:Date.now()+60000};
  const call=(path,method='GET',body='',cookie='')=>fetch(origin+path,{method,headers:{...gateway.signHcGatewayPinRequest({key:x.client.key,method,path,body:Buffer.from(body),cookie,enrollment}),...(body?{'content-type':'application/json'}:{}),...(cookie?{cookie}:{})},...(body?{body}:{})});
  assert.equal((await fetch(origin+base)).status,403);
  assert.equal((await call(base)).status,401);
  const t=Date.now(),login=await call(base+'/login','POST','{"pin":"0123"}');assert.equal(login.status,200);
  const elapsed=Date.now()-t,body=await login.json(),cookie=login.headers.get('set-cookie').split(';')[0];assert.equal(body.session.employeeId,employeeId);assert.deepEqual(body.session.tools,[]);assert.deepEqual(x.calls,{reserve:1,verify:1,authorize:1});
  assert.equal((await call(base,'GET','',cookie)).status,200);
  assert.equal((await fetch(origin+'/HobbyCorner/tools/product-manager/api/hc/v1/products/P')).status,503);
  assert.equal((await call(base+'/logout','POST','',cookie)).status,200);
  assert.equal((await call(base,'GET','',cookie)).status,401);
  x.withdraw();assert.equal((await call(base)).status,403);assert.equal((await fetch(origin+'/HobbyCorner/')).status,200);
  console.log('SYNTHETIC_REMOTE_FULL_CHAIN_PASS login_ms='+elapsed);
 }finally{if(server?.listening)await new Promise(r=>server.close(r));await x.close()}
});
