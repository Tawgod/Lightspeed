import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRoutinePunchStage} from './routine-punch-stage.mjs';

test('routine punch domain staging on actual disposable PostgreSQL',async t=>{
 const u=new URL(process.env.HC_TEST_DATABASE_URL);
 if(!['postgres:','postgresql:'].includes(u.protocol)||!['localhost','127.0.0.1'].includes(u.hostname)||u.username!=='hc_test'||u.pathname!=='/hc_test'||u.search||u.hash)throw Error('Explicit disposable hc_test required');
 const {default:pg}=await import('pg');const pool=new pg.Pool({connectionString:u.href,max:3});
 const schema='tc_punch_'+randomUUID().replaceAll('-','');
 let client,created=false,receipt;
 const ctx=Object.freeze({fixture:true}),systemCtx=Object.freeze({fixtureSystem:true});
 let denyPhase=null;
 const stage=createRoutinePunchStage({enabled:true,environment:'test',verifyLockedAuthority:async q=>q.client===client&&(q.decision.effect==='auto-clock-out'?q.admittedContext===systemCtx&&q.decision.systemActor==='SYSTEM':q.admittedContext===ctx)&&q.phase!==denyPhase});
 const run=(operation,actorEmployeeId,extra={})=>stage.stage(client,{operation,actorEmployeeId,admittedContext:ctx,...extra});
 const auto=(employeeId,entry,admittedContext=systemCtx)=>stage.stage(client,{operation:'auto-clock-out',systemTargetEmployeeId:employeeId,entryId:entry.id,expectedUpdatedAt:entry.rev,admittedContext});
 const count=async table=>Number((await pool.query('SELECT count(*) FROM '+schema+'.'+table)).rows[0].count);
 async function begin(){await client.query('BEGIN');await client.query('SET LOCAL search_path TO '+schema);}
 async function rollback(){await client.query('ROLLBACK');}
 async function denied(fn){await begin();try{await assert.rejects(fn);}finally{await rollback();}}
 try{
  await pool.query('CREATE SCHEMA '+schema);created=true;client=await pool.connect();
  await client.query('SET search_path TO '+schema);
  await client.query(`CREATE TABLE employees(id bigint PRIMARY KEY,active boolean NOT NULL);
   CREATE TABLE time_entries(id bigserial PRIMARY KEY,employee_id bigint NOT NULL REFERENCES employees(id),clock_in timestamptz NOT NULL,clock_out timestamptz,break_minutes int NOT NULL DEFAULT 0,status text NOT NULL,needs_review boolean NOT NULL DEFAULT false,updated_at timestamptz NOT NULL DEFAULT now());
   CREATE UNIQUE INDEX one_open ON time_entries(employee_id) WHERE clock_out IS NULL;
   CREATE TABLE clock_events(id bigserial PRIMARY KEY,employee_id bigint,event_type text,timestamp_utc timestamptz,source text);
   CREATE TABLE audit_log(id bigserial PRIMARY KEY,actor text,action text,object_type text,object_id text,before_json jsonb,after_json jsonb);
   CREATE TABLE pay_periods(id bigserial PRIMARY KEY,start_date date,end_date date,locked_at timestamptz);
   INSERT INTO employees VALUES(42,true),(43,true),(44,false),(45,true),(46,true);`);
  await t.test('disabled mode and denied authority create no effects',async()=>{
   assert.equal(createRoutinePunchStage(),null);assert.equal(createRoutinePunchStage({enabled:true,environment:'production',verifyLockedAuthority:()=>true}),null);
   denyPhase='before-preflight';await denied(()=>run('clock-in','42'));denyPhase=null;
   await denied(()=>run('clock-in','44'));assert.equal(await count('time_entries'),0);
  });
  await t.test('clock-in uses database time, stages attendance/event/audit atomically',async()=>{
   await begin();receipt=await run('clock-in','42');
   assert.equal(receipt.status,'staged');assert.equal(receipt.entry.employeeId,'42');assert.equal(receipt.entry.status,'OPEN');assert.equal(receipt.entry.clockOut,null);assert.equal(receipt.entry.breakMinutes,0);
   assert.equal(await count('time_entries'),0);assert.equal(await count('clock_events'),0);assert.equal(await count('audit_log'),0);
   await client.query('COMMIT');assert.equal(await count('time_entries'),1);assert.equal(await count('clock_events'),1);assert.equal(await count('audit_log'),1);
  });
  await t.test('duplicate, cross-employee and stale clock-out denied',async()=>{
   await denied(()=>run('clock-in','42'));
   await denied(()=>run('clock-out','43',{entryId:receipt.entry.id,expectedUpdatedAt:receipt.entry.updatedAt}));
   await denied(()=>run('clock-out','42',{entryId:receipt.entry.id,expectedUpdatedAt:'2000-01-01T00:00:00Z'}));
   assert.equal(await count('clock_events'),1);
  });
  await t.test('clock-out preserves prior review flag, verifies exact event and audit',async()=>{
   await client.query('UPDATE time_entries SET needs_review=true WHERE id=$1',[receipt.entry.id]);
   await begin();const closed=await run('clock-out','42',{entryId:receipt.entry.id,expectedUpdatedAt:receipt.entry.updatedAt});
   assert.equal(closed.status,'staged');assert.equal(closed.entry.status,'CLOSED');assert.equal(closed.entry.needsReview,true);assert.ok(closed.entry.clockOut);
   assert.equal(await count('clock_events'),1);await client.query('COMMIT');
   assert.equal(await count('time_entries'),1);assert.equal(await count('clock_events'),2);assert.equal(await count('audit_log'),2);
   const q=await pool.query('SELECT e.timestamp_utc=t.clock_out AS exact,a.before_json->>\'status\' AS prior,a.after_json->>\'status\' AS next FROM '+schema+'.clock_events e JOIN '+schema+'.time_entries t ON t.employee_id=e.employee_id JOIN '+schema+'.audit_log a ON a.object_id=t.id::text AND a.action=e.event_type WHERE e.id=$1',[closed.eventId]);
   assert.deepEqual(q.rows,[{exact:true,prior:'OPEN',next:'CLOSED'}]);
   await denied(()=>run('clock-out','42',{entryId:receipt.entry.id,expectedUpdatedAt:closed.entry.updatedAt}));
  });
  await t.test('late authority denial rolls back all staged effects',async()=>{
   denyPhase='before-host-commit';await denied(()=>run('clock-in','43'));denyPhase=null;
   assert.equal(await count('time_entries'),1);assert.equal(await count('clock_events'),2);assert.equal(await count('audit_log'),2);
  });
  await t.test('system-only exact 14-hour automatic closure; early and stale attempts deny',async()=>{
   const row=(await client.query(`INSERT INTO time_entries(employee_id,clock_in,status) VALUES(44,date_trunc('second',now())-interval '15 hours'+interval '123456 microseconds','OPEN') RETURNING id::text AS id,to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS rev`)).rows[0];
   const early=(await client.query(`INSERT INTO time_entries(employee_id,clock_in,status) VALUES(43,now()-interval '1 hour','OPEN') RETURNING id::text AS id,to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS rev`)).rows[0];
   await denied(()=>auto('44',row,ctx));await denied(()=>auto('43',early));
   await denied(()=>auto('44',{...row,rev:'2000-01-01T00:00:00Z'}));
   denyPhase='before-host-commit';await denied(()=>auto('44',row));denyPhase=null;
   assert.equal(await count('clock_events'),2);
   await begin();const closed=await auto('44',row);
   assert.equal(closed.entry.status,'AUTO_CLOSED');assert.equal(closed.entry.needsReview,true);assert.match(closed.entry.clockOut,/\.123456Z$/);
   assert.equal(await count('clock_events'),2);await client.query('COMMIT');
   const q=await pool.query("SELECT e.timestamp_utc=t.clock_in+interval '14 hours' AND t.clock_out=e.timestamp_utc AS exact,e.source,a.actor,a.action FROM "+schema+".clock_events e JOIN "+schema+".time_entries t ON t.employee_id=e.employee_id JOIN "+schema+".audit_log a ON a.object_id=t.id::text WHERE e.id=$1",[closed.eventId]);
   assert.deepEqual(q.rows,[{exact:true,source:'server-auto-close',actor:'SYSTEM',action:'AUTO_CLOCK_OUT_14H'}]);
   await denied(()=>auto('44',row));
   assert.equal(await count('clock_events'),3);assert.equal(await count('audit_log'),3);
  });
  await t.test('overlong open entry is held for auto-close/review; payroll lock denies new punch',async()=>{
   const r=await client.query(`INSERT INTO time_entries(employee_id,clock_in,status) VALUES(45,now()-interval '15 hours','OPEN') RETURNING id::text AS id,to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS rev`);
   await denied(()=>run('clock-out','45',{entryId:r.rows[0].id,expectedUpdatedAt:r.rows[0].rev}));
   await client.query("INSERT INTO pay_periods(start_date,end_date,locked_at) VALUES(current_date-2,current_date+2,now())");
   await denied(()=>run('clock-in','46'));
   await denied(()=>auto('45',r.rows[0]));
   assert.equal(await count('clock_events'),3);assert.equal(await count('audit_log'),3);
  });
 }finally{if(client){await client.query('ROLLBACK').catch(()=>{});client.release();}if(created)await pool.query('DROP SCHEMA '+schema+' CASCADE');await pool.end();}
});
