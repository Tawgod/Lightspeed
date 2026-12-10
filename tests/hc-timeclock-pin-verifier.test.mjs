import test from 'node:test';
import assert from 'node:assert/strict';
import {createHcTimeclockPinVerifier} from '../services/security/hcTimeclockPinVerifier.mjs';
const response=(status,body)=>({ok:status===200,status,json:async()=>body});
test('uses only exact Timeclock verification operations and keeps the secret server-side',async()=>{
 const calls=[],secret='s'.repeat(40),v=createHcTimeclockPinVerifier({serviceSecret:secret,fetchImpl:async(url,init)=>{calls.push({url,init});return response(200,{employee:{id:7,name:'Mina',canLookup:true}})}});
 assert.deepEqual(await v.verifyPin('0123'),{employeeId:'7',name:'Mina'});
 assert.deepEqual(await v.verifyActiveEmployee('7'),{employeeId:'7',name:'Mina'});
 assert.equal(calls[0].url,'https://timeclock-production-2bfa.up.railway.app/api/timeclock/integrations/scanner/verify-pin');
 assert.equal(calls[1].url,'https://timeclock-production-2bfa.up.railway.app/api/timeclock/integrations/scanner/authorize');
 assert.equal(calls[0].init.headers['x-scanner-service-secret'],secret);
 assert.equal(JSON.parse(calls[0].init.body).pin,'0123');assert.deepEqual(JSON.parse(calls[1].init.body),{employeeId:7});
 assert.equal(JSON.stringify(await v.verifyPin('0123')).includes(secret),false);
});
test('rejects malformed credentials, nonpositive IDs and unavailable or mismatched responses',async()=>{
 const v=createHcTimeclockPinVerifier({serviceSecret:'s'.repeat(40),fetchImpl:async()=>response(401,{employee:{id:7,name:'Mina'}})});
 assert.equal(await v.verifyPin('123'),null);assert.equal(await v.verifyActiveEmployee('0'),null);assert.equal(await v.verifyPin('0123'),null);
 const bad=createHcTimeclockPinVerifier({serviceSecret:'s'.repeat(40),fetchImpl:async()=>response(200,{employee:{id:'7 OR 1=1',name:'Mina'}})});
 assert.equal(await bad.verifyPin('0123'),null);
});
test('requires a private service credential and fixed fetch transport',()=>{
 assert.throws(()=>createHcTimeclockPinVerifier({serviceSecret:'short'}),/TIMECLOCK_PIN_VERIFIER_REQUIRED/);
});
