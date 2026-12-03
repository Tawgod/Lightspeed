import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {startHcPinOnlyToolDevelopment} from './fixtures/hcPinOnlyToolDevelopment.mjs';
import {startDevelopmentPinFixture} from '../.timeclock-source/timeclock/management/development-pin-fixture.mjs';
import {createAlphaPrivateBindings,createAlphaPrivateHost} from '../.core-source/services/lightspeed/alphaPrivateHost.mjs';
const deployment={projectId:'bb6eb74e-5990-44d0-abb5-d65ed89e4154',environmentId:'64f32196-52c6-4f42-a299-406e181adde8'};
const origin='https://private.example.invalid';
const policy=(revision,tools)=>({revision,tools,operations:['catalog.product.read'],policy:{toolPolicies:Object.fromEntries(tools.map(tool=>[tool,{operations:['catalog.product.read'],policy:{fields:['name']}}]))}});
async function rig(){
 let site='store',generation='g1',admitted=true;
 const bindings=createAlphaPrivateBindings({origin,tenant:'hc-development-fixture',audience:'hc-dev-fixture',admitHost:()=>admitted?{site,device:site+'-pc',generation}:null});
 const app=await startHcPinOnlyToolDevelopment({enabled:true,environment:'test',deployment,bindings,startIdentityFixture:startDevelopmentPinFixture,
  assignedPolicies:{'91001':policy('ordinary',['products']),'91002':policy('manager',['products','scanner','count']),'91003':{revision:'restricted',tools:[],operations:[],policy:{toolPolicies:{}}}},
  admitLogin:()=>true,createAlphaPrivateHost,renderTool:({res,tool})=>{res.writeHead(200);res.end(JSON.stringify({tool}))}});
 async function call(path,{method='GET',body,cookie}={}){
  const raw=body===undefined?null:JSON.stringify(body),req=Readable.from(raw===null?[]:[Buffer.from(raw)]);
  Object.assign(req,{url:path,method,headers:{host:'private.example.invalid',...(method==='POST'?{origin}:{}),...(cookie?{cookie}:{}),...(raw===null?{}:{'content-type':'application/json','content-length':String(Buffer.byteLength(raw))})}});
  const res={headersSent:false,writeHead(status,headers={}){this.status=status;this.headers=headers;this.headersSent=true},end(body){this.body=body},destroy(){throw Error('unexpected response failure')}};
  await app.handler(req,res);return {status:res.status,headers:res.headers,body:JSON.parse(res.body)};
 }
 return {app,call,login:(id,pin=app.fixturePin(id))=>call('/private/session/login',{method:'POST',body:{employeeId:id,pin}}),home:()=>site='home',rotate:()=>generation='g2',withdrawHost:()=>admitted=false};
}
const cookie=r=>r.headers['Set-Cookie'].split(';')[0];
test('PIN-only fixture provides same roster, session, and tool authorization without a provider',async()=>{
 const x=await rig();try{
  const roster=await x.call('/private/session/roster');assert.equal(roster.status,200);assert.deepEqual(roster.body.profiles.map(p=>p.employeeId),['91001','91002','91003']);
  assert.equal((await x.call('/tools/product-manager/')).status,401);
  const login=await x.login('91001');assert.equal(login.status,200);const c=cookie(login);
  assert.equal((await x.call('/private/session',{cookie:c})).status,200);
  assert.equal((await x.call('/tools/product-manager/',{cookie:c})).status,200);
  assert.equal((await x.call('/tools/product-scanner/',{cookie:c})).status,403);
  assert.equal((await x.call('/tools/inventory-counting/',{cookie:c})).status,403);
  assert.equal((await x.call('/tools/product-manager/api/hc/v1/products/P',{cookie:c})).status,503);
  assert.equal(x.app.metrics().statusReads,0);
  assert.equal((await x.call('/private/session/logout',{method:'POST',cookie:c})).status,200);
  assert.equal((await x.call('/tools/product-manager/',{cookie:c})).status,401);
 }finally{await x.app.close()}
});
test('manager and restricted policy differ; device and employment withdrawal deny',async()=>{
 const x=await rig();try{
  const l=await x.login('91002');assert.equal(l.status,200);const c=cookie(l);
  for(const tool of ['product-manager','product-scanner','inventory-counting'])assert.equal((await x.call('/tools/'+tool+'/',{cookie:c})).status,200);
  x.home();assert.equal((await x.call('/tools/product-manager/',{cookie:c})).status,401);
  const r=await x.login('91003');assert.equal(r.status,200);assert.equal((await x.call('/tools/product-manager/',{cookie:cookie(r)})).status,403);
  assert.equal(x.app.withdrawEmployee('91003'),true);
  assert.equal((await x.call('/private/session',{cookie:cookie(r)})).status,401);
  assert.equal((await x.login('91003')).status,401);
  x.withdrawHost();assert.equal((await x.call('/private/session/roster')).status,403);
 }finally{await x.app.close()}
});
test('disabled and invalid target fail before opening identity',async()=>{
 let calls=0;const startIdentityFixture=()=>{calls++;throw Error('unexpected fixture')};
 assert.equal(await startHcPinOnlyToolDevelopment({enabled:false,environment:'test',startIdentityFixture}),null);
 assert.equal(await startHcPinOnlyToolDevelopment({enabled:true,environment:'production',startIdentityFixture}),null);
 await assert.rejects(startHcPinOnlyToolDevelopment({enabled:true,environment:'test',deployment:{...deployment,projectId:'c9c7d020-6fce-4b53-b308-8e7034c0b046'},startIdentityFixture}),/Explicit isolated PIN-only host/);
 assert.equal(calls,0);
});
