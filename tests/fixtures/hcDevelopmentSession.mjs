// Fictional integration fixture only. Never mount on the public preview or production.
// Existing Timeclock provider and Security session remain the authentication implementation.
import {randomBytes,createHmac} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {createHcInstoreSession} from '../../services/security/hcInstoreSession.mjs';
import {createHcContinuousSessionSqlite} from '../../services/security/hcContinuousSessionSqlite.mjs';
const tenant='hc-development-fixture',audience='hc-development-fixture';
const clone=structuredClone;
export function createHcDevelopmentSession({enabled=false,environment,createIdentityProvider,employees,verifyContext,admitLogin,now=Date.now}={}){
 if(enabled!==true||environment!=='test'||typeof createIdentityProvider!=='function'||typeof verifyContext!=='function'||typeof admitLogin!=='function'||!Array.isArray(employees)||employees.length<1||employees.length>10)throw TypeError('Explicit isolated fixture configuration required');
 const secret=randomBytes(32).toString('hex'),throttle=randomBytes(32).toString('hex'),pepper=randomBytes(32);
 const pinHash=pin=>createHmac('sha256',pepper).update(pin).digest('hex');
 const rows=new Map(),limits=new Map(),counts={pin:0,active:0,permissionLoads:0};
 for(const e of employees){if(!e||typeof e.id!=='string'||!/^9900[1-9][0-9]?$/.test(e.id)||rows.has(e.id)||typeof e.pin!=='string'||!/^\d{4}$/.test(e.pin)||typeof e.active!=='boolean'||!e.permissionSnapshot)throw TypeError('Fictional employee required');rows.set(e.id,{id:e.id,active:e.active,hash:pinHash(e.pin),policy:clone(e.permissionSnapshot),version:1,generation:randomBytes(16).toString('hex')});}
 const pool={async query({text,values}){
  if(text.startsWith('INSERT INTO hc_security_identity.limits')){const [key,max]=values,t=now(),prior=limits.get(key),entry=prior&&t-prior.start<900000?{start:prior.start,count:Math.min(prior.count+1,max+1)}:{start:t,count:1};limits.set(key,entry);return {rowCount:1,rows:[{admitted:entry.count<=max}]};}
  if(text==='SELECT id::text AS id,active FROM employees WHERE id=$1::bigint'||text==='SELECT id::text AS id,active FROM employees WHERE id=$1::bigint AND active IS TRUE AND pin_hash=$2'){const r=rows.get(values[0]),ok=r&&(values.length===1||r.active&&r.hash===values[1]);return ok?{rowCount:1,rows:[{id:r.id,active:r.active}]}:{rowCount:0,rows:[]};}
  throw Error('Fixture query not supported');
 }};
 const transport=Object.freeze({});
 const provider=createIdentityProvider({pool,pinHash,verifyTransport:q=>q.transport===transport&&q.audience===audience,environment:{HC_SECURE_IDENTITY_ENABLED:'true',HC_SECURE_IDENTITY_EMPLOYEE_IDS:JSON.stringify([...rows.keys()]),HC_SECURE_IDENTITY_SERVICE_SECRET:secret,HC_SECURE_IDENTITY_THROTTLE_SECRET:throttle,HC_SECURE_IDENTITY_AUDIENCE:audience}});
 const invoke=async(operation,body)=>{const r=await provider.handle({operation,body,credential:secret,audience,transport,browserOrigin:false});if(r.status===200)return {status:r.body.employee.active?'VERIFIED':'INACTIVE',employee:r.body.employee};return {status:operation==='verify-pin'?'NOT_VERIFIED':'UNAVAILABLE'};};
 const identity={verifyPin:async(employeeId,pin)=>{counts.pin++;return invoke('verify-pin',{employeeId,pin});},checkActive:async employeeId=>{counts.active++;return invoke('authorize',{employeeId});}};
 const db=new DatabaseSync(':memory:');let closed=false;
 try{
  const durable=createHcContinuousSessionSqlite({db,tenant,environment:'test',initialize:true,isCurrent:()=>!closed});
  for(const e of rows.values())if(!durable.publishState({employeeId:e.id,expectedVersion:0,status:e.active?'ACTIVE':'INACTIVE',employmentGeneration:e.generation,permissionSnapshot:e.policy}))throw Error('Invalid fixture policy');
  const session=createHcInstoreSession({enabled:true,identity,store:durable.store,verifyContext:async req=>{const s=await verifyContext(req);return s?.tenant===tenant&&s.environment==='test'&&s.audience===audience?s:null;},admitLogin,now,requestMaxMs:5000,continuousSession:{...durable.continuousSession,loadPermissions:q=>{counts.permissionLoads++;return durable.continuousSession.loadPermissions(q);}}});
  // Host-side fixture action only, not a public route or employee-management API.
  function setActive(employeeId,active){const e=rows.get(employeeId);if(closed||!e||typeof active!=='boolean'||e.active===active)return false;const generation=randomBytes(16).toString('hex');if(!durable.publishState({employeeId,expectedVersion:e.version,status:active?'ACTIVE':'INACTIVE',employmentGeneration:generation,permissionSnapshot:e.policy}))return false;e.active=active;e.version++;e.generation=generation;return true;}
  return Object.freeze({session,setActive,counts:()=>({...counts}),close(){if(!closed){closed=true;db.close();rows.clear();limits.clear();pepper.fill(0);}}});
 }catch(e){closed=true;db.close();throw e;}
}
