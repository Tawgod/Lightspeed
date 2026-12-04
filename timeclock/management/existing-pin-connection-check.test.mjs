import test from 'node:test';
import assert from 'node:assert/strict';
import {checkExistingPinConnection} from './existing-pin-connection-check.mjs';
const e={RAILWAY_PROJECT_ID:'f7e91de7-43f6-472e-b4ca-46b0623f8e0e',RAILWAY_ENVIRONMENT_ID:'c562fbb2-8431-4beb-834d-6938b3a2ad10',RAILWAY_SERVICE_ID:'51d921cd-70e4-47d7-9073-9dca6e83df5b',SCANNER_TIMECLOCK_ORIGIN:'https://timeclock-production-2bfa.up.railway.app',SCANNER_ENABLED:'true',SCANNER_SERVICE_SECRET:'a'.repeat(64),SCANNER_LOGIN_LIMIT_SECRET:'b'.repeat(64),SCANNER_SESSION_SECRET:'c'.repeat(64),DATABASE_URL:'fixture-present',PORT:'8080'};
const json=(status,value)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});
function rig(overrides={}){
 let calls=[];
 const fetchImpl=async(u,o)=>{
  const url=new URL(u);calls.push({url,options:o});
  if(url.pathname==='/health')return json(200,{ok:true,service:'hobby-corner-timeclock'});
  assert.equal(o.body,'{}');assert.equal(o.redirect,'error');
  if(url.pathname.endsWith('/verify-pin'))return json(overrides.verify??401,{error:'Invalid employee credentials.'});
  if(url.pathname.endsWith('/authorize'))return json(overrides.authorize??400,{error:'Valid employee ID required.'});
  assert.equal(url.origin,'http://127.0.0.1:8080');return json(overrides.staff??401,{error:'Invalid employee credentials.'});
 };
 return {fetchImpl,calls};
}
test('reports readiness booleans only, matching existing guard responses and no valid PIN',async()=>{
 const x=rig(),r=await checkExistingPinConnection({environment:e,fetchImpl:x.fetchImpl});assert.equal(r.ready,true);assert.equal(x.calls.length,4);
 assert.equal(x.calls[1].options.headers['x-scanner-service-secret'],e.SCANNER_SERVICE_SECRET);
 assert.equal(x.calls[2].options.headers['x-scanner-service-secret'],e.SCANNER_SERVICE_SECRET);
 assert.equal(x.calls[3].options.headers['x-scanner-service-secret'],undefined);
 assert.ok(Object.values(r).every(v=>typeof v==='boolean'));
});
test('accept exact custodian-verified same-project private :8080 origin without widening port scope',async()=>{
 const x=rig(),r=await checkExistingPinConnection({environment:{...e,SCANNER_TIMECLOCK_ORIGIN:'http://timeclock.railway.internal:8080/'},fetchImpl:x.fetchImpl});assert.equal(r.ready,true);
 assert.equal(x.calls[1].url.origin,'http://timeclock.railway.internal:8080');
 const y=rig();assert.equal((await checkExistingPinConnection({environment:{...e,SCANNER_TIMECLOCK_ORIGIN:'http://timeclock.railway.internal:8081/'},fetchImpl:y.fetchImpl})).ready,false);assert.equal(y.calls.length,0);
});
test('no request with wrong service, disabled caller, wrong origin or missing credential',async()=>{
 for(const changes of [{RAILWAY_SERVICE_ID:'wrong'},{SCANNER_ENABLED:'false'},{SCANNER_TIMECLOCK_ORIGIN:'https://wrong.invalid'},{SCANNER_TIMECLOCK_ORIGIN:'https://timeclock-production-2bfa.up.railway.app/path'},{SCANNER_SERVICE_SECRET:''}]){
  const x=rig(),r=await checkExistingPinConnection({environment:{...e,...changes},fetchImpl:x.fetchImpl});assert.equal(r.ready,false);assert.equal(x.calls.length,0);
 }
});
test('fails closed on mismatched credential, missing authorize or missing staff route',async()=>{
 for(const overrides of [{verify:403},{authorize:403},{staff:404}]){
  const x=rig(overrides),r=await checkExistingPinConnection({environment:e,fetchImpl:x.fetchImpl});assert.equal(r.ready,false);
 }
});
