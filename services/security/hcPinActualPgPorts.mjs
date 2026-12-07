// Actual same-project restricted PostgreSQL ports; never creates schemas or grants.
import pg from 'pg';
import {lookup} from 'node:dns/promises';
import {isIP} from 'node:net';
import {sessionRoleCatalogSql,fingerprintHcSessionRoleCatalog} from './hcSessionRuntimeRole.mjs';
const host='hc-secure-postgres-staging.railway.internal',database='hc_owner_stage_test';
const target={projectId:'120de974-f2e8-46be-9a00-8eb8b1be4cc4',environmentId:'8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c',serviceId:'8ef9adc0-2a4d-46c0-92cf-ba54834e33b5'};
const fail=()=>Error('PIN_DATABASE_UNAVAILABLE');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const roles={session:'hc_pin_session_runtime',admission:'hc_pin_admission_runtime'};
// Compare canonical host addresses, never inet text containing a CIDR suffix.
const norm=x=>{
 if(typeof x!=='string')return '';
 const v=x.toLowerCase().replace(/^::ffff:/,'');
 if(isIP(v)===4)return v;
 if(isIP(v)===6)try{return new URL('http://['+v+']/').hostname.slice(1,-1)}catch{}
 return '';
};
const reported=new Set();
function denied(code){if(!reported.has(code)){reported.add(code);console.error('HC_PIN_PG_CHECK_'+code)}return false;}
function config(raw,role){
 let u;try{u=new URL(raw)}catch{throw fail()}
 if(u.protocol!=='postgresql:'||u.hostname!==host||u.port!=='5432'||u.pathname!=='/'+database||u.username!==role||!u.password||u.search||u.hash)throw fail();
 return {connectionString:u.href,max:4,connectionTimeoutMillis:1500,idleTimeoutMillis:15000,statement_timeout:1800,query_timeout:2000,application_name:'hc-pin-'+role,ssl:false};
}
function admissionCatalog(c,digest){
 if(!c||fingerprintHcSessionRoleCatalog(c)!==digest||c.database!==database||c.role!==roles.admission||c.loginRole!==roles.admission||c.schema!=='hc_pin_admission'||c.schemaUsage!==true||c.sequenceCount!==0)return false;
 if(['privileged','member','databaseOwner','databaseCreate','databaseTemp','schemaOwner','schemaCreate','foreignSchemaCreate','foreignAccess','userRoutineAccess'].some(k=>c[k]!==false))return false;
 const names={devices:['tenant','fingerprint','site','device','generation','active','not_after'],links:['tenant','link_id','kid','active'],nonces:['tenant','namespace','request_id','expires_at']};
 if(!Array.isArray(c.tables)||c.tables.length!==3||new Set(c.tables.map(t=>t.name)).size!==3)return false;
 return c.tables.every(t=>Object.hasOwn(names,t.name)&&t.kind==='r'&&t.owner===false&&t.rls===true&&t.forceRls===true&&t.select===(t.name!=='nonces')&&t.insert===(t.name==='nonces')&&t.update===false&&t.otherWrite===false&&Array.isArray(t.policies)&&t.policies.length>0&&Array.isArray(t.constraints)&&t.constraints.length>0&&Array.isArray(t.columns)&&t.columns.length===names[t.name].length&&new Set(t.columns.map(x=>x.name)).size===t.columns.length&&t.columns.every(x=>names[t.name].includes(x.name)&&x.select===(t.name!=='nonces')&&x.insert===(t.name==='nonces')&&x.update===false&&x.references===false));
}
export function createHcPinActualPgPorts({environment:e=process.env,deployment}={}){
 if(!Object.keys(target).every(k=>deployment?.[k]===target[k])||!hex(e.HC_PIN_SESSION_CATALOG_SHA256)||!hex(e.HC_PIN_ADMISSION_CATALOG_SHA256)||e.HC_PIN_TENANT!=='hobby-corner'||e.HC_PIN_AUDIENCE!=='hc-tools')throw fail();
 const sessionPool=new pg.Pool(config(e.HC_PIN_SESSION_DATABASE_URL,roles.session));
 let admissionPool;try{admissionPool=new pg.Pool(config(e.HC_PIN_ADMISSION_DATABASE_URL,roles.admission))}catch(err){void sessionPool.end();throw err}
 // Only the exact private Railway service in the same environment. No external
 // TCP proxy, arbitrary URL, administrator role, or disabled TLS verification.
 // This is isolated private-network transport, not TLS or public PG access.
 async function connection(c,role){
  try{
   if(c.connectionParameters?.host!==host||c.connectionParameters?.port!==5432||c.connectionParameters?.database!==database||c.connectionParameters?.user!==role)return denied('CLIENT_TARGET');
   const remote=norm(c.connection?.stream?.remoteAddress);
   if(!isIP(remote)||!(await lookup(host,{all:true})).some(a=>norm(a.address)===remote))return denied('PRIVATE_PEER');
   const q=await c.query("SELECT current_database() AS db,current_user AS role,session_user AS login,current_setting('server_version_num')::int AS version,host(inet_server_addr()) AS addr");
   const x=q.rows?.[0];return (q.rowCount===1&&x.db===database&&x.role===role&&x.login===role&&x.version>=180000&&x.version<190000&&norm(x.addr)===remote)||denied('SERVER_IDENTITY');
  }catch{return denied('CONNECTION_CHECK')}
 }
 const verifySessionTransport=c=>connection(c,roles.session);
 const verifyAdmissionConnection=async c=>{try{if(!await connection(c,roles.admission))return false;const r=await c.query(sessionRoleCatalogSql,['hc_pin_admission']);return (r.rowCount===1&&admissionCatalog(r.rows[0].catalog,e.HC_PIN_ADMISSION_CATALOG_SHA256))||denied('ADMISSION_CATALOG')}catch{return denied('ADMISSION_QUERY')}};
 const verifyControlPlane=async()=>{let c;try{
  c=await sessionPool.connect();if(!await verifySessionTransport(c))return false;
  const r=await c.query("SELECT version::text,idle_ms::text FROM hc_pin_session.settings WHERE tenant=$1",['hobby-corner']);
  const x=r.rows?.[0],idle=Number(x?.idle_ms);return (r.rowCount===1&&/^[0-9]+$/.test(x.version)&&Number.isSafeInteger(idle)&&idle>=1000&&idle<=28800000)||denied('CONTROL_SETTINGS');
 }catch{return denied('CONTROL_QUERY')}finally{c?.release()}};
 const review=Object.freeze({database,role:roles.session,schema:'hc_pin_session',catalogDigest:e.HC_PIN_SESSION_CATALOG_SHA256,tenant:'hobby-corner',lockProtocol:'hc.secure.session/1'});
 return Object.freeze({sessionPool,admissionPool,review,verifySessionTransport,verifyAdmissionConnection,verifyControlPlane,async close(){await Promise.allSettled([sessionPool.end(),admissionPool.end()])}});
}
