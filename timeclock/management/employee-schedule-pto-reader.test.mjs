import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {createEmployeeSchedulePtoReader} from './employee-schedule-pto-reader.mjs';
test('actual PG18 employee schedule and PTO disclosure',async t=>{
 const url=new URL(process.env.HC_TEST_DATABASE_URL);assert.equal(url.hostname,'localhost');assert.equal(url.pathname,'/hc_test');assert.equal(process.env.GITHUB_ACTIONS,'true');
 const pool=new pg.Pool({connectionString:url.href,max:2});const ctx={fixture:true};
 const date={from:'2027-01-03',to:'2027-01-09',admittedContext:ctx};
 const reader=(overrides={})=>createEmployeeSchedulePtoReader({pool,now:()=>Date.parse('2027-01-04T18:00Z'),resolveActor:c=>c===ctx?'1':null,verifyAuthority:()=>true,...overrides});
 try{
  await pool.query("CREATE TABLE employees(id bigint PRIMARY KEY,active bool NOT NULL,pto_eligible bool NOT NULL); CREATE TABLE shifts(id bigint PRIMARY KEY,employee_id bigint,shift_date date,start_time time,end_time time,status text,claimed_by_employee_id bigint,note text,notification_role_id text); CREATE TABLE store_hours(day_of_week int PRIMARY KEY,is_closed bool,open_time time,close_time time); CREATE TABLE time_off_requests(id bigint PRIMARY KEY,employee_id bigint,start_date date,end_date date,use_pto bool,pto_hours numeric(6,2),status text,reason text,manager_note text,reviewed_at timestamptz)");
  await pool.query("INSERT INTO employees VALUES(1,true,true),(2,true,false),(3,false,false); INSERT INTO shifts VALUES(1,1,'2027-01-04','09:00','17:30','SCHEDULED',NULL,'private note','secret role'),(2,2,'2027-01-04','09:00','17:00','SCHEDULED',NULL,'other note',NULL),(3,NULL,'2027-01-05','12:00','17:00','OPEN',NULL,'coverage of another employee',NULL),(4,1,'2027-01-06','10:00','12:00','CLAIMED',1,NULL,NULL),(5,1,'2027-01-07','09:00','17:00','CANCELLED',NULL,NULL,NULL),(6,NULL,'2027-01-03','09:00','12:00','OPEN',NULL,NULL,NULL),(7,2,'2027-01-08','09:00','12:00','CLAIMED',2,NULL,NULL); INSERT INTO store_hours VALUES(0,true,NULL,NULL),(1,false,'10:00','17:30'); INSERT INTO time_off_requests VALUES(1,1,'2027-01-02','2027-01-04',true,2.25,'APPROVED','own reason','own decision',now()),(2,2,'2027-01-04','2027-01-04',true,4,'PENDING','other private',NULL,NULL),(3,1,'2027-01-06','2027-01-06',false,NULL,'PENDING','unpaid',NULL,NULL)");
  await t.test('only own assigned/claimed and future open shifts; no notes or coworkers',async()=>{
   const r=await reader().schedule({...date,employeeId:'2'});assert.deepEqual(r.shifts.map(s=>s.id),['1','3','4']);assert.equal(r.shifts[0].end,'17:30:00');assert.equal(r.storeHours.length,2);assert.doesNotMatch(JSON.stringify(r),/private note|secret role|another employee|employeeId/);
  });
  await t.test('only own overlapping PTO, actual eligibility, external balance explicitly unknown',async()=>{
   const r=await reader().pto({...date,employeeId:'2'});assert.deepEqual(r.requests.map(x=>x.id),['3','1']);assert.equal(r.requests[1].requestedHours,'2.25');assert.equal(r.requests[1].status,'APPROVED');assert.equal(r.ptoEligible,true);assert.equal(r.balance.availableMinutes,null);assert.doesNotMatch(JSON.stringify(r),/other private/);
  });
  await t.test('denied, revoked, inactive, invalid date and truncated results fail closed',async()=>{
   for(const phase of ['before-read','before-ledger-read','before-disclosure','after-read'])await assert.rejects(reader({verifyAuthority:q=>q.phase!==phase}).schedule(date),/authority/);
   await assert.rejects(reader({resolveActor:()=> '3'}).pto(date),/Employee unavailable/);
   await assert.rejects(reader({maxRows:1}).schedule(date),/incomplete/);
   await assert.rejects(reader().pto({...date,to:'2028-01-01'}),/range/);
   await assert.rejects(reader().schedule({...date,admittedContext:{}}),/identity/);
  });
  await t.test('same canonical reader distinguishes another authorized actor without accepting browser ID',async()=>{
   const r=await reader({resolveActor:()=> '2'}).schedule({...date,employeeId:'1'});assert.deepEqual(r.shifts.map(s=>s.id),['2','3','7']);
   const p=await reader({resolveActor:()=> '2'}).pto(date);assert.equal(p.ptoEligible,false);assert.deepEqual(p.requests.map(s=>s.id),['2']);
  });
 }finally{await pool.end()}
});
