import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {createHcGatewayPinAdmission,signHcGatewayPinRequest} from '../services/security/hcGatewayPinAdmission.mjs';
import {createHcGatewayPinHandler} from '../services/security/hcGatewayPinHandler.mjs';
const deployment={projectId:'bb6eb74e-5990-44d0-abb5-d65ed89e4154',environmentId:'64f32196-52c6-4f42-a299-406e181adde8'},base='/HobbyCorner/private/session';
test('native HTTP mount preserves public handler and admits only signed PIN requests',async()=>{
 const key=randomBytes(32),used=new Set(),e={fingerprint:'a'.repeat(64),active:true,site:'store',device:'pc',generation:'g1',notAfter:Date.now()+60000};let calls=0,last;
 const admission=createHcGatewayPinAdmission({enabled:true,environment:'test',deployment,key,readEnrollment:()=>({...e}),consumeNonce:n=>{if(used.has(n))return false;used.add(n);return true},isCurrent:()=>true});
 const mount=createHcGatewayPinHandler({admission,handleSession:async(req,res)=>{calls++;last=req;assert.ok(await admission.admitHost(req));assert.equal(req.headers.host,'timcorp-projects.com');assert.equal(req.headers['x-forwarded-user'],undefined);const chunks=[];for await(const c of req)chunks.push(c);if(req.url.endsWith('/login'))assert.equal(Buffer.concat(chunks).toString(),'{"pin":"0123"}');res.writeHead(200,{'Cache-Control':'no-store'});res.end('session-handler');}});
 const server=createServer(async(req,res)=>{if(!await mount(req,res)){res.writeHead(200);res.end('public-handler')}});await new Promise(r=>server.listen(0,'127.0.0.1',r));const root='http://127.0.0.1:'+server.address().port;
 const call=(path,options)=>fetch(root+path,options),sign=(method,path,body=Buffer.alloc(0),cookie='')=>signHcGatewayPinRequest({key,method,path,body,cookie,enrollment:e});
 try{
  assert.equal(await (await call('/HobbyCorner/')).text(),'public-handler');
  assert.equal((await call(base+'/login',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"pin":"0123"}'})).status,403);
  const body='{"pin":"0123"}',h=sign('POST',base+'/login',Buffer.from(body));
  assert.equal((await call(base+'/login',{method:'POST',headers:{...h,'Content-Type':'application/json','x-forwarded-user':'forged'},body})).status,200);
  assert.equal(await admission.admitHost(last),null);
  assert.equal((await call(base+'/login',{method:'POST',headers:{...h,'Content-Type':'application/json'},body})).status,403);
  const tamper=sign('POST',base+'/login',Buffer.from(body));assert.equal((await call(base+'/login',{method:'POST',headers:{...tamper,'Content-Type':'application/json'},body:'{"pin":"9999"}'})).status,403);
  assert.equal((await call(base,{headers:sign('GET',base)})).status,200);
  assert.equal((await call(base+'/logout',{method:'POST',headers:sign('POST',base+'/logout')})).status,200);
  assert.equal((await call(base+'/logout',{method:'GET'})).status,405);
  e.active=false;assert.equal((await call(base,{headers:{'x-hc-gateway-proof':'fake','x-hc-gateway-signature':'0'.repeat(64)}})).status,403);assert.equal(calls,3);
 }finally{await new Promise(r=>server.close(r))}
});

test('native HTTP mount admits the exact Employee Home PIN exchange',async()=>{
 const key=randomBytes(32),used=new Set(),e={fingerprint:'b'.repeat(64),active:true,site:'store',device:'pc',generation:'g1',notAfter:Date.now()+60000};let calls=0;
 const admission=createHcGatewayPinAdmission({enabled:true,environment:'test',deployment,key,readEnrollment:()=>({...e}),consumeNonce:n=>{if(used.has(n))return false;used.add(n);return true},isCurrent:()=>true});
 const mount=createHcGatewayPinHandler({admission,handleSession:async(req,res)=>{calls++;const chunks=[];for await(const c of req)chunks.push(c);const body=Buffer.concat(chunks).toString();if(req.url.endsWith('/unlock'))assert.equal(body,'{"pin":"0123"}');if(req.url.endsWith('/logout')&&req.url.includes('/personal/'))assert.equal(body,'{}');res.writeHead(200,{'Cache-Control':'no-store'});res.end('employee-personal-handler')}});
 const server=createServer(async(req,res)=>{if(!await mount(req,res)){res.writeHead(200);res.end('public-handler')}});await new Promise(r=>server.listen(0,'127.0.0.1',r));const root='http://127.0.0.1:'+server.address().port,shared='__Secure-hc-session='+'S'.repeat(43),personal='__Secure-hc-personal='+'P'.repeat(43),both=shared+'; '+personal;
 const call=(path,options)=>fetch(root+path,options),sign=(method,path,body,cookie)=>signHcGatewayPinRequest({key,method,path,body,cookie,enrollment:e});
 try{
  const body='{"pin":"0123"}',path='/HobbyCorner/private/employee/personal/unlock',h=sign('POST',path,Buffer.from(body),shared);
  assert.equal((await call(path,{method:'POST',headers:{...h,cookie:shared,'Content-Type':'application/json'},body})).status,200);
  const statusPath='/HobbyCorner/private/employee/personal/session';
  assert.equal((await call(statusPath,{headers:{...sign('GET',statusPath,Buffer.alloc(0),both),cookie:both}})).status,200);
  const logoutPath='/HobbyCorner/private/employee/personal/logout',logout='{}';
  assert.equal((await call(logoutPath,{method:'POST',headers:{...sign('POST',logoutPath,Buffer.from(logout),both),cookie:both,'Content-Type':'application/json'},body:logout})).status,200);
  assert.equal((await call(statusPath,{headers:{...sign('GET',statusPath,Buffer.alloc(0),personal),cookie:personal}})).status,403);
  assert.equal((await call(statusPath,{headers:{...sign('GET',statusPath,Buffer.alloc(0),shared+'; '+personal+'; '+personal),cookie:shared+'; '+personal+'; '+personal}})).status,403);
  assert.equal(calls,3);
 }finally{await new Promise(r=>server.close(r))}
});
