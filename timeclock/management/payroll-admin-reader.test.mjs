import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {createPayrollAdminReader} from './payroll-admin-reader.mjs';
import {previewPayroll} from './payroll-preview.mjs';
const period={startDate:'2027-01-01',endDate:'2027-01-15',admittedContext:{fixture:true}};
const date=(y,m,d)=>new Date(Date.UTC(y,m,d)).toISOString().slice(0,10);
test('actual PG18 payroll reader, exact elapsed time, reconciled export and fail-closed authority',async t=>{
 const u=new URL(process.env.HC_TEST_DATABASE_URL);
 assert.equal(u.hostname,'localhost');assert.equal(u.pathname,'/hc_test');assert.equal(process.env.GITHUB_ACTIONS,'true');
 const pool=new pg.Pool({connectionString:u.href,max:3});
 const now=()=>Date.parse('2027-01-17T18:00:00Z');
 const whole=({sourceRevision,decision})=>({sourceRevision,coverage:['1','2'].flatMap(employeeId=>Array.from({length:21},(_,i)=>({employeeId,date:date(2026,11,27+i),approvedPtoMinutes:employeeId==='2'&&date(2026,11,27+i)==='2027-01-04'?120:0,reconciled:true})))});
 const reader=(overrides={})=>createPayrollAdminReader({pool,now,verifyAuthority:()=>true,...overrides});
 try{
  await pool.query("CREATE TABLE employees(id bigint PRIMARY KEY,name text NOT NULL,active boolean NOT NULL); CREATE TABLE time_entries(id bigint PRIMARY KEY,employee_id bigint REFERENCES employees(id),clock_in timestamptz NOT NULL,clock_out timestamptz,break_minutes int NOT NULL,needs_review boolean NOT NULL,status text NOT NULL,updated_at timestamptz NOT NULL DEFAULT now()); CREATE TABLE time_off_requests(id bigint PRIMARY KEY,employee_id bigint REFERENCES employees(id),start_date date,end_date date,use_pto boolean,pto_hours numeric(6,2),status text); CREATE TABLE pay_periods(id bigint PRIMARY KEY,start_date date,end_date date,locked_at timestamptz)");
  await pool.query("INSERT INTO employees VALUES (1,'Fixture Active',true),(2,'Fixture Former',false); INSERT INTO time_off_requests VALUES (1,2,'2027-01-04','2027-01-04',true,2,'APPROVED')");
  for(let i=0;i<6;i++){const d=date(2027,0,3+i);await pool.query("INSERT INTO time_entries(id,employee_id,clock_in,clock_out,break_minutes,needs_review,status) VALUES($1,1,$2::timestamptz,$3::timestamptz,0,false,'CLOSED')",[i+1,d+'T15:00:00Z',d+'T23:00:00Z'])}
  await t.test('whole pay period, former staff, weekly OT, PTO observed separately',async()=>{
   const r=await reader().read(period);assert.equal(r.status,'review');assert.equal(r.coverageStart,'2026-12-27');assert.equal(r.coverageEnd,'2027-01-16');assert.equal(r.employees.length,2);
   assert.equal(r.employees[1].active,false);assert.equal(r.employees[1].pto[0].ptoHours,'2.00');
   assert.deepEqual(r.observedTotals,{workedMicros:'172800000000',regularMicros:'144000000000',overtimeMicros:'28800000000'});
   assert.equal(r.preview,null);assert.equal(r.finalizationAvailable,false);
  });
  await t.test('independent complete evidence yields neutral exact-minute CSV only',async()=>{
   const r=await reader({readReconciledCoverage:whole}).read(period);assert.equal(r.status,'reconciled-preview');
   assert.deepEqual(r.preview.totals,{workedMinutes:2880,regularMinutes:2400,overtimeMinutes:480,approvedPtoMinutes:120});
   assert.match(r.preview.csv,/2,2027-01-01,2027-01-15,0,0,0,120/);assert.equal(r.finalizationAvailable,false);
   const missing=await reader({readReconciledCoverage:q=>({...whole(q),coverage:whole(q).coverage.slice(1)})}).read(period);assert.equal(missing.preview,null);
   const stale=await reader({readReconciledCoverage:q=>({...whole(q),sourceRevision:'stale'})}).read(period);assert.equal(stale.preview,null);
  });
  await t.test('fractional clock seconds remain exact; no invented payroll rounding',async()=>{
   await pool.query("UPDATE time_entries SET clock_out=clock_out+interval '1.123456 seconds' WHERE id=6");
   const r=await reader({readReconciledCoverage:whole}).read(period);assert.equal(r.observedTotals.overtimeMicros,'28801123456');assert.equal(r.preview,null);assert.ok(r.issues.some(i=>i.code==='ROUNDING_POLICY_REQUIRED'));
   await pool.query("UPDATE time_entries SET clock_out=clock_out-interval '1.123456 seconds' WHERE id=6");
  });
  await t.test('open flagged entries and overlap block observed totals and export',async()=>{
   await pool.query("UPDATE time_entries SET clock_out=NULL,status='OPEN' WHERE id=6");
   const r=await reader({readReconciledCoverage:whole}).read(period);assert.equal(r.observedTotals,null);assert.equal(r.preview,null);assert.ok(r.issues.some(i=>i.code==='OPEN_ENTRY'));
   await pool.query("UPDATE time_entries SET clock_out='2027-01-08T23:00:00Z',status='CLOSED',needs_review=true WHERE id=6");
   const f=await reader().read(period);assert.ok(f.issues.some(i=>i.code==='NEEDS_REVIEW'));
   await pool.query("UPDATE time_entries SET needs_review=false WHERE id=6");
   await pool.query("INSERT INTO time_entries(id,employee_id,clock_in,clock_out,break_minutes,needs_review,status) VALUES(7,1,'2027-01-08T17:00:00Z','2027-01-08T19:00:00Z',0,false,'CLOSED')");
   const o=await reader().read(period);assert.ok(o.issues.some(i=>i.code==='OVERLAP'));assert.equal(o.observedTotals,null);await pool.query('DELETE FROM time_entries WHERE id=7');
  });
  await t.test('prior period days count toward OT across semimonthly boundary',async()=>{
   await pool.query("INSERT INTO time_entries(id,employee_id,clock_in,clock_out,break_minutes,needs_review,status) SELECT 10+n,1,('2026-12-27'::date+n)::timestamp AT TIME ZONE 'America/Chicago',(('2026-12-27'::date+n)::timestamp+interval '8 hours') AT TIME ZONE 'America/Chicago',0,false,'CLOSED' FROM generate_series(0,5)n");
   const r=await reader().read(period);assert.equal(r.employees[0].days.find(d=>d.date==='2027-01-01').overtimeMicros,'28800000000');assert.equal(r.employees[0].worked.overtimeMicros,'57600000000');
   await pool.query('DELETE FROM time_entries WHERE id>=10');
  });
  await t.test('invalid dates, bounded reads, revoked authority, current or locked period fail closed',async()=>{
   await assert.rejects(reader().read({...period,startDate:'2027-01-02'}));
   await assert.rejects(reader({maxEntries:5}).read(period),/incomplete/);
   for(const phase of ['before-read','before-ledger-read','before-disclosure','after-read'])await assert.rejects(reader({verifyAuthority:q=>q.phase!==phase}).read(period),/authority/);
   const current=await reader({now:()=>Date.parse('2027-01-15T18:00:00Z'),readReconciledCoverage:whole}).read(period);assert.equal(current.preview,null);assert.ok(current.issues.some(i=>i.code==='WORKWEEK_NOT_COMPLETE'));
   await pool.query("INSERT INTO pay_periods VALUES(1,'2027-01-01','2027-01-15',now())");
   const locked=await reader({readReconciledCoverage:whole}).read(period);assert.equal(locked.preview,null);assert.equal(locked.period.locked,true);
  });
 }finally{await pool.end()}
});
