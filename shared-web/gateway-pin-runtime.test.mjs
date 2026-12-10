import test from 'node:test';import assert from 'node:assert/strict';import {randomBytes} from 'node:crypto';
import {createServer as httpsServer} from 'node:https';import {mkdtemp,readFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {execFile} from 'node:child_process';import {promisify} from 'node:util';const exec=promisify(execFile);
import {createCommissioningDashboard} from './commissioning-dashboard.mjs';import {createGatewayPinRuntime} from './gateway-pin-runtime.mjs';
import * as gateway from '../.security-source/services/security/hcGatewayPinAdmission.mjs';
import * as handler from '../.security-source/services/security/hcGatewayPinHandler.mjs';
import * as identity from '../.security-source/services/security/hcExistingPinIdentity.mjs';
import * as owner from '../.security-source/services/security/hcHostedBrowserSession.mjs';
const security={...gateway,...handler,...identity,...owner};
const deployment={projectId:'bb6eb74e-5990-44d0-abb5-d65ed89e4154',environmentId:'64f32196-52c6-4f42-a299-406e181adde8'},base='/HobbyCorner/private/session';
test('exact released Security chain on Web listener; synthetic authority only',async t=>{
 const key=randomBytes(32),nonces=new Set(),rows=new Map(),policy={revision:'r1',tools:['products'],operations:[],policy:{}};
 let active=true,current=true,limited=false,verified=0,reserved=0,authorized=0;
 const enrollment={fingerprint:'a'.repeat(64),active:true,site:'store',device:'pc',generation:'g1',notAfter:Date.now()+300000};
 const readState=({employeeId})=>({employeeId,status:active?'ACTIVE':'INACTIVE',employmentGeneration:'g1',permissionRevision:policy.revision});
 const authority={key,tenant:'hc',audience:'tools',preflight:()=>true,isCurrent:()=>current,verifyCaller:()=>current,readEnrollment:()=>({...enrollment}),consumeNonce:n=>{if(nonces.has(n))return false;nonces.add(n);return true},reserveLogin:({pin,ip})=>{reserved++;assert.equal(ip,'device:hc:store:pc');return !limited},legacyIdentity:{verifyPin:pin=>{verified++;if(pin!=='0123')throw Object.assign(Error(),{status:401});return {id:'42',canLookup:true,canApprove:false}},authorize:id=>{authorized++;return {id,canLookup:active}}},admitLogin:({employeeId})=>employeeId==='42'&&active,employeePersonalPinSession:{preflight:()=>true,handle:async context=>{assert.deepEqual(context.verifiedGateway.device,{site:'store',device:'pc',generation:'g1'});if(context.path==='/HobbyCorner/private/employee/personal/unlock')return {status:200,body:JSON.stringify({status:'UNLOCKED',employee:{employeeId:'42',name:'Mina'},expiresAt:Date.now()+600000}),cookie:'__Secure-hc-personal='+'P'.repeat(43)+'; Path=/HobbyCorner/private/employee/personal/; Max-Age=600; Secure; HttpOnly; SameSite=Strict'};if(context.path==='/HobbyCorner/private/employee/personal/session')return {status:200,body:JSON.stringify({status:'AUTHORIZED',employee:{employeeId:'42',name:'Mina'},expiresAt:Date.now()+600000}),cookie:''};return {status:200,body:'{"status":"LOCKED"}',cookie:'__Secure-hc-personal=; Path=/HobbyCorner/private/employee/personal/; Max-Age=0; Secure; HttpOnly; SameSite=Strict'};}},close:()=>{},store:{insert:r=>{rows.set(r.key,structuredClone(r));return true},get:k=>structuredClone(rows.get(k)??null),readCurrent:(k,s)=>{const r=rows.get(k);return {record:structuredClone(r??null),state:r?readState({employeeId:r.employeeId}):null,idleMs:900000}},touch:()=>false,expireIfDue:k=>{rows.get(k).revoked=true;return true},revoke:k=>{rows.get(k).revoked=true;return true}},continuousSession:{readState,loadPermissions:()=>structuredClone(policy),readIdleMs:()=>900000}};
 assert.equal(await createGatewayPinRuntime({enabled:false}),null);
 await assert.rejects(createGatewayPinRuntime({enabled:true,deployment,authority:{...authority,preflight:()=>false},security}));
 const pinRuntime=await createGatewayPinRuntime({enabled:true,deployment,authority,security});const server=createCommissioningDashboard({pinRuntime});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const origin='http://127.0.0.1:'+server.address().port;
 const signed=(path,method='GET',body='',cookie='')=>{const h=gateway.signHcGatewayPinRequest({key,method,path,body:Buffer.from(body),cookie,enrollment});return fetch(origin+path,{method,headers:{...h,...(body?{'content-type':'application/json'}:{}),...(cookie?{cookie}:{})},...(body?{body}:{})})};
 const dashboard=await fetch(origin+'/HobbyCorner/');assert.equal(dashboard.status,200);assert.match(await dashboard.text(),/id=\"employee-pin\"/);assert.match(dashboard.headers.get('content-security-policy'),/script-src 'sha256-/);
 assert.equal((await fetch(origin+base)).status,403);assert.equal((await fetch(origin+base+'/login',{method:'POST',headers:{'content-type':'application/json'},body:'{"pin":"0123"}'})).status,403);assert.equal(verified,0);
 assert.equal((await signed(base)).status,401);
 assert.equal((await signed(base+'/login','POST','{"employeeId":"42","pin":"0123"}')).status,400);assert.equal(verified,0);
 limited=true;assert.equal((await signed(base+'/login','POST','{"pin":"0123"}')).status,429);assert.equal(verified,0);limited=false;
 assert.equal((await signed(base+'/login','POST','{"pin":"9999"}')).status,401);assert.equal(verified,1);
 const login=await signed(base+'/login','POST','{"pin":"0123"}');assert.equal(login.status,200);const set=login.headers.get('set-cookie');assert.match(set,/^__Secure-hc-session=[A-Za-z0-9_-]{43}; Path=\/HobbyCorner\/; Secure; HttpOnly; SameSite=Strict$/);
 const cookie=set.split(';')[0],body=await login.json();assert.deepEqual(body.session.tools,['products']);assert.equal(body.session.employeeId,'42');assert.equal(body.token,undefined);assert.equal(verified,2);assert.equal(reserved,3);assert.equal(authorized,1);
 const status=await signed(base,'GET','',cookie);assert.equal(status.status,200);assert.equal((await status.json()).session.employeeId,'42');
 const personalBase='/HobbyCorner/private/employee/personal',unlock=await signed(personalBase+'/unlock','POST','{"pin":"0123"}',cookie);assert.equal(unlock.status,200);assert.match(unlock.headers.get('set-cookie'),/^__Secure-hc-personal=/);assert.equal((await unlock.json()).status,'UNLOCKED');
 const personalCookie=unlock.headers.get('set-cookie').split(';')[0],personalStatus=await signed(personalBase+'/session','GET','',cookie+'; '+personalCookie);assert.equal(personalStatus.status,200);assert.equal((await personalStatus.json()).status,'AUTHORIZED');
 const personalLogout=await signed(personalBase+'/logout','POST','{}',cookie+'; '+personalCookie);assert.equal(personalLogout.status,200);assert.match(personalLogout.headers.get('set-cookie'),/Max-Age=0/);
 assert.equal((await signed(base+'/login','POST','{"pin":"0123"}',cookie)).status,409);assert.equal(verified,2);
 assert.equal((await fetch(origin+'/HobbyCorner/tools/product-manager/api/hc/v1/products/P',{headers:{cookie}})).status,503);
 assert.equal((await signed(base+'/logout','POST','',cookie)).status,200);assert.equal((await signed(base,'GET','',cookie)).status,401);
 const next=await signed(base+'/login','POST','{"pin":"0123"}');assert.equal(next.status,200);const nextCookie=next.headers.get('set-cookie').split(';')[0];
 active=false;assert.equal((await signed(base,'GET','',nextCookie)).status,401);active=true;
 current=false;assert.equal((await signed(base,'GET','',nextCookie)).status,403);
 assert.equal((await fetch(origin+'/HobbyCorner/')).status,200);
 if(process.env.HC_PIN_BROWSER_PYTHON){
  // Test-only HTTPS gateway: sign exact approved route requests for a synthetic
  // admitted device. No production gateway, enrollment, secret or PIN used.
  current=true;active=true;const dir=await mkdtemp(join(tmpdir(),'hc-pin-browser-'));
  const kp=join(dir,'key.pem'),cp=join(dir,'cert.pem');
  await exec('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',kp,'-out',cp,'-days','1','-subj','/CN=localhost']);
  const tls={key:await readFile(kp),cert:await readFile(cp)};
  const proxy=allowed=>httpsServer(tls,async(req,res)=>{
   try{const path=req.url,headers={};const chunks=[];for await(const c of req)chunks.push(c);const body=Buffer.concat(chunks);
    if([base,base+'/login',base+'/logout'].includes(path)&&allowed){
     const cookie=req.headers.cookie??'';Object.assign(headers,gateway.signHcGatewayPinRequest({key,method:req.method,path,body,cookie,enrollment}));if(cookie)headers.cookie=cookie;if(body.length)headers['content-type']='application/json';
    }
    const r=await fetch(origin+path,{method:req.method,headers,redirect:'manual',...(body.length?{body}:{})});
    const out=Object.fromEntries(r.headers);delete out['transfer-encoding'];delete out['content-length'];delete out['content-encoding'];
    res.writeHead(r.status,out);res.end(Buffer.from(await r.arrayBuffer()));
   }catch{res.writeHead(503);res.end('Unavailable')}
  });
  const admitted=proxy(true),denied=proxy(false);
  try{await Promise.all([admitted,denied].map(s=>new Promise(r=>s.listen(0,'127.0.0.1',r))));
   const url=s=>'https://127.0.0.1:'+s.address().port;
   const result=await exec(process.env.HC_PIN_BROWSER_PYTHON,['shared-web/gateway-pin-browser.py',url(admitted),url(denied)],{timeout:90000});assert.match(result.stdout,/PIN_BROWSER_DESKTOP_MOBILE_AND_DENIED_PASS/);t.diagnostic(result.stdout.trim());
  }finally{await Promise.all([admitted,denied].map(s=>new Promise(r=>s.close(r))));await rm(dir,{recursive:true,force:true})}
 }
});
