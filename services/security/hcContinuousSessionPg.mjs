// Isolated PostgreSQL candidate for the existing continuous-session contract.
// No DB opener, credential discovery, production schema or notification ingress.
import {isDeepStrictEqual as equal} from 'node:util';
import {randomUUID} from 'node:crypto';
import {verifyHcSessionRuntimeRole} from './hcSessionRuntimeRole.mjs';
const label=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(x);
const id=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const int=x=>Number.isSafeInteger(x)&&x>=0&&x<=Number.MAX_SAFE_INTEGER-86400000;
const n=x=>{const v=typeof x==='string'&&/^(0|[1-9][0-9]*)$/.test(x)?Number(x):x;if(!int(v))throw Error('INVALID_DB_INTEGER');return v;};
const key=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const plain=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
const exact=(x,ks)=>plain(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const names=x=>Array.isArray(x)&&x.length<=500&&x.every(label)&&new Set(x).size===x.length;
const json=x=>{const s=JSON.stringify(x);if(typeof s!=='string'||Buffer.byteLength(s)>262144||!equal(JSON.parse(s),x))throw Error('INVALID_JSON');return s;};
const validPolicy=p=>exact(p,['revision','tools','operations','policy'])&&label(p.revision)&&names(p.tools)&&names(p.operations)&&plain(p.policy);
function tables(schema){if(typeof schema!=='string'||!/^hc_session_fixture_[a-f0-9]{32}$/.test(schema))throw TypeError('Disposable Security schema required');return Object.fromEntries(['settings','state','revisions','sessions','employment_receipts'].map(t=>[t,schema+'.'+t]));}
// Explicit test harness setup only, never called by the session factory.
export async function initializeHcContinuousSessionPgFixture({pool,schema,tenant,environment}={}){
 if(environment!=='test'||!label(tenant)||typeof pool?.query!=='function')throw TypeError('Disposable Security database required');
 const t=tables(schema);
 await pool.query(`CREATE SCHEMA ${schema}`);
 await pool.query(`CREATE TABLE ${t.settings}(tenant text PRIMARY KEY,version bigint NOT NULL CHECK(version>=0),idle_ms bigint NOT NULL CHECK(idle_ms BETWEEN 1000 AND 28800000));
 CREATE TABLE ${t.state}(tenant text NOT NULL,employee text NOT NULL,version bigint NOT NULL CHECK(version>0),status text NOT NULL CHECK(status IN ('ACTIVE','INACTIVE')),generation text NOT NULL,policy jsonb NOT NULL,employment_version bigint NOT NULL DEFAULT 0 CHECK(employment_version>=0),employment_hold boolean NOT NULL DEFAULT false,employment_fence uuid,employment_expected bigint,PRIMARY KEY(tenant,employee));
 CREATE TABLE ${t.employment_receipts}(tenant text NOT NULL,event_id uuid NOT NULL,employee text NOT NULL,change_version bigint NOT NULL,event jsonb NOT NULL,PRIMARY KEY(tenant,event_id),UNIQUE(tenant,employee,change_version));
 CREATE TABLE ${t.revisions}(tenant text NOT NULL,employee text NOT NULL,kind text NOT NULL,value text NOT NULL,PRIMARY KEY(tenant,employee,kind,value));
 CREATE TABLE ${t.sessions}(tenant text NOT NULL,key text NOT NULL,employee text NOT NULL,scope jsonb NOT NULL,generation text NOT NULL,policy jsonb NOT NULL,created bigint NOT NULL,last_activity bigint NOT NULL,idle_until bigint NOT NULL,expires bigint NOT NULL,revision bigint NOT NULL CHECK(revision>=0),revoked boolean NOT NULL,PRIMARY KEY(tenant,key),CHECK(created<=last_activity AND last_activity<=idle_until AND idle_until<=expires));
 CREATE INDEX hc_session_employee ON ${t.sessions}(tenant,employee);`);
 await pool.query(`INSERT INTO ${t.settings} VALUES($1,0,900000)`,[tenant]);
}
export function createHcContinuousSessionPg({pool,schema,tenant,environment,isCurrent,employmentNotifications}={}){
 if(environment!=='test'||!label(tenant)||typeof pool?.query!=='function'||typeof pool?.connect!=='function'||typeof isCurrent!=='function')throw TypeError('Isolated trusted pool required');
 if(employmentNotifications!==undefined&&(!plain(employmentNotifications)||typeof employmentNotifications.authorizeFence!=='function'||typeof employmentNotifications.verifyCommittedEvent!=='function'))throw TypeError('Trusted employment callbacks required');
 return createSessionPgEngine({pool,t:tables(schema),tenant,isCurrent,employmentNotifications});
}
// Operational runtime only: the same engine, not the fixture initializer or a
// second policy/session store. No control-plane writer exposed to this role.
const targetProject='c9c7d020-6fce-4b53-b308-8e7034c0b046';
const targetEnvironment='7efa9be9-b138-4d1b-872e-9ebba461c5fe';
const dbName=x=>typeof x==='string'&&/^[a-z_][a-z0-9_]{0,62}$/.test(x);
export const hcSessionLockProtocol='hc.secure.session/1';
export function createHcOperationalSessionPgRuntime({enabled=false,environment,deployment,tenant,pool,review,verifyTransport,verifyControlPlane,isCurrent}={}){
 if(enabled!==true||environment!=='test')return null;
 if(deployment?.projectId!==targetProject||deployment?.environmentId!==targetEnvironment||!label(tenant)||typeof pool?.connect!=='function'||![verifyTransport,verifyControlPlane,isCurrent].every(f=>typeof f==='function')||!exact(review,['database','role','schema','catalogDigest','tenant','lockProtocol'])||![review.database,review.role,review.schema].every(dbName)||review.schema.startsWith('hc_session_fixture_')||!key(review.catalogDigest)||review.tenant!==tenant||review.lockProtocol!==hcSessionLockProtocol)throw TypeError('Reviewed operational session role and shared lock required');
 const target=Object.freeze({projectId:targetProject,environmentId:targetEnvironment}),approved=Object.freeze({...review});
 const facts=Object.freeze({deployment:target,tenant,review:approved});
 const current=async()=>await isCurrent()===true&&await verifyControlPlane(facts)===true;
 // Verify actual role and transport on the exact checked-out connection used
 // by each read or transaction; no unverified pool.query or cached success.
 const connect=async()=>{const c=await pool.connect();try{
  if(typeof c?.query!=='function'||typeof c?.release!=='function'||await verifyTransport(c,facts)!==true||!await verifyHcSessionRuntimeRole({enabled:true,environment,deployment:target,client:c,review:approved})||await verifyTransport(c,facts)!==true)throw Error('SESSION_ROLE_UNAVAILABLE');
  return c;
 }catch{if(typeof c?.release==='function')c.release(Error('Discard unverified session connection'));throw Error('SESSION_ROLE_UNAVAILABLE');}};
 const checkedPool=Object.freeze({connect,async query(sql,args){const c=await connect();try{return await c.query(sql,args);}finally{c.release();}}});
 const t=Object.fromEntries(['settings','state','revisions','sessions','employment_receipts'].map(x=>[x,'"'+approved.schema+'".'+x]));
 const lockTenant=c=>c.query('SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1, 0::bigint))',[hcSessionLockProtocol+':'+tenant]);
 const {store,continuousSession}=createSessionPgEngine({pool:checkedPool,t,tenant,isCurrent:current,lockTenant});
 const preflight=async()=>{try{if(!await current())return false;const c=await connect();try{return await current();}finally{c.release();}}catch{return false;}};
 return Object.freeze({store,continuousSession,preflight});
}
function createSessionPgEngine({pool,t,tenant,isCurrent,employmentNotifications,lockTenant}){
 const within=s=>s?.tenant===tenant&&s.environment==='test',ready=async()=>await isCurrent()===true;
 const requireCurrent=async()=>{if(!await ready())throw Error('STATE_UNAVAILABLE');};
 const one=async(c,sql,args)=>(await c.query(sql,args)).rows[0]??null;
 // Serialize all changes to a fixture tenant through the existing settings row.
 // This conservative lock is a correctness baseline, not a production scaling decision.
 async function tx(work){const c=await pool.connect();let begun=false,committing=false,discard=false;
  try{await c.query(lockTenant?'BEGIN ISOLATION LEVEL READ COMMITTED':'BEGIN');begun=true;if(lockTenant)await lockTenant(c);const settings=await one(c,`SELECT version,idle_ms FROM ${t.settings} WHERE tenant=$1${lockTenant?'':' FOR UPDATE'}`,[tenant]);if(!settings)throw Error('SETTINGS_UNAVAILABLE');
   const out=await work(c,{version:n(settings.version),idleMs:n(settings.idle_ms)});committing=true;await c.query('COMMIT');return out;
  }catch(e){if(committing){discard=true;throw Object.assign(Error('Commit acknowledgement uncertain'),{code:'SESSION_COMMIT_UNKNOWN'});}if(begun){try{await c.query('ROLLBACK');}catch{discard=true;}}throw e;}finally{c.release(discard?Error('Discard uncertain transaction connection'):undefined);}}
 const state=(c,e)=>one(c,`SELECT employee,version,status,generation,policy,employment_version,employment_hold,employment_fence::text,employment_expected::text FROM ${t.state} WHERE tenant=$1 AND employee=$2`,[tenant,e]);
 const row=(c,k)=>one(c,`SELECT * FROM ${t.sessions} WHERE tenant=$1 AND key=$2`,[tenant,k]);
 const decoded=r=>r?{key:r.key,employeeId:r.employee,scope:r.scope,employmentGeneration:r.generation,permissionSnapshot:r.policy,createdAt:n(r.created),lastActivityAt:n(r.last_activity),idleUntil:n(r.idle_until),expiresAt:n(r.expires),revision:n(r.revision),revoked:r.revoked}:null;
 const stateView=r=>r&&r.employment_hold===false?{employeeId:r.employee,status:r.status,employmentGeneration:r.generation,permissionRevision:r.policy.revision}:null;
 const live=(r,e)=>e?.employment_hold===false&&e.status==='ACTIVE'&&r.generation===e.generation&&equal(r.policy,e.policy);
 const store=Object.freeze({
  async get(k){return key(k)?decoded(await row(pool,k)):null;},
  async readCurrent(k,s){if(!key(k)||!within(s))return {record:null,state:null,idleMs:900000};await requireCurrent();
   const r=await one(pool,`SELECT r.*,e.employee AS current_employee,e.status AS current_status,e.generation AS current_generation,e.policy->>'revision' AS current_permission_revision,z.idle_ms AS current_idle_ms FROM ${t.sessions} r LEFT JOIN ${t.state} e ON e.tenant=r.tenant AND e.employee=r.employee AND NOT e.employment_hold LEFT JOIN ${t.settings} z ON z.tenant=r.tenant WHERE r.tenant=$1 AND r.key=$2`,[tenant,k]);
   await requireCurrent();if(!r)return {record:null,state:null,idleMs:900000};if(r.current_idle_ms==null)throw Error('SETTINGS_UNAVAILABLE');
   return {record:decoded(r),state:r.current_employee==null?null:{employeeId:r.current_employee,status:r.current_status,employmentGeneration:r.current_generation,permissionRevision:r.current_permission_revision},idleMs:n(r.current_idle_ms)};
  },
  async insert(r){if(!key(r?.key)||!id(r.employeeId)||!within(r.scope)||!label(r.employmentGeneration)||!validPolicy(r.permissionSnapshot)||![r.createdAt,r.lastActivityAt,r.idleUntil,r.expiresAt].every(int)||r.lastActivityAt!==r.createdAt||r.idleUntil<=r.createdAt||r.expiresAt<r.idleUntil||r.revision!==0||r.revoked!==false||!await ready())return false;
   return tx(async(c,z)=>{const e=await state(c,r.employeeId);if(!await ready()||!e||e.employment_hold!==false||e.status!=='ACTIVE'||e.generation!==r.employmentGeneration||!equal(e.policy,r.permissionSnapshot)||r.idleUntil!==Math.min(r.createdAt+z.idleMs,r.expiresAt))return false;
    return (await c.query(`INSERT INTO ${t.sessions} VALUES($1,$2,$3,$4::jsonb,$5,$6::jsonb,$7,$8,$9,$10,0,false) ON CONFLICT DO NOTHING`,[tenant,r.key,r.employeeId,json(r.scope),r.employmentGeneration,json(r.permissionSnapshot),r.createdAt,r.lastActivityAt,r.idleUntil,r.expiresAt])).rowCount===1;});},
  async touch(k,revision,now,newIdle,lastActivityAt){if(!key(k)||![revision,now,newIdle,lastActivityAt].every(int)||lastActivityAt!==now||!await ready())return false;
   return tx(async(c,z)=>{const r=await row(c,k);if(!r||r.revoked||n(r.revision)!==revision||now<n(r.last_activity)||now>=n(r.idle_until)||now>=n(r.expires)||now>=n(r.last_activity)+z.idleMs||newIdle!==Math.min(now+z.idleMs,n(r.expires))||!live(r,await state(c,r.employee))||!await ready())return false;
    return (await c.query(`UPDATE ${t.sessions} SET last_activity=$3,idle_until=$4,revision=revision+1 WHERE tenant=$1 AND key=$2 AND revision=$5 AND NOT revoked`,[tenant,k,now,newIdle,revision])).rowCount===1;});},
  async revoke(k){if(!key(k))return false;return tx(async c=>{const r=await row(c,k);if(!r)return false;if(!r.revoked&& (await c.query(`UPDATE ${t.sessions} SET revoked=true,revision=revision+1 WHERE tenant=$1 AND key=$2 AND NOT revoked`,[tenant,k])).rowCount!==1)throw Error('REVOCATION_UNCONFIRMED');return true;});},
  async expireIfDue(k,revision,now){if(!key(k)||![revision,now].every(int))return false;return tx(async(c,z)=>{const r=await row(c,k);if(!r)return false;if(r.revoked)return true;if(n(r.revision)!==revision||now<Math.min(n(r.idle_until),n(r.expires),n(r.last_activity)+z.idleMs))return false;return (await c.query(`UPDATE ${t.sessions} SET revoked=true,revision=revision+1 WHERE tenant=$1 AND key=$2 AND revision=$3 AND NOT revoked`,[tenant,k,revision])).rowCount===1;});}
 });
 const continuousSession=Object.freeze({
  async readState({employeeId,scope}){if(!within(scope)||!id(employeeId))return null;await requireCurrent();const e=await state(pool,employeeId);await requireCurrent();return stateView(e);},
  async loadPermissions({employeeId,scope}){if(!within(scope)||!id(employeeId))return null;await requireCurrent();const e=await state(pool,employeeId);await requireCurrent();return e?.employment_hold===false&&e.status==='ACTIVE'?e.policy:null;},
  async readIdleMs(scope){if(!within(scope))throw Error('STATE_UNAVAILABLE');await requireCurrent();const z=await one(pool,`SELECT idle_ms FROM ${t.settings} WHERE tenant=$1`,[tenant]);await requireCurrent();if(!z)throw Error('SETTINGS_UNAVAILABLE');return n(z.idle_ms);}
 });
 // Host-only test publication of an independently admitted combined snapshot.
 // This is not an authenticated Timeclock event receiver or a permission writer.
 async function publishState({employeeId,expectedVersion,status,employmentGeneration,permissionSnapshot}={}){
  if(!id(employeeId)||!int(expectedVersion)||!['ACTIVE','INACTIVE'].includes(status)||!label(employmentGeneration)||!validPolicy(permissionSnapshot))return false;const encoded=json(permissionSnapshot);
  return tx(async c=>{const old=await state(c,employeeId);if((old?n(old.version):0)!==expectedVersion||old&&old.employment_hold!==false)return false;
   if(old&&BigInt(old.employment_version)>0n&&(old.status!==status||old.generation!==employmentGeneration))return false;
   if(old&&old.status!==status&&old.generation===employmentGeneration)return false;
   if(old&&old.policy.revision===permissionSnapshot.revision&&!equal(old.policy,permissionSnapshot))return false;
   const changes=[['employment',employmentGeneration,old?.generation],['permission',permissionSnapshot.revision,old?.policy.revision]].filter(([,next,prev])=>next!==prev);if(!changes.length)return false;
   for(const [kind,value] of changes)if(await one(c,`SELECT 1 FROM ${t.revisions} WHERE tenant=$1 AND employee=$2 AND kind=$3 AND value=$4`,[tenant,employeeId,kind,value]))return false;
   for(const [kind,value] of changes)await c.query(`INSERT INTO ${t.revisions} VALUES($1,$2,$3,$4)`,[tenant,employeeId,kind,value]);
   await c.query(`INSERT INTO ${t.state}(tenant,employee,version,status,generation,policy) VALUES($1,$2,$3,$4,$5,$6::jsonb) ON CONFLICT(tenant,employee) DO UPDATE SET version=excluded.version,status=excluded.status,generation=excluded.generation,policy=excluded.policy`,[tenant,employeeId,expectedVersion+1,status,employmentGeneration,encoded]);
   await c.query(`UPDATE ${t.sessions} SET revoked=true,revision=revision+1 WHERE tenant=$1 AND employee=$2 AND NOT revoked`,[tenant,employeeId]);return true;});
 }
 async function setIdleMs({expectedVersion,idleMs,now}={}){
  if(![expectedVersion,idleMs,now].every(int)||idleMs<1000||idleMs>28800000)return false;
  return tx(async(c,z)=>{if(z.version!==expectedVersion||z.idleMs===idleMs)return false;
   await c.query(`UPDATE ${t.settings} SET version=version+1,idle_ms=$2 WHERE tenant=$1 AND version=$3`,[tenant,idleMs,expectedVersion]);
   if(idleMs<z.idleMs)await c.query(`UPDATE ${t.sessions} SET idle_until=LEAST(idle_until,last_activity+$2::bigint),revoked=(LEAST(idle_until,last_activity+$2::bigint,expires)<=$3::bigint),revision=revision+1 WHERE tenant=$1 AND NOT revoked`,[tenant,idleMs,now]);return true;});
 }
 // Host-only reciprocal Timeclock contract. No public endpoint or automatic hold release.
 const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
 const validEvent=e=>exact(e,['eventId','tenant','employeeId','status','employmentGeneration','changeVersion','observedAt'])&&e.tenant===tenant&&id(e.employeeId)&&id(e.changeVersion)&&uuid(e.eventId)&&uuid(e.employmentGeneration)&&['ACTIVE','INACTIVE'].includes(e.status)&&typeof e.observedAt==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(e.observedAt)&&Number.isFinite(Date.parse(e.observedAt))&&new Date(e.observedAt).toISOString().slice(0,23)===e.observedAt.slice(0,23);
 const validFence=f=>exact(f,['tenant','employeeId','changeVersion','fenceId'])&&f.tenant===tenant&&id(f.employeeId)&&id(f.changeVersion)&&uuid(f.fenceId);
 const nextVersion=(e,v)=>BigInt(e.employment_version)+1n===BigInt(v);
 const matchesFence=(e,f)=>e?.employment_hold===true&&e.employment_fence===f.fenceId&&e.employment_expected===f.changeVersion&&nextVersion(e,f.changeVersion);
 const ack=e=>({eventId:e.eventId,tenant,employeeId:e.employeeId,changeVersion:e.changeVersion,status:'COMMITTED'});
 async function acquireEmploymentFence(input){
  if(!employmentNotifications||!exact(input,['tenant','employeeId','changeVersion'])||input.tenant!==tenant||!id(input.employeeId)||!id(input.changeVersion)||!await ready()||await employmentNotifications.authorizeFence(structuredClone(input))!==true)return null;
  return tx(async c=>{const e=await state(c,input.employeeId);if(!e||e.employment_hold!==false||!nextVersion(e,input.changeVersion)||!await ready())return null;
   const f={...input,fenceId:randomUUID()};
   const r=await c.query(`UPDATE ${t.state} SET employment_hold=true,employment_fence=$3::uuid,employment_expected=$4::bigint WHERE tenant=$1 AND employee=$2 AND NOT employment_hold`,[tenant,f.employeeId,f.fenceId,f.changeVersion]);if(r.rowCount!==1)throw Error('EMPLOYMENT_FENCE_UNCONFIRMED');return f;});
 }
 async function verifyPreChangeFence({tenant:claimed,employeeId,fence}={}){
  if(!employmentNotifications||claimed!==tenant||!validFence(fence)||fence.employeeId!==employeeId||!await ready())return false;
  const e=await state(pool,employeeId);return matchesFence(e,fence)&&await ready();
 }
 async function receiveEmploymentEvent(input){
  if(!employmentNotifications||!validEvent(input))return null;
  const event=structuredClone(input);
  if(await employmentNotifications.verifyCommittedEvent(structuredClone(event))!==true)return null;
  return tx(async c=>{const e=await state(c,event.employeeId);if(!e)return null; // no implicit employee provisioning or policy grant
   const prior=await one(c,`SELECT event FROM ${t.employment_receipts} WHERE tenant=$1 AND event_id=$2::uuid`,[tenant,event.eventId]);
   if(prior&&equal(prior.event,event))return ack(event); // durable exact duplicate; no second effect
   const quarantine=async()=>{const r=await c.query(`UPDATE ${t.state} SET employment_hold=true,employment_fence=NULL,employment_expected=NULL WHERE tenant=$1 AND employee=$2`,[tenant,event.employeeId]);if(r.rowCount!==1)throw Error('EMPLOYMENT_HOLD_UNCONFIRMED');return null;};
   if(prior||e.employment_hold!==true||!uuid(e.employment_fence)||e.employment_expected!==event.changeVersion||!nextVersion(e,event.changeVersion)||e.generation===event.employmentGeneration)return quarantine();
   if(await one(c,`SELECT 1 FROM ${t.revisions} WHERE tenant=$1 AND employee=$2 AND kind='employment' AND value=$3`,[tenant,event.employeeId,event.employmentGeneration]))return quarantine();
   await c.query(`INSERT INTO ${t.revisions} VALUES($1,$2,'employment',$3)`,[tenant,event.employeeId,event.employmentGeneration]);
   const r=await c.query(`UPDATE ${t.state} SET version=version+1,status=$3,generation=$4,employment_version=$5::bigint,employment_hold=false,employment_fence=NULL,employment_expected=NULL WHERE tenant=$1 AND employee=$2 AND employment_fence=$6::uuid`,[tenant,event.employeeId,event.status,event.employmentGeneration,event.changeVersion,e.employment_fence]);if(r.rowCount!==1)throw Error('EMPLOYMENT_CHANGE_UNCONFIRMED');
   await c.query(`UPDATE ${t.sessions} SET revoked=true,revision=revision+1 WHERE tenant=$1 AND employee=$2 AND NOT revoked`,[tenant,event.employeeId]);
   const saved=await c.query(`INSERT INTO ${t.employment_receipts}(tenant,event_id,employee,change_version,event) VALUES($1,$2::uuid,$3,$4::bigint,$5::jsonb)`,[tenant,event.eventId,event.employeeId,event.changeVersion,json(event)]);if(saved.rowCount!==1)throw Error('EMPLOYMENT_RECEIPT_UNCONFIRMED');return ack(event);});
 }
 return Object.freeze({store,continuousSession,publishState,setIdleMs,...(employmentNotifications?{acquireEmploymentFence,verifyPreChangeFence,receiveEmploymentEvent}:{})});
}
