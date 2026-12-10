import test from 'node:test';
import assert from 'node:assert/strict';
import {createHcEmployeePersonalPinSession,createHcEmployeePersonalPinAttempts} from '../services/security/hcEmployeePersonalPinSession.mjs';

const bound={employeeId:'7',webSessionId:'w'.repeat(32)};
const context=(overrides={})=>({
 method:'POST',path:'/HobbyCorner/private/employee/personal/unlock',query:'',
 body:JSON.stringify({pin:'0123'}),cookie:'',
 requestOrigin:'https://timcorp-projects.com',contentType:'application/json',verifiedGateway:{device:{site:'store',device:'pc',generation:'g1'},deadline:9000,proof:null},...overrides
});
function rig({pinEmployeeId='7',allow=true}={}){
 let time=1000;
 const sessions=new Map(),calls={verify:0,active:0,reserve:0};
 const store={
  insert:async x=>{if(sessions.has(x.key))return false;sessions.set(x.key,{...x});return true},
  get:async key=>sessions.get(key)??null,
  revoke:async key=>{const x=sessions.get(key);if(!x)return false;x.revoked=true;return true}
 };
 const gate=createHcEmployeePersonalPinSession({
  verifyPin:async pin=>{calls.verify++;return pin==='0123'?{employeeId:pinEmployeeId,name:'Mina'}:null},
  verifyActiveEmployee:async id=>{calls.active++;return id==='7'?{employeeId:'7',name:'Mina'}:null},
  verifyIngress:async()=>({...bound}),attempts:{reserve:async({pin,deviceKey})=>{calls.reserve++;assert.match(pin,/^[0-9]{4}$/);assert.ok(typeof deviceKey==='string'&&deviceKey.length>0);return allow}},store,
  now:()=>time,randomToken:()=>Buffer.alloc(32,7).toString('base64url')
 });
 return {gate,sessions,calls,setTime:x=>time=x};
}

test('re-verifies the current employee PIN and binds an exact ten-minute page session',async()=>{
 const x=rig(),r=await x.gate.handle(context()),body=JSON.parse(r.body);
 assert.equal(r.status,200);assert.equal(body.status,'UNLOCKED');assert.equal(body.employee.employeeId,'7');
 assert.equal(body.expiresAt,601000);assert.match(r.cookie,/HttpOnly/);assert.match(r.cookie,/SameSite=Strict/);
 assert.match(r.cookie,/Max-Age=600/);assert.equal(x.sessions.size,1);
 assert.deepEqual(x.calls,{verify:1,active:0,reserve:1});
});

test('wrong PIN or a PIN for another employee never creates a page session',async()=>{
 const wrong=rig(),bad=await wrong.gate.handle(context({body:JSON.stringify({pin:'9999'})}));
 assert.equal(bad.status,401);assert.equal(wrong.sessions.size,0);
 const other=rig({pinEmployeeId:'8'}),mismatch=await other.gate.handle(context());
 assert.equal(mismatch.status,401);assert.equal(other.sessions.size,0);
});

test('status expires at ten minutes and logout clears the browser cookie',async()=>{
 const x=rig(),unlock=await x.gate.handle(context()),token=unlock.cookie.match(/__Secure-hc-personal=([^;]+)/)[1];
 const statusCtx={...context(),method:'GET',path:'/HobbyCorner/private/employee/personal/session',body:'',cookie:'__Secure-hc-personal='+token};
 assert.equal(JSON.parse((await x.gate.handle(statusCtx)).body).status,'AUTHORIZED');
 x.setTime(601000);const expired=await x.gate.handle(statusCtx);
 assert.equal(expired.status,401);assert.equal(JSON.parse(expired.body).status,'LOCKED');
 const logout=await x.gate.handle({...context(),path:'/HobbyCorner/private/employee/personal/logout',body:'{}',cookie:'__Secure-hc-personal='+token});
 assert.equal(logout.status,200);assert.match(logout.cookie,/Max-Age=0/);
 assert.equal([...x.sessions.values()][0].revoked,true);
});

test('page session cannot be reused by another shared website session',async()=>{
 const x=rig(),unlock=await x.gate.handle(context()),token=unlock.cookie.match(/__Secure-hc-personal=([^;]+)/)[1];
 const other=createHcEmployeePersonalPinSession({verifyPin:async()=>null,verifyActiveEmployee:async()=>({employeeId:'7',name:'Mina'}),verifyIngress:async()=>({employeeId:'7',webSessionId:'x'.repeat(32)}),attempts:{reserve:async()=>true},store:{insert:async()=>false,get:async key=>[...x.sessions.values()].find(v=>v.key===key)??null,revoke:async key=>{const v=[...x.sessions.values()].find(v=>v.key===key);if(v)v.revoked=true;return !!v}},randomToken:()=>Buffer.alloc(32,9).toString('base64url')});
 const r=await other.handle({...context(),method:'GET',path:'/HobbyCorner/private/employee/personal/session',body:'',cookie:'__Secure-hc-personal='+token});
 assert.equal(r.status,401);
});

test('inactive employee access and rate-limited or malformed requests fail closed',async()=>{
 const x=rig(),unlock=await x.gate.handle(context()),token=unlock.cookie.match(/__Secure-hc-personal=([^;]+)/)[1];
 const session={...context(),method:'GET',path:'/HobbyCorner/private/employee/personal/session',body:'',cookie:'__Secure-hc-personal='+token};
 const inactive=createHcEmployeePersonalPinSession({verifyPin:async()=>null,verifyActiveEmployee:async()=>null,verifyIngress:async()=>({...bound}),attempts:{reserve:async()=>true},store:{insert:async()=>false,get:async key=>[...x.sessions.values()].find(v=>v.key===key)??null,revoke:async key=>{const v=[...x.sessions.values()].find(v=>v.key===key);if(v)v.revoked=true;return !!v}},randomToken:()=>Buffer.alloc(32,9).toString('base64url')});
 assert.equal((await inactive.handle(session)).status,401);
 assert.equal((await x.gate.handle(context({requestOrigin:'https://evil.example'}))).status,403);
 assert.equal((await x.gate.handle(context({body:JSON.stringify({pin:'0123',employeeId:'7'})}))).status,400);
 assert.equal((await x.gate.handle(context({cookie:'__Secure-hc-personal=bad; __Secure-hc-personal=bad'}))).status,400);
 const limited=rig({allow:false});assert.equal((await limited.gate.handle(context())).status,429);
});


test('personal PIN limiter adapts the shared scanner limiter without storing raw PINs',async()=>{
 const events=[],attempts=createHcEmployeePersonalPinAttempts({reserveLogin:async event=>{events.push(event);return true}});
 assert.equal(await attempts.reserve({pin:'0042',deviceKey:'fingerprint-1'}),true);
 assert.deepEqual(events,[{pin:'0042',ip:'hc-device:fingerprint-1'}]);
 assert.equal(await attempts.reserve({pin:'42',deviceKey:'fingerprint-1'}),false);
 assert.equal(await attempts.reserve({pin:'0042',deviceKey:''}),false);
});
