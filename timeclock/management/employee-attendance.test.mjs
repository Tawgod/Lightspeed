import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createEmployeeAttendance} from './employee-attendance.mjs';
test('employee attendance read and routine punch against actual disposable PG18',async t=>{
 const u=new URL(process.env.HC_TEST_DATABASE_URL);assert.equal(u.hostname,'localhost');assert.equal(u.pathname,'/hc_test');assert.equal(process.env.GITHUB_ACTIONS,'true');
 const pool=new pg.Pool({connectionString:u.href,max:4}),ctx={fixture:true};let deny='';
 const attendance=(overrides={})=>createEmployeeAttendance({pool,resolveActor:c=>c===ctx?'1':null,verifyAuthority:q=>q.phase!==deny,enablePunches:true,...overrides});
 const a=attendance(),args={admittedContext:ctx},request=(operation,extra={})=>({admittedContext:ctx,input:{operation,requestId:randomUUID(),...extra}});
 const count=async table=>Number((await pool.query('SELECT count(*) FROM '+table)).rows[0].count);
 try{
  await pool.query("CREATE TABLE employees(id bigint PRIMARY KEY,active boolean NOT NULL);CREATE TABLE time_entries(id bigserial PRIMARY KEY,employee_id bigint REFERENCES employees(id),clock_in timestamptz NOT NULL,clock_out timestamptz,break_minutes int NOT NULL DEFAULT 0,status text NOT NULL,needs_review boolean NOT NULL DEFAULT false,updated_at timestamptz NOT NULL DEFAULT now());CREATE UNIQUE INDEX one_open ON time_entries(employee_id) WHERE clock_out IS NULL;CREATE TABLE clock_events(id bigserial PRIMARY KEY,employee_id bigint,event_type text,timestamp_utc timestamptz,source text);CREATE TABLE audit_log(id bigserial PRIMARY KEY,actor text,action text,object_type text,object_id text,before_json jsonb,after_json jsonb);CREATE TABLE pay_periods(id bigserial PRIMARY KEY,start_date date,end_date date,locked_at timestamptz);INSERT INTO employees VALUES(1,true),(2,true),(3,false);INSERT INTO time_entries(employee_id,clock_in,clock_out,status) VALUES(2,now()-interval '2 hours',now()-interval '1 hour','CLOSED')");
  let first,closed;
  await t.test('self read uses trusted actor, never browser identity; inactive and unauthorized denied',async()=>{
   const r=await a.read({...args,employeeId:'2'});assert.equal(r.employeeId,'1');assert.equal(r.open,null);assert.deepEqual(r.history,[]);
   await assert.rejects(attendance({resolveActor:()=> '3'}).read(args));await assert.rejects(a.read({admittedContext:{}}));
   deny='before-disclosure';await assert.rejects(a.read(args));deny='';
   await assert.rejects(attendance({enablePunches:false}).punch(request('clock-in')),/not enabled/);
  });
  await t.test('concurrent same request commits one effect; exact replay and conflicting UUID',async()=>{
   const q=request('clock-in');const results=await Promise.all([a.punch(q),a.punch(q)]);first=results[0];assert.deepEqual(results[0],results[1]);assert.equal(first.status,'verified');assert.equal(first.entry.status,'OPEN');assert.equal(await count('clock_events'),1);assert.equal(await count('audit_log'),1);
   await assert.rejects(a.punch(request('clock-in')));assert.equal(await count('clock_events'),1);
   await assert.rejects(a.punch({...q,input:{operation:'clock-out',requestId:q.input.requestId,entryId:first.entry.id,expectedUpdatedAt:first.entry.updatedAt}}),/conflict/);
   const r=await a.read(args);assert.equal(r.open.id,first.entry.id);assert.equal(r.history.length,1);
   await assert.rejects(a.punch(request('clock-in',{employeeId:'2'})),/Invalid/);
  });
  await t.test('clock-out exact predecessor and server time, no duplicate or stale close',async()=>{
   const stale=request('clock-out',{entryId:first.entry.id,expectedUpdatedAt:'2000-01-01T00:00:00Z'});await assert.rejects(a.punch(stale));
   const q=request('clock-out',{entryId:first.entry.id,expectedUpdatedAt:first.entry.updatedAt});closed=await a.punch(q);assert.equal(closed.entry.status,'CLOSED');assert.deepEqual(await a.punch(q),closed);assert.equal(await count('clock_events'),2);assert.equal(await count('audit_log'),2);assert.equal((await a.read(args)).open,null);
   await assert.rejects(a.punch(request('clock-out',{entryId:first.entry.id,expectedUpdatedAt:first.entry.updatedAt})));
  });
  await t.test('late authority denial rolls back all effects; ambiguous postcommit readback recovered by same request',async()=>{
   deny='before-host-commit';await assert.rejects(a.punch(request('clock-in')));deny='';assert.equal(await count('clock_events'),2);assert.equal(await count('audit_log'),2);
   const q=request('clock-in');deny='after-commit';await assert.rejects(a.punch(q));deny='';const r=await a.punch(q);assert.equal(r.status,'verified');assert.equal(await count('clock_events'),3);assert.equal(await count('audit_log'),3);
   await a.punch(request('clock-out',{entryId:r.entry.id,expectedUpdatedAt:r.entry.updatedAt}));
  });
  await t.test('payroll lock and legacy conflicting write denied without effect',async()=>{
   await pool.query("INSERT INTO pay_periods(start_date,end_date,locked_at) VALUES(current_date-2,current_date+2,now())");
   await assert.rejects(a.punch(request('clock-in')));assert.equal(await count('clock_events'),4);
   assert.equal(await count('time_entries'),3);
  });
 }finally{await pool.end()}
});
