import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {createScannerLoginLimiter} from '../services/scannerLoginLimiter.js';
import {createSharedPinReservation,createSharedPinReservationClient} from '../services/sharedPinReservation.mjs';
// Scripted PostgreSQL double. Models the deployed exact query and one shared
// counter store; does not establish actual PostgreSQL lock/concurrency behavior.
async function fixture(){
 const counts=new Map(),sql=[],reservations=[],calls=[];
 const secret='fictional-only-'+('x'.repeat(32));
 let tick=0,verifyCalls=0,allow=true;
 const hash=v=>crypto.createHmac('sha256',secret).update(v).digest('hex');
 const pool={async query(q){sql.push(q);assert.match(q,/CREATE TABLE IF NOT EXISTS scanner_login_limits/)},async connect(){
  return {async query(q,p){sql.push(q);if(q==='SELECT pg_advisory_xact_lock($1)')assert.deepEqual(p,[90721921]);if(q.includes('INSERT INTO scanner_login_limits')){const prev=counts.get(p[0]);const v=!prev||prev.start<tick-900000?{start:tick,n:1}:{...prev,n:prev.n+1};counts.set(p[0],v);return {rows:[{attempts:v.n}]};}return {rows:[]}},release(){calls.push('pool-release')}};
 }};
 const reserve=await createScannerLoginLimiter({pool,secret});
 const reserveLogin=async x=>{reservations.push({...x});return reserve(x)};
 const handle=createSharedPinReservation({reserveLogin,admitRequest:async({request,body,operation,method,path})=>{
  calls.push('admit');
  if(request?.trusted!==true||request.pin!==body.pin||operation!=='reserveLogin'||method!=='POST'||path!=='/internal/hc/pin/reserve')return {status:'DENIED'};
  return {status:'ADMITTED',addressKey:request.addressKey,checkCurrent:async()=>allow,release:async()=>{calls.push('lease-release')}};
 }});
 const client=createSharedPinReservationClient({checkCurrent:async()=>allow,transport:async({method,path,body,addressKey})=>handle({method,path,body,request:{trusted:true,pin:body.pin,addressKey}})});
 const login=async(pin,ip)=>{if(!await client({pin,ip}))return 429;verifyCalls++;return 200};
 return {counts,sql,calls,reservations,hash,reserve,handle,client,login,verifyCalls:()=>verifyCalls,setTime:t=>{tick=t},withdraw:()=>{allow=false}};
}
test('legacy and new callers share exact global/PIN/address hashes; leading zero preserved, no duplicate limiter',async()=>{
 const f=await fixture();const ip='device:fictional:store:one';
 for(let i=0;i<3;i++)assert.equal(await f.reserve({pin:'0007',ip}),true);
 for(let i=0;i<2;i++)assert.equal(await f.login('0007',ip),200);
 assert.equal(await f.login('0007',ip),429);assert.equal(f.verifyCalls(),2);
 for(const k of ['global','pin:0007','ip:'+ip])assert.equal(f.counts.get(f.hash(k)).n,6);
 assert.equal(f.counts.size,3);assert.equal(f.sql.filter(x=>x.includes('CREATE TABLE')).length,1);assert.equal(f.sql.filter(x=>x==='SELECT pg_advisory_xact_lock($1)').length,6);assert.ok([...f.counts.keys()].every(x=>/^[a-f0-9]{64}$/.test(x)));
});
test('global 40 and address 12 shared across callers; blocked attempts counted; existing window boundary preserved',async()=>{
 let f=await fixture();for(let i=0;i<12;i++)assert.equal(await f.reserve({pin:String(i).padStart(4,'0'),ip:'legacy-address'}),true);
 assert.equal(await f.login('9999','legacy-address'),429);assert.equal(f.verifyCalls(),0);assert.equal(f.counts.get(f.hash('ip:legacy-address')).n,13);
 f=await fixture();for(let i=0;i<40;i++)assert.equal(await f.reserve({pin:String(i).padStart(4,'0'),ip:'address-'+i}),true);
 assert.equal(await f.login('9999','new-device'),429);assert.equal(f.counts.get(f.hash('global')).n,41);
 f.setTime(900000);assert.equal(await f.login('9998','new-device-2'),429);
 f.setTime(900001);assert.equal(await f.login('9998','new-device-2'),200);assert.equal(f.counts.get(f.hash('global')).n,1);
});
test('untrusted, invalid, wrong-method/path and extra caller-supplied bucket never reserve',async()=>{
 const f=await fixture(),base={method:'POST',path:'/internal/hc/pin/reserve',body:{pin:'0007'},request:{trusted:true,pin:'0007',addressKey:'device:fictional:store:one'}};
 for(const [patch,status] of [[{method:'GET'},405],[{path:'/internal/hc/pin/reserve?q=x'},404],[{body:{pin:'0007',ip:'alternate'}},403],[{body:{pin:7}},403],[{body:{pin:'12345'}},403],[{request:{trusted:false}},403],[{request:{...base.request,pin:'9999'}},403],[{request:{...base.request,addressKey:'bad key'}},503]]){
  const r=await f.handle({...base,...patch});assert.equal(r.status,status);assert.equal(JSON.stringify(r.body).includes('0007'),false);
 }
 assert.equal(f.reservations.length,0);assert.equal(f.counts.size,0);
});
test('lease revoked before or after reservation denies, never retries or refunds',async()=>{
 for(const denyAt of [1,2]){let checks=0,writes=0,releases=0;const handle=createSharedPinReservation({reserveLogin:async()=>{writes++;return true},admitRequest:async()=>({status:'ADMITTED',addressKey:'device:fixture',checkCurrent:async()=>++checks<denyAt,release:async()=>{releases++}})});const r=await handle({method:'POST',path:'/internal/hc/pin/reserve',body:{pin:'0007'}});assert.equal(r.status,403);assert.equal(writes,denyAt===1?0:1);assert.equal(releases,1)}
});
test('uncertain acknowledgement and malformed success fail closed, one transport call, no retry',async()=>{
 for(const result of [null,{status:200,body:{status:'RESERVED',pin:'0007'}},{status:200,body:{status:'RATE_LIMITED'}},{status:403,body:{status:'DENIED'}},{status:503,body:{status:'UNAVAILABLE'}}]){
  let n=0;const reserve=createSharedPinReservationClient({checkCurrent:async()=>true,transport:async()=>{n++;if(result===null)throw Error('private details');return result}});
  await assert.rejects(reserve({pin:'0007',ip:'device:fixture'}),{message:'Reservation unavailable',status:503});assert.equal(n,1);
 }
});
test('limiter failure is sanitized and releases lease; false is only explicit rate limit',async()=>{
 for(const [result,status] of [[false,429],[undefined,503],[true,200],[null,503]]){
  let calls=0,releases=0;const handle=createSharedPinReservation({reserveLogin:async()=>{calls++;if(result===null)throw Error('private detail');return result},admitRequest:async()=>({status:'ADMITTED',addressKey:'device:fixture',checkCurrent:async()=>true,release:async()=>{releases++}})});
  const r=await handle({method:'POST',path:'/internal/hc/pin/reserve',body:{pin:'0007'}});assert.equal(r.status,status);assert.equal(calls,1);assert.equal(releases,1);assert.equal(JSON.stringify(r.body).includes('private'),false);
 }
});
