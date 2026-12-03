import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createHcExistingPinIdentity} from '../services/security/hcExistingPinIdentity.mjs';
import {createHcHostedSessionOwner,createHcHostedBrowserSession} from '../services/security/hcHostedBrowserSession.mjs';
const origin='https://timcorp-projects.com',deployment={projectId:'bb6eb74e-5990-44d0-abb5-d65ed89e4154',environmentId:'64f32196-52c6-4f42-a299-406e181adde8'},id='9007199254740993';
function rig(){
 let caller=true,device=true,allowed=true,employeeAllowed=true,active=true,revision='p1',site='store',row=null,wrong=false,identityId=id;
 const calls={limit:0,pin:0,active:0,insert:0,touch:0},scope=()=>({tenant:'hc',environment:'test',site,device:site+'-pc',audience:'tools',generation:'g1'});
 const identity=createHcExistingPinIdentity({enabled:true,verifyCaller:()=>caller,reserveLogin:({pin,ip})=>{calls.limit++;assert.equal(pin.length,4);assert.equal(ip,'device:hc:'+site+':'+site+'-pc');return allowed},legacyIdentity:{verifyPin:pin=>{calls.pin++;if(pin!=='0123'||wrong)throw Object.assign(Error('denied'),{status:401});return {id:identityId,canLookup:true,canApprove:true}},authorize:employeeId=>{calls.active++;if(!active)throw Object.assign(Error('denied'),{status:403});return {id:employeeId,canLookup:true,canApprove:true}}}});
 const state=()=>({employeeId:id,status:active?'ACTIVE':'INACTIVE',employmentGeneration:'e1',permissionRevision:revision});
 const policy=()=>({revision,tools:['products'],operations:['catalog.product.read'],policy:{toolPolicies:{products:{operations:['catalog.product.read'],policy:{fields:['name']}}}}});
 const owner=createHcHostedSessionOwner({enabled:true,environment:'test',deployment,origin,pinOnly:true,identity,verifyContext:()=>device?scope():null,verifyHostAdmission:()=>device,admitLogin:({employeeId})=>employeeAllowed&&employeeId===id,close:()=>{},now:()=>1000000,store:{insert:r=>{calls.insert++;row=structuredClone(r);return true},get:()=>structuredClone(row),readCurrent:()=>({record:structuredClone(row),state:state(),idleMs:900000}),touch:()=>{calls.touch++;return true},expireIfDue:()=>true,revoke:()=>{row.revoked=true;return true}},continuousSession:{readState:state,loadPermissions:policy,readIdleMs:()=>900000}});
 async function invoke(route,method,body,cookie,options={}){
  const raw=body===undefined?null:JSON.stringify(body),req=Readable.from(raw===null?[]:[Buffer.from(raw)]);
  Object.assign(req,{url:options.url??'/HobbyCorner/private/session'+(route==='status'?'':route==='listProfiles'?'/roster':'/'+route),method,headers:{host:options.host??'timcorp-projects.com',...(method==='POST'?{origin:options.origin??origin}:{}),...(cookie?{cookie}:{}),...(raw===null?{}:{'content-type':'application/json','content-length':String(Buffer.byteLength(raw))})}});
  const res={writeHead(status,headers){this.status=status;this.headers=headers},end(body){this.body=JSON.parse(body)}};
  await owner.browserSession[route](req,res);return res;
 }
 return {owner,calls,invoke,login:(body={pin:'0123'},options)=>invoke('login','POST',body,null,options),block:()=>allowed=false,outage:()=>caller=false,withdraw:()=>device=false,denyEmployee:()=>employeeAllowed=false,deactivate:()=>active=false,changePolicy:()=>revision='p2',home:()=>site='home',badId:()=>identityId=9007199254740992,row:()=>row};
}
test('permanent PIN-only login uses existing limiter and canonical identity, no roster or vendor credentials',async()=>{
 const x=rig(),r=await x.login();assert.equal(r.status,200);assert.equal(r.body.session.employeeId,id);assert.deepEqual(r.body.session.tools,['products']);assert.match(r.headers['Set-Cookie'],/^__Secure-hc-session=[A-Za-z0-9_-]{43}; Path=\/HobbyCorner\/; Secure; HttpOnly; SameSite=Strict$/);assert.equal(r.body.token,undefined);const c=r.headers['Set-Cookie'].split(';')[0];
 assert.equal((await x.invoke('status','GET',undefined,c)).status,200);assert.equal((await x.invoke('listProfiles','GET')).status,404);
 assert.deepEqual(x.calls,{limit:1,pin:1,active:1,insert:1,touch:0});
 const end=await x.invoke('logout','POST',undefined,c);assert.equal(end.status,200);assert.match(end.headers['Set-Cookie'],/Path=\/HobbyCorner\/.*Max-Age=0$/);assert.equal((await x.invoke('status','GET',undefined,c)).status,401);
});
test('wrong origin, host, prefix, unadmitted device and client-supplied employee ID deny before PIN',async()=>{
 const x=rig();assert.equal((await x.login({pin:'0123'},{origin:'https://other.invalid'})).status,403);assert.equal((await x.login({pin:'0123'},{host:'preview.invalid'})).status,403);assert.equal((await x.login({pin:'0123'},{url:'/private/session/login'})).status,404);assert.equal((await x.login({pin:'0123',employeeId:id})).status,400);x.withdraw();assert.equal((await x.login()).status,403);assert.equal(x.calls.limit,0);assert.equal(x.calls.pin,0);
});
test('existing limiter before PIN; wrong PIN, caller outage, unassigned employee and invalid canonical ID fail closed',async()=>{
 const a=rig();a.block();assert.equal((await a.login()).status,429);assert.equal(a.calls.pin,0);
 const b=rig();assert.equal((await b.login({pin:'0000'})).status,401);assert.equal(b.calls.limit,1);assert.equal(b.calls.insert,0);
 const c=rig();c.outage();assert.equal((await c.login()).status,503);assert.equal(c.calls.limit,0);
 const d=rig();d.denyEmployee();assert.equal((await d.login()).status,401);assert.equal(d.calls.insert,0);
 const e=rig();e.badId();assert.equal((await e.login()).status,503);assert.equal(e.calls.insert,0);
});
test('cookie is not usable on another device; current policy and employment withdrawal deny',async()=>{
 const x=rig(),r=await x.login(),c=r.headers['Set-Cookie'].split(';')[0];x.home();assert.equal((await x.invoke('status','GET',undefined,c)).status,401);
 const y=rig(),s=await y.login(),d=s.headers['Set-Cookie'].split(';')[0];y.changePolicy();assert.equal((await y.invoke('status','GET',undefined,d)).status,401);
 const z=rig(),t=await z.login(),e=t.headers['Set-Cookie'].split(';')[0];z.deactivate();assert.equal((await z.invoke('status','GET',undefined,e)).status,401);
});
test('PIN-only mode cannot mount on preview origin or production scope',()=>{
 const o={enabled:true,environment:'test',deployment,privateOrigin:'https://preview.invalid',verifyHostAdmission:()=>true,session:{login(){},verify(){},logout(){}},pinOnly:true};
 assert.throws(()=>createHcHostedBrowserSession(o));assert.equal(createHcHostedBrowserSession({...o,environment:'production'}),null);
});
