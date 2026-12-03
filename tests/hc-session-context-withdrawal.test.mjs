import test from 'node:test';
import assert from 'node:assert/strict';
import {createHcInstoreSession} from '../services/security/hcInstoreSession.mjs';

function rig(){
 let time=1000000,admitted=true,row=null,hook=null,contextHook=null,touches=0,revokes=0,pins=0;
 const scope={tenant:'fixture',environment:'test',site:'store',device:'desk',audience:'tools',generation:'g1'};
 const policy={revision:'p1',tools:['products'],operations:['catalog.product.read'],policy:{}};
 const state={employeeId:'1',status:'ACTIVE',employmentGeneration:'e1',permissionRevision:'p1'};
 const session=createHcInstoreSession({enabled:true,
  identity:{verifyPin:async()=>{pins++;return {status:'VERIFIED',employee:{id:'1',active:true,employeeNumber:null}}},checkActive:()=>{throw Error('no routine identity call')}},
  store:{insert:async r=>{row=structuredClone(r);return true},get:async()=>structuredClone(row),
   readCurrent:async()=>{const v={record:structuredClone(row),state:structuredClone(state),idleMs:900000};if(hook){const f=hook;hook=null;f()}return v},
   touch:async(k,rev,t,idle,last)=>{touches++;Object.assign(row,{revision:rev+1,idleUntil:idle,lastActivityAt:last});return true},
   expireIfDue:async()=>{row.revoked=true;return true},revoke:async()=>{revokes++;row.revoked=true;return true}},
  continuousSession:{readState:async()=>state,loadPermissions:async()=>policy,readIdleMs:async()=>900000},
  verifyContext:async()=>{if(contextHook){const f=contextHook;contextHook=null;f()}return admitted?scope:null},
  admitLogin:async()=>true,now:()=>time,requestMaxMs:5000});
 return {session,login:()=>session.login({}, {employeeId:'1',pin:'1234'}),
  withdrawOnRead:()=>hook=()=>admitted=false,advanceOnRead:ms=>hook=()=>time+=ms,
  delayFinalContext:ms=>hook=()=>contextHook=()=>time+=ms,
  withdrawOnReadback:()=>hook=()=>hook=()=>admitted=false,
  counts:()=>({touches,revokes,pins}),record:()=>row};
}
async function authenticated(x){const l=await x.login();assert.equal(l.status,'AUTHENTICATED');return l.token}
async function leaseFor(x){const l=await x.session.beginRequest({},await authenticated(x));assert.equal(l.status,'AUTHENTICATED');return l}
test('device withdrawal during login readback revokes only the newly inserted session',async()=>{
 const x=rig();x.withdrawOnRead();const result=await x.login();
 assert.equal(result.status,'NOT_VERIFIED');assert.equal(result.token,undefined);assert.equal(x.record().revoked,true);assert.equal(x.counts().revokes,1);
});
test('withdrawal during passive verify cannot return authenticated status',async()=>{
 const x=rig(),token=await authenticated(x);x.withdrawOnRead();assert.equal((await x.session.verify({},token)).status,'NOT_VERIFIED');assert.equal(x.counts().touches,0);
});
test('withdrawal during initial lease read cannot issue a lease',async()=>{
 const x=rig(),token=await authenticated(x);x.withdrawOnRead();assert.equal((await x.session.beginRequest({},token)).status,'NOT_VERIFIED');
});
test('withdrawal during lease currentness read denies the current lease',async()=>{
 const x=rig(),lease=await leaseFor(x);x.withdrawOnRead();assert.equal(await lease.checkCurrent(),'NOT_VERIFIED');
});
test('withdrawal before activity CAS denies without touching storage',async()=>{
 const x=rig(),lease=await leaseFor(x);x.withdrawOnRead();assert.equal(await lease.completeActivity(),false);assert.equal(x.counts().touches,0);
});
test('withdrawal after committed activity denies success without pretending to undo the touch',async()=>{
 const x=rig(),lease=await leaseFor(x);x.withdrawOnReadback();assert.equal(await lease.completeActivity(),false);assert.equal(x.counts().touches,1);assert.equal(await lease.completeActivity(),false);
});
test('lease expiry during read or final admission recheck fails closed',async()=>{
 const x=rig(),lease=await leaseFor(x);x.advanceOnRead(5000);assert.equal(await lease.checkCurrent(),'UNAVAILABLE');
 const y=rig(),other=await leaseFor(y);y.delayFinalContext(5000);assert.equal(await other.checkCurrent(),'UNAVAILABLE');
 const z=rig(),activity=await leaseFor(z);z.delayFinalContext(5000);assert.equal(await activity.completeActivity(),false);assert.equal(z.counts().touches,0);
});
test('ordinary current request succeeds without routine identity verification',async()=>{
 const x=rig(),lease=await leaseFor(x);assert.equal(await lease.checkCurrent(),'CURRENT');assert.equal(await lease.completeActivity(),true);assert.deepEqual(x.counts(),{touches:1,revokes:0,pins:1});
});
