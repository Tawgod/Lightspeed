import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import express from 'express';
import pg from 'pg';
import {createEmployeeTimeclockOwner} from './employee-timeclock-owner.mjs';
import {mountEmployeeTimeclockHttp} from './employee-timeclock-http.mjs';
test('existing Timeclock tables: scoped HTTP and canonical routine punch transaction',async t=>{
 const u=new URL(process.env.HC_TEST_DATABASE_URL);assert.equal(u.hostname,'localhost');assert.equal(u.pathname,'/hc_test');assert.equal(process.env.GITHUB_ACTIONS,'true');
 const pool=new pg.Pool({connectionString:u.href,max:5});const ctx=Object.freeze({fixture:true});
 const owner=overrides=>createEmployeeTimeclockOwner({pool,resolveActor:c=>c===ctx?'1':null,verifyAuthority:()=>true,enableRoutinePunches:true,environment:'test',...overrides});
 const count=async(table)=>(await pool.query('SELECT count(*)::int AS n FROM '+table)).rows[0].n;
 let server;
 try{
  await pool.query("CREATE TABLE employees(id bigint PRIMARY KEY,active boolean NOT NULL,pto_eligible boolean NOT NULL);CREATE TABLE time_entries(id bigserial PRIMARY KEY,employee_id bigint REFERENCES employees(id),clock_in timestamptz NOT NULL,clock_out timestamptz,break_minutes int NOT NULL DEFAULT 0,status text NOT NULL,needs_review bool NOT NULL DEFAULT false,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());CREATE UNIQUE INDEX one_open ON time_entries(employee_id) WHERE clock_out IS NULL;CREATE TABLE pay_periods(id bigserial PRIMARY KEY,start_date date NOT NULL,end_date date NOT NULL,locked_at timestamptz);CREATE TABLE clock_events(id bigserial PRIMARY KEY,employee_id bigint,event_type text,timestamp_utc timestamptz,source text);CREATE TABLE audit_log(id bigserial PRIMARY KEY,actor text,action text,object_type text,object_id text,before_json jsonb,after_json jsonb);CREATE TABLE shifts(id bigserial PRIMARY KEY,employee_id bigint,shift_date date,start_time time,end_time time,status text,claimed_by_employee_id bigint);CREATE TABLE store_hours(day_of_week int,is_closed bool,open_time time,close_time time);CREATE TABLE time_off_requests(id bigserial PRIMARY KEY,employee_id bigint,start_date date,end_date date,use_pto bool,pto_hours numeric(6,2),status text,reason text,manager_note text,reviewed_at timestamptz);INSERT INTO employees VALUES(1,true,true),(2,true,false),(3,false,false);INSERT INTO time_entries(employee_id,clock_in,clock_out,status) VALUES(2,now()-interval '2 hours',now()-interval '1 hour','CLOSED')");
  const app=express();app.use(express.json());const secret='fixture-service-only-'+randomUUID();assert.equal(mountEmployeeTimeclockHttp({app,pool,environment:{}}),false);
  mountEmployeeTimeclockHttp({app,pool,environment:{HC_PERSONAL_TIMECLOCK_ENABLED:'true',HC_PERSONAL_TIMECLOCK_SERVICE_SECRET:secret,HC_PERSONAL_TIMECLOCK_PUNCH_ENABLED:'true'}});
  server=await new Promise(r=>{const s=app.listen(0,'127.0.0.1',()=>r(s))});
  const url='http://127.0.0.1:'+server.address().port+'/api/timeclock/integrations/personal/operation';
  const call=(operation,input={},extra={},headers={})=>fetch(url,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+secret,...headers},body:JSON.stringify({employeeId:'1',operation,deadline:Date.now()+9000,input,...extra})});
  await t.test('read bound employee only; deny browser, wrong key, actor input and inactive',async()=>{
   const r=await call('read');assert.equal(r.status,200);const b=(await r.json()).data;assert.equal(b.clockedIn,false);assert.equal(b.entries.length,0);assert.equal(b.weeks.length,4);assert.equal(b.punchAvailable,true);
   assert.equal((await call('read',{}, {},{origin:'https://timcorp-projects.com'})).status,403);
   assert.equal((await call('read',{}, {},{authorization:'Bearer wrong'})).status,403);
   assert.equal((await call('read',{employeeId:'2'})).status,400);
   assert.equal((await call('read',{}, {employeeId:'3'})).status,503);
   assert.equal((await call('read',{}, {deadline:Date.now()-1})).status,400);
  });
  await t.test('clock-in and clock-out through actual owner HTTP; committed receipt replay does not duplicate',async()=>{
   let b=(await (await call('read')).json()).data;const requestId=randomUUID(),input={requestId,expectedRevision:b.revision};
   const r=await call('clock-in',input);assert.equal(r.status,200);const p=(await r.json()).data;assert.equal(p.status,'verified');assert.equal(p.entry.status,'OPEN');
   const replay=(await (await call('clock-in',input)).json()).data;assert.deepEqual(replay,p);
   assert.equal(await count('clock_events'),1);assert.equal(await count('audit_log'),2);
   b=(await (await call('read')).json()).data;assert.equal(b.clockedIn,true);assert.equal(b.openEntry.id,p.entry.id);
   const out={requestId:randomUUID(),expectedRevision:b.revision,entryId:b.openEntry.id,expectedUpdatedAt:b.openEntry.updatedAt};
   const q=await call('clock-out',out);assert.equal(q.status,200);const closed=(await q.json()).data;assert.equal(closed.entry.status,'CLOSED');
   assert.deepEqual((await (await call('clock-out',out)).json()).data,closed);
   assert.equal(await count('clock_events'),2);assert.equal(await count('audit_log'),4);
   assert.equal((await call('clock-in',{requestId:randomUUID(),expectedRevision:input.expectedRevision})).status,503);
   assert.equal((await call('clock-in',{...input,expectedRevision:b.revision})).status,503);
   assert.equal((await (await call('read')).json()).data.clockedIn,false);
  });
  await t.test('late authority denial rolls back all effect rows; disabled writer stays disabled',async()=>{
   const read=await owner().read({admittedContext:ctx}),n=await count('time_entries'),a=await count('audit_log'),e=await count('clock_events');
   await assert.rejects(owner({verifyAuthority:({phase})=>phase!=='before-host-commit'}).punch({admittedContext:ctx,operation:'clock-in',requestId:randomUUID(),expectedRevision:read.revision}));
   assert.equal(await count('time_entries'),n);assert.equal(await count('audit_log'),a);assert.equal(await count('clock_events'),e);
   await assert.rejects(owner({enableRoutinePunches:false}).punch({admittedContext:ctx,operation:'clock-in',requestId:randomUUID(),expectedRevision:read.revision}));
  });
  await t.test('actual payroll lock blocks routine punch and invalid shared identity denies',async()=>{
   await pool.query("INSERT INTO pay_periods(start_date,end_date,locked_at) VALUES(current_date-7,current_date+7,now())");
   const b=await owner().read({admittedContext:ctx});assert.equal((await call('clock-in',{requestId:randomUUID(),expectedRevision:b.revision})).status,503);
   await assert.rejects(owner().read({admittedContext:{}}));
  });
 }finally{if(server)await new Promise(r=>server.close(r));await pool.end()}
});
