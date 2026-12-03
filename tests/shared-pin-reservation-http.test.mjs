import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createSharedPinReservationHttpHandler} from '../services/sharedPinReservationHttp.mjs';
test('exact HTTP mount on existing listener; authenticated bounded body only, sanitized result, no fallthrough',async()=>{
 const calls=[];let mode=true;
 const handler=createSharedPinReservationHttpHandler({
  reserveLogin:async v=>{calls.push(['reserve',v]);return mode},
  preflight:async req=>{calls.push('preflight');return req.headers['x-fixture-transport']==='admitted'},
  admitRequest:async({request,body})=>{calls.push('admit');assert.equal(request.rawBody.toString('utf8'),JSON.stringify(body));if(request.httpRequest.headers['x-fixture-body']!==body.pin)return {status:'DENIED'};return {status:'ADMITTED',addressKey:'device:fixture:store:one',checkCurrent:async()=>true,release:async()=>calls.push('release')}}
 });
 const server=createServer(async(req,res)=>{if(!await handler(req,res)){res.writeHead(404);res.end('existing routes')}});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 const base='http://127.0.0.1:'+server.address().port,path='/internal/hc/pin/reserve',headers={'content-type':'application/json','x-fixture-transport':'admitted','x-fixture-body':'0007'};
 const post=(body='{"pin":"0007"}',h=headers,p=path)=>fetch(base+p,{method:'POST',body,headers:h});
 try{
  let r=await post();assert.equal(r.status,200);assert.deepEqual(await r.json(),{status:'RESERVED'});assert.equal(r.headers.get('cache-control'),'no-store');assert.deepEqual(calls,['preflight','admit',['reserve',{pin:'0007',ip:'device:fixture:store:one'}],'release']);
  mode=false;r=await post();assert.equal(r.status,429);assert.deepEqual(await r.json(),{status:'RATE_LIMITED'});
  const initial=calls.filter(v=>Array.isArray(v)).length;
  for(const [body,h] of [['{"pin":"0007"}',{'content-type':'application/json'}],['{"pin":"0007"}',{...headers,cookie:'fake'}],['{"pin":"0007"}',{...headers,'content-type':'text/plain'}],['{"pin":"0007"}',{...headers,'content-encoding':'gzip'}],['{"pin":"9999"}',headers],['{"pin":"ABCD"}',headers],['{"pin":"0007","ip":"other"}',headers],['{"pin": 123456}',headers],['{"pin":"0007"} ',headers]]){const x=await post(body,h);assert.equal(x.status,403);assert.equal((await x.text()).includes('0007'),false)}
  assert.equal((await fetch(base+path)).status,405);
  assert.equal((await post('{"pin":"0007"}',headers,path+'?x=1')).status,404);
  assert.equal((await fetch(base+'/api/staff-auth/session')).status,404);
  assert.equal(calls.filter(v=>Array.isArray(v)).length,initial);
 }finally{await new Promise(resolve=>server.close(resolve))}
});
test('missing owner transport callbacks cannot create a mount',()=>{assert.throws(()=>createSharedPinReservationHttpHandler({reserveLogin:async()=>true}));});
