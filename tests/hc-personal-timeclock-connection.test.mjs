import test from 'node:test';
import assert from 'node:assert/strict';
import {createHcEmployeePersonalPinSession} from '../services/security/hcEmployeePersonalPinSession.mjs';
import {createHcPersonalTimeclockClient} from '../services/security/hcPersonalTimeclockClient.mjs';
test('existing PIN gate calls owner service with verified subject only, expires and denies actor injection',async()=>{
 let now=1000,record=null,reads=0,checks=0;
 const token=Buffer.alloc(32,7).toString('base64url'),client=createHcPersonalTimeclockClient({serviceSecret:'fixture-only-secret-long-enough-for-test',now:()=>now,fetchImpl:async(url,opt)=>{
  reads++;assert.equal(url,'https://timeclock-production-2bfa.up.railway.app/api/timeclock/integrations/personal/operation');
  assert.deepEqual(JSON.parse(opt.body),{employeeId:'7',operation:'read',deadline:7500,input:{}});
  return new Response(JSON.stringify({status:'AUTHORIZED',data:{schema:'hc.timeclock.employee-attendance/1',clockedIn:false}}),{status:200});
 }});
 const gate=createHcEmployeePersonalPinSession({now:()=>now,randomToken:()=>token,store:{insert:async r=>{record={...r};return true},get:async()=>record,revoke:async()=>{record.revoked=true;return true}},verifyIngress:async()=>({employeeId:'7',webSessionId:'s'.repeat(43)}),verifyActiveEmployee:async id=>({employeeId:id,name:'Fixture'}),authenticatePin:async pin=>{checks++;assert.equal(pin,'0123');return {status:'VERIFIED',employee:{employeeId:'7',name:'Fixture'}}},runOperation:client.execute});
 const context={method:'POST',path:'/HobbyCorner/private/employee/personal/unlock',query:'',body:'{"pin":"0123"}',cookie:'',requestOrigin:'https://timcorp-projects.com',contentType:'application/json',verifiedGateway:{device:{site:'store',device:'pin-only',generation:'launch-v1'},deadline:9000,proof:null}};
 const op=(input,cookie='__Secure-hc-personal='+token)=>gate.handle({...context,path:'/HobbyCorner/private/employee/personal/operation',cookie,body:JSON.stringify(input)});
 assert.equal((await op({operation:'read',input:{}},'')).status,401);
 assert.equal((await gate.handle(context)).status,200);assert.equal(checks,1);
 assert.equal((await op({operation:'read',input:{employeeId:'8'}})).status,400);assert.equal(reads,0);
 const r=await op({operation:'read',input:{}});assert.equal(r.status,200);assert.equal(JSON.parse(r.body).data.clockedIn,false);assert.equal(reads,1);
 now=601000;assert.equal((await op({operation:'read',input:{}})).status,401);assert.equal(reads,1);
});
