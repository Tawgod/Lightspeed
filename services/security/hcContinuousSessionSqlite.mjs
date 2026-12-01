// Disposable test-only durable adapter for the existing continuous-session contract.
// No identity provider, grant evaluator, route, database opener, or production migration.
import {isDeepStrictEqual as equal} from 'node:util';
const label=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(x);
const id=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const int=x=>Number.isSafeInteger(x)&&x>=0&&x<=Number.MAX_SAFE_INTEGER-86400000;
const key=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const names=x=>Array.isArray(x)&&x.length<=500&&x.every(label)&&new Set(x).size===x.length;
const json=x=>{const s=JSON.stringify(x);if(typeof s!=='string'||Buffer.byteLength(s)>262144||!equal(JSON.parse(s),x))throw Error('INVALID_JSON');return s;};
const validPolicy=p=>exact(p,['revision','tools','operations','policy'])&&label(p.revision)&&names(p.tools)&&names(p.operations)&&p.policy&&Object.getPrototypeOf(p.policy)===Object.prototype;
export function createHcContinuousSessionSqlite({db,tenant,environment,isCurrent,initialize=false}={}){
 if(environment!=='test'||!label(tenant)||typeof db?.prepare!=='function'||typeof db?.exec!=='function'||typeof isCurrent!=='function')throw TypeError('Isolated trusted database required');
 if(initialize===true)db.exec(`CREATE TABLE IF NOT EXISTS hc_session_settings(tenant TEXT PRIMARY KEY, version INTEGER NOT NULL, idle_ms INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS hc_session_state(tenant TEXT NOT NULL, employee TEXT NOT NULL, version INTEGER NOT NULL, status TEXT NOT NULL, generation TEXT NOT NULL, policy TEXT NOT NULL, PRIMARY KEY(tenant,employee));
 CREATE TABLE IF NOT EXISTS hc_session_revisions(tenant TEXT NOT NULL, employee TEXT NOT NULL, kind TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(tenant,employee,kind,value));
 CREATE TABLE IF NOT EXISTS hc_session_rows(tenant TEXT NOT NULL, key TEXT NOT NULL, employee TEXT NOT NULL, scope TEXT NOT NULL, generation TEXT NOT NULL, policy TEXT NOT NULL, created INTEGER NOT NULL, last_activity INTEGER NOT NULL, idle_until INTEGER NOT NULL, expires INTEGER NOT NULL, revision INTEGER NOT NULL, revoked INTEGER NOT NULL, PRIMARY KEY(tenant,key));
 CREATE INDEX IF NOT EXISTS hc_session_employee ON hc_session_rows(tenant,employee);`);
 const stmt=s=>db.prepare(s);
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const out=fn();db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}};
 if(initialize===true)stmt('INSERT OR IGNORE INTO hc_session_settings VALUES(?,0,900000)').run(tenant);
 const within=s=>s?.tenant===tenant&&s.environment==='test';
 const ready=()=>isCurrent()===true;
 const settings=()=>stmt('SELECT version,idle_ms FROM hc_session_settings WHERE tenant=?').get(tenant);
 const state=employee=>stmt('SELECT * FROM hc_session_state WHERE tenant=? AND employee=?').get(tenant,employee);
 const row=k=>stmt('SELECT * FROM hc_session_rows WHERE tenant=? AND key=?').get(tenant,k);
 const policy=r=>JSON.parse(r.policy);
 const live=(r,e)=>e&&e.status==='ACTIVE'&&r.generation===e.generation&&policy(r).revision===policy(e).revision;
 const decoded=r=>r?{key:r.key,employeeId:r.employee,scope:JSON.parse(r.scope),employmentGeneration:r.generation,permissionSnapshot:policy(r),createdAt:r.created,lastActivityAt:r.last_activity,idleUntil:r.idle_until,expiresAt:r.expires,revision:r.revision,revoked:r.revoked===1}:null;
 const store=Object.freeze({
  insert(r){if(!ready()||!key(r?.key)||!id(r.employeeId)||!within(r.scope)||!label(r.employmentGeneration)||!validPolicy(r.permissionSnapshot)||![r.createdAt,r.lastActivityAt,r.idleUntil,r.expiresAt].every(int)||r.lastActivityAt!==r.createdAt||r.idleUntil<=r.createdAt||r.expiresAt<r.idleUntil||r.revision!==0||r.revoked!==false)return false;
   return tx(()=>{const e=state(r.employeeId),s=settings();if(!ready()||!s||!e||e.status!=='ACTIVE'||e.generation!==r.employmentGeneration||!equal(policy(e),r.permissionSnapshot)||r.idleUntil!==Math.min(r.createdAt+s.idle_ms,r.expiresAt))return false;
    return stmt('INSERT OR IGNORE INTO hc_session_rows VALUES(?,?,?,?,?,?,?,?,?,?,0,0)').run(tenant,r.key,r.employeeId,json(r.scope),r.employmentGeneration,json(r.permissionSnapshot),r.createdAt,r.lastActivityAt,r.idleUntil,r.expiresAt).changes===1;});},
  get(k){if(!key(k))return null;return decoded(row(k));},
  touch(k,revision,now,newIdle,lastActivityAt){if(!key(k)||![revision,now,newIdle,lastActivityAt].every(int)||lastActivityAt!==now||!ready())return false;
   return tx(()=>{const r=row(k),s=settings();if(!r||!s||!ready()||r.revoked||r.revision!==revision||now<r.last_activity||now>=r.idle_until||now>=r.expires||now>=r.last_activity+s.idle_ms||newIdle!==Math.min(now+s.idle_ms,r.expires)||!live(r,state(r.employee)))return false;
    return stmt('UPDATE hc_session_rows SET last_activity=?,idle_until=?,revision=revision+1 WHERE tenant=? AND key=? AND revision=? AND revoked=0').run(now,newIdle,tenant,k,revision).changes===1;});},
  revoke(k){if(!key(k))return false;return tx(()=>{const r=row(k);if(!r)return false;if(!r.revoked)stmt('UPDATE hc_session_rows SET revoked=1,revision=revision+1 WHERE tenant=? AND key=?').run(tenant,k);return true;});},
  expireIfDue(k,revision,now){if(!key(k)||![revision,now].every(int))return false;return tx(()=>{const r=row(k),s=settings();if(!r||!s)return false;if(r.revoked)return true;if(r.revision!==revision||now<Math.min(r.idle_until,r.expires,r.last_activity+s.idle_ms))return false;
   return stmt('UPDATE hc_session_rows SET revoked=1,revision=revision+1 WHERE tenant=? AND key=? AND revision=? AND revoked=0').run(tenant,k,revision).changes===1;});}
 });
 const continuousSession=Object.freeze({
  readState({employeeId,scope}){if(!within(scope)||!id(employeeId)||!ready())return null;const r=state(employeeId);return r?{employeeId,status:r.status,employmentGeneration:r.generation,permissionRevision:policy(r).revision}:null;},
  loadPermissions({employeeId,scope}){if(!within(scope)||!id(employeeId)||!ready())return null;const r=state(employeeId);return r?.status==='ACTIVE'?policy(r):null;},
  readIdleMs(scope){if(!within(scope)||!ready())throw Error('STATE_UNAVAILABLE');const r=settings();if(!r)throw Error('STATE_UNAVAILABLE');return r.idle_ms;}
 });
 // Host-only fixture publication of independently admitted current snapshots.
 // Expected version is a CAS, not evidence of employment or permission authority.
 // Changes must be authenticated and ordered by the owner before calling this seam.
 function publishState({employeeId,expectedVersion,status,employmentGeneration,permissionSnapshot}={}){
  if(!id(employeeId)||!int(expectedVersion)||!['ACTIVE','INACTIVE'].includes(status)||!label(employmentGeneration)||!validPolicy(permissionSnapshot))return false;
  const encoded=json(permissionSnapshot);
  return tx(()=>{const old=state(employeeId);if((old?.version??0)!==expectedVersion)return false;
   if(old&&old.status!==status&&old.generation===employmentGeneration)return false;
   if(old&&policy(old).revision===permissionSnapshot.revision&&!equal(policy(old),permissionSnapshot))return false;
   const changes=[['employment',employmentGeneration,old?.generation],['permission',permissionSnapshot.revision,old&&policy(old).revision]].filter(([,next,prev])=>next!==prev);
   if(!changes.length)return false;
   for(const [kind,value] of changes)if(stmt('SELECT 1 FROM hc_session_revisions WHERE tenant=? AND employee=? AND kind=? AND value=?').get(tenant,employeeId,kind,value))return false;
   for(const [kind,value] of changes)stmt('INSERT INTO hc_session_revisions VALUES(?,?,?,?)').run(tenant,employeeId,kind,value);
   stmt('INSERT INTO hc_session_state VALUES(?,?,?,?,?,?) ON CONFLICT(tenant,employee) DO UPDATE SET version=excluded.version,status=excluded.status,generation=excluded.generation,policy=excluded.policy').run(tenant,employeeId,expectedVersion+1,status,employmentGeneration,encoded);
   stmt('UPDATE hc_session_rows SET revoked=1,revision=revision+1 WHERE tenant=? AND employee=? AND revoked=0').run(tenant,employeeId);return true;});
 }
 // Settings fixture only; not an admin permission or public settings endpoint.
 function setIdleMs({expectedVersion,idleMs,now}={}){
  if(![expectedVersion,idleMs,now].every(int)||idleMs<1000||idleMs>28800000)return false;
  return tx(()=>{const old=settings();if(!old||old.version!==expectedVersion||old.idle_ms===idleMs)return false;
   stmt('UPDATE hc_session_settings SET version=version+1,idle_ms=? WHERE tenant=? AND version=?').run(idleMs,tenant,expectedVersion);
   // Shorten all existing deadlines atomically; raising the setting cannot revive a session.
   if(idleMs<old.idle_ms)stmt('UPDATE hc_session_rows SET idle_until=MIN(idle_until,last_activity+?),revoked=CASE WHEN MIN(idle_until,last_activity+?,expires)<=? THEN 1 ELSE 0 END,revision=revision+1 WHERE tenant=? AND revoked=0').run(idleMs,idleMs,now,tenant);
   return true;});
 }
 return Object.freeze({store,continuousSession,publishState,setIdleMs});
}
