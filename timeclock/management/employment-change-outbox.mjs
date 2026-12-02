// C1 / SEC-J03 candidate, existing Timeclock database only. No automatic migration or transport.
// Test-only until Security agrees pre-change fence, authenticated receiver and continuity recovery.
import {randomUUID} from 'node:crypto';
const id=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const label=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const exact=(x,keys)=>x&&typeof x==='object'&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const utc=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(x)&&Number.isFinite(Date.parse(x));
function tables(schema){if(typeof schema!=='string'||!/^tc_employment_test_[a-z0-9_]{1,38}$/.test(schema))throw TypeError('Disposable employment schema required');return {state:`${schema}.employee_state`,outbox:`${schema}.outbox`};}
// Reviewable DDL only, never executed by the factory. Keep immutable events for replay/recovery.
export function employmentOutboxSchemaSql(schema){const t=tables(schema);return `CREATE SCHEMA ${schema};
CREATE TABLE ${t.state}(tenant text NOT NULL,employee_id bigint NOT NULL,change_version bigint NOT NULL CHECK(change_version>0),generation uuid NOT NULL,status text NOT NULL CHECK(status IN ('ACTIVE','INACTIVE')),PRIMARY KEY(tenant,employee_id));
CREATE TABLE ${t.outbox}(event_id uuid PRIMARY KEY,tenant text NOT NULL,employee_id bigint NOT NULL,change_version bigint NOT NULL CHECK(change_version>0),generation uuid NOT NULL UNIQUE,status text NOT NULL CHECK(status IN ('ACTIVE','INACTIVE')),observed_at timestamptz NOT NULL DEFAULT statement_timestamp(),acknowledged_at timestamptz,UNIQUE(tenant,employee_id,change_version));`;}
function snapshot(r){return r&&id(r.id)&&typeof r.active==='boolean'&&['pin_hash','lightspeed_user_id','discord_user_id'].every(k=>Object.hasOwn(r,k)&&(r[k]===null||typeof r[k]==='string'));}
export function hasEmploymentChange(before,after){if(!snapshot(after)||(before!==null&&(!snapshot(before)||before.id!==after.id)))throw TypeError('Invalid locked employee snapshots');return before===null||['active','pin_hash','lightspeed_user_id','discord_user_id'].some(k=>before[k]!==after[k]);}
const projection=r=>({eventId:r.event_id,tenant:r.tenant,employeeId:r.employee_id,status:r.status,employmentGeneration:r.generation,changeVersion:r.change_version,observedAt:r.observed_at});
const validEvent=(e,tenant)=>exact(e,['eventId','tenant','employeeId','status','employmentGeneration','changeVersion','observedAt'])&&e.tenant===tenant&&uuid(e.eventId)&&id(e.employeeId)&&['ACTIVE','INACTIVE'].includes(e.status)&&uuid(e.employmentGeneration)&&id(e.changeVersion)&&utc(e.observedAt);
const columns="event_id::text,tenant,employee_id::text,change_version::text,generation::text,status,to_char(observed_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS observed_at";
export function createEmploymentOutbox({pool,schema,tenant,environment,verifyPreChangeFence,deliver}={}){
 if(environment!=='test'||!label(tenant)||typeof pool?.query!=='function'||typeof verifyPreChangeFence!=='function'||typeof deliver!=='function')throw TypeError('Isolated host and reciprocal callbacks required');const t=tables(schema);
 // Caller MUST acquire an authenticated Security fence before changing the locked employee,
 // perform the employee mutation and stage this event on the SAME transaction client, then commit.
 // No own transaction, no delivery from here. The host must rollback on any rejection/exception.
 async function stage(client,{before,after,fence}={}){
  if(typeof client?.query!=='function')throw TypeError('Existing transaction client required');
  if(!hasEmploymentChange(before,after))return null;
  fence=Object.freeze({...fence});
  if(!exact(fence,['tenant','employeeId','changeVersion','fenceId'])||fence.tenant!==tenant||fence.employeeId!==after.id||!id(fence.changeVersion)||!uuid(fence.fenceId)||await verifyPreChangeFence({tenant,employeeId:after.id,fence})!==true)throw Error('Employment change fence unavailable');
  const eventId=randomUUID(),generation=randomUUID(),status=after.active?'ACTIVE':'INACTIVE';
  const q=await client.query(`WITH next AS (INSERT INTO ${t.state}(tenant,employee_id,change_version,generation,status) VALUES($1,$2::bigint,1,$3::uuid,$4) ON CONFLICT(tenant,employee_id) DO UPDATE SET change_version=${t.state}.change_version+1,generation=excluded.generation,status=excluded.status RETURNING tenant,employee_id,change_version,generation,status) INSERT INTO ${t.outbox}(event_id,tenant,employee_id,change_version,generation,status) SELECT $5::uuid,tenant,employee_id,change_version,generation,status FROM next RETURNING ${columns}`,[tenant,after.id,generation,status,eventId]);
  const e=q?.rows?.length===1?projection(q.rows[0]):null;
  if(q?.rowCount!==1||!validEvent(e,tenant)||e.eventId!==eventId||e.employeeId!==after.id||e.employmentGeneration!==generation||e.status!==status||e.changeVersion!==fence.changeVersion)throw Error('Employment event staging unverified; caller must rollback');return Object.freeze(e);
 }
 // A committed event is read through a separate pool query. Only earliest unacknowledged
 // event per employee can be delivered. Duplicate sends possible; receiver must deduplicate.
 async function deliverNext(){
  const result=await pool.query(`SELECT ${columns} FROM ${t.outbox} o WHERE tenant=$1 AND acknowledged_at IS NULL AND NOT EXISTS(SELECT 1 FROM ${t.outbox} prior WHERE prior.tenant=o.tenant AND prior.employee_id=o.employee_id AND prior.change_version<o.change_version AND prior.acknowledged_at IS NULL) ORDER BY observed_at,employee_id,change_version LIMIT 1`,[tenant]);
  if(result?.rowCount===0&&result.rows?.length===0)return {status:'empty'};
  const e=result?.rowCount===1&&result.rows?.length===1?projection(result.rows[0]):null;if(!validEvent(e,tenant))return {status:'unavailable'};
  // Callback supplied by approved authenticated transport. Acknowledge only durable exact receipt.
  let ack;try{ack=await deliver(Object.freeze(e));}catch{return {status:'pending',eventId:e.eventId};}
  if(!exact(ack,['eventId','tenant','employeeId','changeVersion','status'])||ack.status!=='COMMITTED'||ack.eventId!==e.eventId||ack.tenant!==tenant||ack.employeeId!==e.employeeId||ack.changeVersion!==e.changeVersion)return {status:'pending',eventId:e.eventId};
  const saved=await pool.query(`UPDATE ${t.outbox} SET acknowledged_at=COALESCE(acknowledged_at,statement_timestamp()) WHERE event_id=$1::uuid AND tenant=$2 AND employee_id=$3::bigint AND change_version=$4::bigint RETURNING event_id::text`,[e.eventId,tenant,e.employeeId,e.changeVersion]);
  return saved?.rowCount===1&&saved.rows?.length===1&&saved.rows[0].event_id===e.eventId?{status:'acknowledged',eventId:e.eventId}:{status:'unavailable'};
 }
 return Object.freeze({stage,deliverNext});
}

// Timeclock-owned committed-source proof for Security's existing receiver.
// Host supplies independently admitted caller/currentness; pool must be a separate
// trusted committed-read connection, never the writer's uncommitted transaction.
// Test-only until restricted role, authenticated transport and continuity are accepted.
export function createCommittedEmploymentProof({enabled=false,pool,schema,tenant,environment,verifyReadAuthority}={}){
 if(enabled!==true||environment!=='test')return null;
 if(!label(tenant)||typeof pool?.query!=='function'||typeof verifyReadAuthority!=='function')throw TypeError('Explicit committed-read pool and authority required');
 const t=tables(schema);
 return async function verifyCommittedEvent(input){
  try{
   if(!input||Object.getPrototypeOf(input)!==Object.prototype||!validEvent(input,tenant))return false;
   const event=Object.freeze(structuredClone(input));
   if(!validEvent(event,tenant)||await verifyReadAuthority({event,phase:'before-read'})!==true)return false;
   const r=await pool.query(`SELECT ${columns} FROM ${t.outbox} WHERE event_id=$1::uuid AND tenant=$2 AND employee_id=$3::bigint AND change_version=$4::bigint`,[event.eventId,tenant,event.employeeId,event.changeVersion]);
   if(r?.rowCount!==1||r.rows?.length!==1)return false;
   const committed=projection(r.rows[0]);
   if(!validEvent(committed,tenant)||!Object.keys(event).every(k=>committed[k]===event[k]))return false;
   return await verifyReadAuthority({event,phase:'before-confirm'})===true;
  }catch{return false;}
 };
}
