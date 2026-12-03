// Exercise the existing service over loopback with a disposable PostgreSQL only.
// No live Bot SDK, real Discord sends, actual employee records, or vendor calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import pg from 'pg';

test('legacy Bot HTTP contract on isolated Timeclock service',async t=>{
 const u=new URL(process.env.HC_TEST_DATABASE_URL);
 if(!['postgres:','postgresql:'].includes(u.protocol)||u.hostname!=='localhost'||u.username!=='hc_test'||u.pathname!=='/hc_test'||u.search||u.hash||process.env.GITHUB_ACTIONS!=='true')throw Error('Disposable CI database required');
 const pool=new pg.Pool({connectionString:u.href,max:2});
 const secret=randomBytes(32).toString('hex'),pepper=randomBytes(32).toString('hex');
 const reservation=createServer();await new Promise((resolve,reject)=>reservation.once('error',reject).listen(0,'127.0.0.1',resolve));
 const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
 // Intentionally no inherited environment, vendor credentials, or owner-staging config.
 const child=spawn(process.execPath,[fileURLToPath(new URL('../server.js',import.meta.url))],{env:{PATH:process.env.PATH,PORT:String(port),DATABASE_URL:u.href,PGSSLMODE:'disable',TIMECLOCK_PIN_PEPPER:pepper,TIMECLOCK_ADMIN_SECRET:secret,TIMECLOCK_TIMEZONE:'America/Chicago'},stdio:['ignore','ignore','ignore']});
 let exit;child.on('exit',code=>{exit=code;});
 const base='http://127.0.0.1:'+port+'/api/timeclock';
 async function call(method,path,body,expected=200,authorized=true){
  const res=await fetch(base+path,{method,headers:{...(authorized?{'x-timeclock-admin-secret':secret}:{}),...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(5000)});
  const data=await res.json();assert.equal(res.status,expected,method+' '+path+' status');
  assert.equal(JSON.stringify(data).includes('pin_hash'),false);return data;
 }
 let employee,other,entry;
 const discord='18446744073709551614',otherDiscord='18446744073709551613',actor='Fixture administrator';
 const day='2027-01-04';
 try{
  let ready=false;
  for(let i=0;i<80;i++){
   if(exit!==undefined)throw Error('Timeclock child exited before readiness: '+exit);
   try{const r=await fetch('http://127.0.0.1:'+port+'/health',{signal:AbortSignal.timeout(300)});if(r.ok){ready=true;break;}}catch{}
   await delay(100);
  }
  assert.equal(ready,true,'Timeclock did not become ready');
  const seeds=await pool.query("INSERT INTO employees(name,name_key,active,lightspeed_user_id) VALUES ('Fixture Alpha','fixture alpha',true,'fixture-ls-a'),('Fixture Beta','fixture beta',true,'fixture-ls-b'),('Fixture Inactive','fixture inactive',false,'fixture-ls-c') RETURNING id::text AS id");
  [employee,other]=seeds.rows.map(r=>r.id);
  await pool.query('UPDATE employees SET discord_user_id=$1 WHERE id=$2',[otherDiscord,other]);
  await t.test('roster and admin denial retain legacy response keys',async()=>{
   await call('GET','/admin/employees',undefined,403,false);
   const list=await call('GET','/admin/employees');assert.equal(list.count,3);assert.equal(list.employees.find(e=>e.id===employee).has_pin,false);assert.equal(typeof list.syncWarning,'string');
  });
  await t.test('link, assign PIN, duplicate denial and audit projection',async()=>{
   const body={employeeId:employee,discordUserId:discord,discordUsername:'fixture-user',discordDisplayName:'Fixture Alpha',pin:'8026',actor};
   await call('POST','/admin/link-discord',body,403,false);
   const link=await call('POST','/admin/link-discord',body);assert.equal(link.linked,true);assert.equal(link.employee.discordUserId,discord);
   const assigned=await call('POST','/admin/assign-pin',{employeeId:employee,pin:'8027',actor});assert.equal(assigned.employeeName,'Fixture Alpha');assert.equal(assigned.pinAssigned,true);
   await call('POST','/admin/assign-pin',{employeeId:other,pin:'8027',actor},409);
   const q=await pool.query("SELECT before_json,after_json FROM audit_log WHERE action IN ('LINK_DISCORD_EMPLOYEE','ASSIGN_PIN')");
   assert.equal(q.rows.length,2);assert.ok(q.rows.every(r=>!JSON.stringify(r).includes('pin_hash')));
  });
  await t.test('attendance list, exact employee filter, review and correction',async()=>{
   const result=await pool.query("INSERT INTO time_entries(employee_id,clock_in,clock_out,status,needs_review) VALUES($1,'2026-11-20T15:00Z','2026-11-20T23:00Z','AUTO_CLOSED',true),($2,'2026-11-20T15:00Z','2026-11-20T20:00Z','CLOSED',false) RETURNING id::text AS id",[employee,other]);
   entry=result.rows[0].id;
   const all=await call('GET','/admin/entries');assert.equal(all.count,2);
   const filtered=await call('GET','/admin/entries?employeeId='+employee);assert.equal(filtered.count,1);assert.equal(filtered.entries[0].id,entry);
   const date=await call('GET','/admin/entries?date=2026-11-20&employeeId='+other);assert.equal(date.count,1);assert.equal(date.entries[0].employee_id,other);
   const current=await call('GET','/admin/entries?period=current&employeeId='+employee);assert.ok(current.period);
   const review=await call('GET','/admin/review');assert.equal(review.entries[0].id,entry);
   const corrected=await call('POST','/admin/entries/'+entry+'/adjust',{clockIn:'2026-11-20T15:00:00Z',clockOut:'2026-11-20T22:00:00Z',reason:'Fixture review',actor});
   assert.equal(corrected.corrected,true);assert.equal(corrected.entry.employeeName,'Fixture Alpha');
   assert.equal((await call('GET','/admin/review')).count,0);
  });
  await t.test('PTO eligibility audit failure rolls back the employee update',async()=>{
   const before=(await pool.query('SELECT pto_eligible FROM employees WHERE id=$1',[employee])).rows[0];
   await pool.query("ALTER TABLE audit_log ADD CONSTRAINT fixture_deny_pto CHECK(action<>'SET_PTO_ELIGIBILITY')");
   try {
    await call('POST','/admin/employees/'+employee+'/pto-eligibility',{eligible:true,actor},500);
    assert.deepEqual((await pool.query('SELECT pto_eligible FROM employees WHERE id=$1',[employee])).rows[0],before);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_log WHERE action='SET_PTO_ELIGIBILITY'")).rows[0].n,0);
   }finally{await pool.query('ALTER TABLE audit_log DROP CONSTRAINT fixture_deny_pto');}
  });
  await t.test('PTO eligibility, linked request, review, invalid and unlinked denial',async()=>{
   const eligible=await call('POST','/admin/employees/'+employee+'/pto-eligibility',{eligible:true,actor});assert.equal(eligible.ptoEligible,true);
   const input={discordUserId:discord,startDate:day,endDate:day,usePto:true,ptoHours:'4',reason:'Fixture PTO'};
   await call('POST','/time-off/request',input,403,false);
   await call('POST','/time-off/request',{...input,discordUserId:'18446744073709551616'},400);
   await call('POST','/time-off/request',{...input,discordUserId:'18446744073709551612'},404);
   const requested=await call('POST','/time-off/request',input,201);assert.equal(requested.requested,true);assert.equal(requested.request.employeeName,'Fixture Alpha');
   const list=await call('GET','/admin/time-off?status=PENDING');assert.equal(list.requests[0].id,requested.request.id);
   const approved=await call('POST','/admin/time-off/'+requested.request.id+'/review',{status:'APPROVED',actor});assert.equal(approved.request.status,'APPROVED');
  });
  await t.test('shift create/list/claim and store hours preserve legacy fields',async()=>{
   const opened=await call('POST','/admin/shifts',{employeeId:null,shiftDate:day,startTime:'12:00',endTime:'16:00',open:true,note:'Fixture shift',notificationRoleId:'123',actor},201);
   const id=opened.shift.id;const shifts=await call('GET','/shifts?openOnly=true&from='+day+'&to='+day);assert.equal(shifts.shifts[0].id,id);
   const claimed=await call('POST','/shifts/'+id+'/claim',{discordUserId:otherDiscord,actor});assert.equal(claimed.claimed,true);assert.equal(claimed.shift.status,'CLAIMED');assert.equal(claimed.employeeName,'Fixture Beta');
   await call('POST','/shifts/'+id+'/claim',{discordUserId:discord,actor},409);
   const hours=await call('PUT','/admin/store-hours/1',{isClosed:false,openTime:'10:00',closeTime:'17:30',actor});assert.equal(hours.saved,true);assert.equal(hours.hours.is_closed,false);
  });
  // Record the existing missing implementation as an explicit blocker, not acceptance.
  await t.test('known missing legacy manual entry is not accepted as working',async()=>{
   const before=await pool.query('SELECT count(*)::int AS n FROM time_entries');
   const result=await call('POST','/admin/entries',{employeeId:employee,clockIn:'2026-11-19T15:00Z',clockOut:'2026-11-19T20:00Z',reason:'Fixture manual entry',actor},500);
   assert.match(result.error,/createManualTimeEntry is not defined/);
   assert.deepEqual((await pool.query('SELECT count(*)::int AS n FROM time_entries')).rows,before.rows);
  });
 }finally{child.kill();await pool.end();}
});
