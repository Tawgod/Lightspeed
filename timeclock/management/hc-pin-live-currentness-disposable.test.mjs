// Test the existing Timeclock verifier and existing staff caller, never live credentials.
// No Lightspeed, new identity store, employee enrollment, or new permission authority.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {fileURLToPath} from 'node:url';
import {randomBytes,createHmac} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import pg from 'pg';
import express from 'express';
import {createTimeclockScannerIdentity} from '../../services/scannerTimeclockIdentity.js';
import {createScannerLoginLimiter} from '../../services/scannerLoginLimiter.js';
import {createStaffAuthGateway} from '../../services/staffAuthGateway.js';

test('existing Discord PIN verification and server-only staff caller with durable existing limiter',async t=>{
 const u=new URL(process.env.HC_TEST_DATABASE_URL);
 if(!['postgres:','postgresql:'].includes(u.protocol)||u.hostname!=='localhost'||u.username!=='hc_test'||u.pathname!=='/hc_test'||u.search||u.hash||process.env.GITHUB_ACTIONS!=='true')throw Error('Disposable CI DB required');
 const pool=new pg.Pool({connectionString:u.href,max:4});
 const admin=randomBytes(32).toString('hex'),pepper=randomBytes(32).toString('hex'),secret=randomBytes(32).toString('hex');
 const reserve=createServer();await new Promise((resolve,reject)=>reserve.once('error',reject).listen(0,'127.0.0.1',resolve));
 const port=reserve.address().port;await new Promise(resolve=>reserve.close(resolve));
 const child=spawn(process.execPath,[fileURLToPath(new URL('../server.js',import.meta.url))],{env:{PATH:process.env.PATH,PORT:String(port),DATABASE_URL:u.href,PGSSLMODE:'disable',TIMECLOCK_PIN_PEPPER:pepper,TIMECLOCK_ADMIN_SECRET:admin,SCANNER_SERVICE_SECRET:secret,TIMECLOCK_TIMEZONE:'America/Chicago'},stdio:['ignore','ignore','ignore']});
 let exit;child.on('exit',code=>{exit=code;});
 const origin='http://127.0.0.1:'+port,base=origin+'/api/timeclock';
 async function request(path,body,status,headers={}){
  const response=await fetch(base+path,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body),signal:AbortSignal.timeout(5000)});
  const result=await response.json();assert.equal(response.status,status,path);assert.ok(!JSON.stringify(result).includes('pin_hash'));return {result,response};
 }
 const scoped={'x-scanner-service-secret':secret};
 let gateway,staffOrigin,employee,other,token,secureIdentity,identity,limiter,limiterSecret,legacyAddress;
 try{
  let ready=false;for(let i=0;i<80;i++){if(exit!==undefined)throw Error('Child exit '+exit);try{if((await fetch(origin+'/health',{signal:AbortSignal.timeout(300)})).ok){ready=true;break;}}catch{}await delay(100);}
  assert.equal(ready,true);
  const seed=await pool.query("INSERT INTO employees(name,name_key,active) VALUES ('Fixture employee','fixture employee',true),('Fixture second','fixture second',true) RETURNING id::text AS id");
  [employee,other]=seed.rows.map(r=>r.id);
  await t.test('existing Discord link and PIN assignment, no Lightspeed-linked ID required',async()=>{
   const a=await request('/admin/link-discord',{employeeId:employee,discordUserId:'18446744073709551614',discordUsername:'fixture-user',discordDisplayName:'Fixture employee',pin:'0527',actor:'Fixture admin'},200,{'x-timeclock-admin-secret':admin});assert.equal(a.result.linked,true);
   await request('/admin/assign-pin',{employeeId:other,pin:'0831',actor:'Fixture admin'},200,{'x-timeclock-admin-secret':admin});
   assert.equal((await pool.query('SELECT count(*)::int AS n FROM employees WHERE lightspeed_user_id IS NULL AND pin_hash IS NOT NULL')).rows[0].n,2);
  });
  await t.test('service-only verification; correct leading-zero PIN and current employee ID',async()=>{
   await request('/integrations/scanner/verify-pin',{pin:'0527'},403);
   await request('/integrations/scanner/verify-pin',{pin:'0527'},403,{'x-scanner-service-secret':'a'.repeat(64)});
   const a=await request('/integrations/scanner/verify-pin',{pin:'0527'},200,scoped);assert.equal(a.response.headers.get('cache-control'),'no-store');assert.equal(a.result.employee.id,employee);assert.equal(a.result.employee.name,'Fixture employee');
   assert.equal(a.result.employee.permissionSource,'timeclock_employee');
   const b=await request('/integrations/scanner/authorize',{employeeId:employee},200,scoped);assert.equal(b.result.employee.id,employee);assert.equal(a.result.employee.employmentGeneration,undefined);assert.equal(b.result.employee.employmentGeneration,undefined);
   await request('/integrations/scanner/authorize',{employeeId:employee},403);
   for(const pin of ['9999','527','not-pin',''])await request('/integrations/scanner/verify-pin',{pin},401,scoped);
  });
  await t.test('opt-in committed row version is opaque, stable across reads and changes on PIN and employment changes',async()=>{
   const opted={...scoped,'x-hc-employment-generation':'1'};
   const get=async()=> (await request('/integrations/scanner/authorize',{employeeId:employee},200,opted)).result.employee.employmentGeneration;
   const a=(await request('/integrations/scanner/verify-pin',{pin:'0527'},200,opted)).result.employee.employmentGeneration;
   assert.match(a,/^tc1-[a-f0-9]{64}$/);assert.equal(await get(),a);
   await pool.query('UPDATE employees SET active=false WHERE id=$1',[employee]);
   await request('/integrations/scanner/authorize',{employeeId:employee},403,opted);
   await pool.query('UPDATE employees SET active=true WHERE id=$1',[employee]);
   const b=await get();assert.notEqual(b,a);
   await request('/admin/assign-pin',{employeeId:employee,pin:'0527',actor:'Fixture admin'},200,{'x-timeclock-admin-secret':admin});
   const d=await get();assert.notEqual(d,b);assert.equal((await request('/integrations/scanner/verify-pin',{pin:'0527'},200,opted)).result.employee.employmentGeneration,d);
  });
  await t.test('existing staff gateway reserves durable rate limits before lookup and returns current identity',async()=>{
   identity=createTimeclockScannerIdentity({baseUrl:origin,serviceSecret:secret});
   limiterSecret=randomBytes(32).toString('hex');
   limiter=await createScannerLoginLimiter({pool,secret:limiterSecret});
   if(process.env.HC_SECURITY_RECIPROCAL==='1'){
    const {createHcExistingPinIdentity}=await import('../../.security-source/services/security/hcExistingPinIdentity.mjs');
    secureIdentity=createHcExistingPinIdentity({enabled:true,legacyIdentity:identity,reserveLogin:limiter,verifyCaller:()=>true});
   }
   const app=express();app.use('/api/staff-auth',createStaffAuthGateway({identity,sessionSecret:randomBytes(32).toString('hex'),loginLimiter:args=>{legacyAddress=args.ip;return limiter(args)}}).router);
   gateway=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});staffOrigin='http://127.0.0.1:'+gateway.address().port+'/api/staff-auth/session';
   const login=pin=>fetch(staffOrigin,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({pin}),signal:AbortSignal.timeout(5000)});
   const accepted=await login('0527');assert.equal(accepted.status,200);const session=await accepted.json();assert.equal(session.employee.id,employee);token=session.token;
   for(let i=0;i<5;i++)assert.equal((await login('9999')).status,401);
   assert.equal((await login('9999')).status,429);
   const q=await pool.query('SELECT key_hash,attempts FROM scanner_login_limits');assert.ok(q.rows.length>=3);assert.ok(q.rows.every(r=>/^[a-f0-9]{64}$/.test(r.key_hash)));
   assert.equal((await fetch(staffOrigin,{headers:{authorization:'Bearer '+token}})).status,200);
  });
  if(process.env.HC_SECURITY_RECIPROCAL==='1')await t.test('exact Security adapter shares existing durable limiter and canonical HTTP identity',async()=>{
   const scope={environment:'test',tenant:'hc',site:'store',device:'fixture-pc',audience:'tools',generation:'g1'};
   assert.ok(secureIdentity);
   // The previous staff caller exhausted the SAME PIN bucket. No additional guess.
   assert.equal((await secureIdentity.verifyPinOnly('9999',scope)).status,'RATE_LIMITED');
   const v=await secureIdentity.verifyPinOnly('0527',scope);
   assert.deepEqual(v,{status:'VERIFIED',employee:{id:employee,active:true,employeeNumber:null}});
   assert.deepEqual(await secureIdentity.checkActive(employee),v);
  });
  if(process.env.HC_SECURITY_RECIPROCAL==='1')await t.test('combined owner operation and legacy staff caller share PIN, address and global quota under concurrent attempts',async()=>{
   const {createHcExistingPinIdentity}=await import('../../.security-source/services/security/hcExistingPinIdentity.mjs');
   assert.ok(legacyAddress);
   const key=x=>createHmac('sha256',limiterSecret).update(x).digest('hex');
   async function attempts(k){return Number((await pool.query('SELECT attempts FROM scanner_login_limits WHERE key_hash=$1',[key(k)])).rows[0]?.attempts??0)}
   // Fixture-only co-located composition; Security owns actual admitted scope-to-address mapping.
   // Never interpret browser strings as addresses or use this callback in production.
   const scope={environment:'test',tenant:'hc',site:'store',device:'fixture-pc',audience:'tools',generation:'g1'};
   let combinedReads=0;
   const makeCombined=address=>createHcExistingPinIdentity({enabled:true,verifyCaller:()=>true,legacyIdentity:{
    authorize:identity.authorize,
    async reserveAndVerifyPin(pin){
     if(!await limiter({pin,ip:address}))return {status:'RATE_LIMITED'};
     combinedReads++;
     try{return {status:'VERIFIED',employee:await identity.verifyPin(pin)}}catch(e){return {status:e?.status===401?'NOT_VERIFIED':'UNAVAILABLE'}}
    }
   }});
   const combined=makeCombined(legacyAddress);
   const beforeGlobal=await attempts('global'),beforeAddress=await attempts('ip:'+legacyAddress);
   assert.equal(beforeAddress,7);
   const staff=pin=>fetch(staffOrigin,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({pin}),signal:AbortSignal.timeout(5000)}).then(r=>r.status);
   const replies=await Promise.all(Array.from({length:6},(_,i)=>i%2?combined.verifyPinOnly('0831',scope).then(r=>r.status==='VERIFIED'?200:r.status==='RATE_LIMITED'?429:503):staff('0831')));
   assert.equal(replies.filter(x=>x===200).length,5);assert.equal(replies.filter(x=>x===429).length,1);
   assert.equal(await attempts('pin:0831'),6);assert.equal(await attempts('global'),beforeGlobal+6);assert.equal(await attempts('ip:'+legacyAddress),beforeAddress+6);
   const reads=combinedReads;
   assert.equal(await staff('0130'),429);assert.equal((await combined.verifyPinOnly('0131',scope)).status,'RATE_LIMITED');assert.equal(combinedReads,reads);
   // A distinct, fixture-authorized address does not inherit that address bucket.
   assert.equal((await makeCombined('fixture-distinct-address').verifyPinOnly('0132',scope)).status,'NOT_VERIFIED');
   // Fill only the disposable global bucket with independent fictional attempts, then prove
   // both paths are blocked even when the next PIN and combined address are unused.
   for(let n=await attempts('global');n<40;n++){
    const reply=await makeCombined('fixture-address-'+n).verifyPinOnly(String(3000+n),scope);
    assert.equal(reply.status,'NOT_VERIFIED');
   }
   assert.equal(await attempts('global'),40);
   const prior=combinedReads;
   assert.equal((await makeCombined('fixture-new-address').verifyPinOnly('0199',scope)).status,'RATE_LIMITED');
   assert.equal(await staff('0198'),429);assert.equal(combinedReads,prior);assert.equal(await attempts('global'),42);
  });
  await t.test('PIN reassignment and employee withdrawal take effect without enrollment',async()=>{
   await request('/admin/assign-pin',{employeeId:employee,pin:'0642',actor:'Fixture admin'},200,{'x-timeclock-admin-secret':admin});
   await request('/integrations/scanner/verify-pin',{pin:'0527'},401,scoped);
   assert.equal((await request('/integrations/scanner/verify-pin',{pin:'0642'},200,scoped)).result.employee.id,employee);
   await pool.query('UPDATE employees SET active=false WHERE id=$1',[employee]);
   await request('/integrations/scanner/verify-pin',{pin:'0642'},401,scoped);
   await request('/integrations/scanner/authorize',{employeeId:employee},403,scoped);
   assert.equal((await fetch(staffOrigin,{headers:{authorization:'Bearer '+token}})).status,403);
   if(secureIdentity)assert.equal((await secureIdentity.checkActive(employee)).status,'UNAVAILABLE');
   assert.equal((await request('/integrations/scanner/verify-pin',{pin:'0831'},200,scoped)).result.employee.id,other);
  });
  await t.test('non-ASCII credential cannot throw or bypass the existing service gate',async()=>{
   // HTTP header values permit Latin-1, whose UTF-8 bytes differ from JS string length.
   const response=await fetch(base+'/integrations/scanner/verify-pin',{method:'POST',headers:{'content-type':'application/json','x-scanner-service-secret':'é'.repeat(64)},body:JSON.stringify({pin:'0831'})});
   assert.equal(response.status,403);
  });
 }finally{if(gateway)await new Promise(resolve=>gateway.close(resolve));child.kill();await pool.end();}
});
