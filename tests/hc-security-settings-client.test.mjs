import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createHcSecuritySettingsClient} from '../shared-web/security-settings-client.mjs';
import {securitySettingsScript,securitySettingsHash} from '../shared-web/security-settings-shell.mjs';
import {createPublicMounts} from '../shared-web/public-mounts.mjs';
const now=1000,revision=randomUUID(),previewId=randomUUID(),changeId=randomUUID(),roleId=randomUUID();
const rule={toolId:'products',operationId:'catalog.product.read',scope:{tenant:'hobby-corner',environment:'test',location:'shop',resourceType:'product',resourceId:'P-1',field:'name'},kind:'grant',expiresAt:null};
const document={roles:[{id:roleId,label:'Manager',active:true,rules:[rule]}],memberships:[{employeeId:'42',roleId}],individual:[]};
const roles={status:'OK',revision,document};
const authenticated={status:'AUTHENTICATED',owner:'Owner',expiresAt:10000};
const options={status:'OK',revision,registryRevision:'registry-2',employees:[{employeeId:'42',label:'Fixture employee'}],rules:[rule]};
const response=(status,p)=>({status,json:async()=>p});
const rig=handler=>{const calls=[],client=createHcSecuritySettingsClient({now:()=>now,randomId:()=>changeId,fetchImpl:async(path,init)=>{const route=path.split('/private/security/')[1];calls.push({path:route,init});return handler(route,init)}});return {calls,client}};

test('unauthenticated load checks only the separate Owner session and never calls device endpoints',async()=>{
 const {client,calls}=rig(()=>response(401,{status:'SESSION_REQUIRED'}));
 assert.deepEqual(await client.load(),{owner:{status:'SESSION_REQUIRED'},roles:{status:'SESSION_REQUIRED'}});
 assert.deepEqual(calls.map(x=>x.path),['owner/session']);
 assert.equal((await client.roles()).status,'SESSION_REQUIRED');
 assert.equal(calls.length,1);
});

test('Owner password session and role choices use exact same-origin contract without exposing a token',async()=>{
 const {client,calls}=rig((path,init)=>{
  if(path==='owner/session')return response(401,{status:'SESSION_REQUIRED'});
  if(path==='owner/login')return response(200,authenticated);
  if(path==='roles')return response(200,roles);
  if(path==='role/options')return response(200,options);
  throw Error('unexpected '+path);
 });
 assert.equal((await client.load()).owner.status,'SESSION_REQUIRED');
 assert.deepEqual(await client.ownerLogin('fixture-password'),authenticated);
 assert.deepEqual(await client.roles(),roles);
 assert.deepEqual(await client.roleOptions(),options);
 const login=calls.find(x=>x.path==='owner/login');assert.equal(login.init.method,'POST');assert.equal(login.init.credentials,'same-origin');assert.equal(JSON.parse(login.init.body).password,'fixture-password');
 assert.ok(calls.every(x=>x.init.redirect==='error'&&x.init.cache==='no-store'));
 assert.ok(!JSON.stringify(await client.ownerLogin('fixture-password')).toLowerCase().includes('token'));
 assert.equal((await client.ownerLogin('x'.repeat(513))).status,'INVALID');
});

test('role preview retains server scope, confirm and receipt require verified readback',async()=>{
 let changed=false;
 const intent={kind:'role.update',target:roleId,value:{label:'Manager',rules:[rule]},expectedRevision:revision,reason:'Test role contract'};
 const {client,calls}=rig((path,init)=>{
  if(path==='owner/login'||path==='owner/session')return response(200,authenticated);
  if(path==='role/preview')return response(200,{status:'PREVIEW',previewId,expiresAt:2000,intent:JSON.parse(init.body),affectedCount:1});
  if(path==='role/confirm'){changed=true;return response(200,{status:'COMMITTED',changeId,affected:[{employeeId:'42',revision:'revision-2'}]})}
  if(path==='role/change-status')return response(200,{status:'VERIFIED_RECEIPT',receipt:{status:'COMMITTED',changeId,affected:[{employeeId:'42',revision:'revision-2'}]}});
  if(path==='roles')return response(200,changed?{...roles,revision:randomUUID()}:roles);
  throw Error('unexpected '+path);
 });
 await client.ownerLogin('fixture-password');
 assert.equal((await client.requestPreview('role',intent)).status,'PREVIEW');
 assert.equal(JSON.parse(calls.find(x=>x.path==='role/preview').init.body).value.rules[0].scope.environment,'test');
 assert.equal((await client.confirm()).status,'COMMITTED_REPORTED');
 assert.equal((await client.inspect()).status,'RECEIPT_VERIFIED');
 assert.equal(calls.at(-1).path,'roles');
 assert.equal(client.getUncertain(),null);
});

test('expired or revoked Owner session prevents subsequent role operations',async()=>{
 const {client,calls}=rig((path)=>path==='owner/login'?response(200,authenticated):response(401,{status:'SESSION_REQUIRED'}));
 await client.ownerLogin('fixture-password');
 assert.equal((await client.roles()).status,'SESSION_REQUIRED');
 assert.equal(client.getOwner(),null);
 assert.equal(calls.at(-1).path,'roles');
});

test('exact Settings module parses and only the Settings mount receives Owner API access',()=>{
 const mounts=createPublicMounts();
 for(const [path,page] of mounts){if(path==='/admin/settings/'){assert.ok(page.csp.includes(securitySettingsHash));assert.ok(page.body.includes(securitySettingsScript));assert.ok(page.csp.includes('/private/security/owner/login'));assert.ok(!page.csp.includes('/private/security/device/'))}else assert.ok(!page.csp.includes('/private/security/'))}
});

test('invalid Owner password is not misreported as disconnected service',async()=>{const {client}=rig(()=>response(401,{status:'NOT_VERIFIED'}));assert.equal((await client.ownerLogin('fixture-wrong-password')).status,'NOT_VERIFIED');assert.equal(client.getOwner(),null)});
