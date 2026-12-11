// One-shot commissioning preflight. Never logs connection strings, roles' secrets,
// employee identifiers, or row data. No HTTP listener and no database writes.
import pg from 'pg';
const expected={RAILWAY_PROJECT_ID:'120de974-f2e8-46be-9a00-8eb8b1be4cc4',RAILWAY_ENVIRONMENT_ID:'8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c'};
const stop=code=>{throw Object.assign(Error('COMMISSION_BLOCKED'),{safe:code})};
let client;
try {
 if(!Object.entries(expected).every(([k,v])=>process.env[k]===v)||process.env.HC_COMMISSION_MODE!=='preflight')stop('TARGET');
 const host=process.env.HC_COMMISSION_DB_HOST;
 if(!/^[a-z0-9-]+\.railway\.internal$/.test(host??'')||!process.env.HC_COMMISSION_DB_USER||!process.env.HC_COMMISSION_DB_PASSWORD)stop('CONFIG');
 client=new pg.Client({host,port:5432,database:'hc_owner_stage_test',user:process.env.HC_COMMISSION_DB_USER,password:process.env.HC_COMMISSION_DB_PASSWORD,connectionTimeoutMillis:10000,statement_timeout:10000});
 await client.connect();
 await client.query('BEGIN READ ONLY');
 const q=async(sql,args=[]) => (await client.query(sql,args)).rows;
 const [target]=await q("SELECT current_database() db,current_setting('server_version_num')::int version");
 if(target.db!=='hc_owner_stage_test'||target.version<180000||target.version>=190000)stop('DATABASE');
 const roles=await q("SELECT rolname,rolcanlogin,rolsuper,rolcreaterole,rolcreatedb,rolreplication,rolbypassrls FROM pg_roles WHERE rolname IN ('hc_pin_control','hc_pin_admission_runtime','hc_pin_session_runtime') ORDER BY rolname");
 const control=roles.find(r=>r.rolname==='hc_pin_control');
 if(roles.length!==3||!control||roles.some(r=>r.rolsuper||r.rolcreaterole||r.rolcreatedb||r.rolreplication||r.rolbypassrls))stop('ROLE_FLAGS');
 const [schema]=await q("SELECT to_regclass('hc_pin_admission.devices') IS NOT NULL admission,to_regclass('hc_pin_session.sessions') IS NOT NULL sessions,to_regnamespace('hc_pin_admin') IS NOT NULL admin,to_regclass('hc_pin_admin.role_registry') IS NOT NULL registry,to_regclass('hc_pin_admin.enrollment_rate') IS NOT NULL rate,to_regclass('hc_pin_admin.owner_sessions') IS NOT NULL owner_sessions,to_regclass('hc_pin_admin.employee_personal_sessions') IS NOT NULL personal_sessions");
 if(!schema.admission||!schema.sessions)stop('BASELINE');
 const [member]=await q("SELECT count(*)::int n FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname='hc_pin_control'");
 if(member.n!==0)stop('CONTROL_MEMBERSHIPS');
 const [priv]=await q("SELECT has_database_privilege('hc_pin_control',current_database(),'CREATE') db_create,has_database_privilege('hc_pin_control',current_database(),'TEMP') db_temp,has_schema_privilege('hc_pin_control','public','CREATE') public_create,has_schema_privilege('hc_pin_control','public','USAGE') public_usage");
 const [state]=await q("SELECT count(*)::int employee_rows,count(*) FILTER(WHERE status='ACTIVE' AND NOT employment_hold)::int active_rows FROM hc_pin_session.state");
 const [external]=await q("SELECT count(*)::int n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema','hc_pin_session','hc_pin_admission','hc_pin_admin') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%' AND c.relkind IN ('r','p','v','m','f') AND (has_table_privilege('hc_pin_control',c.oid,'SELECT') OR has_table_privilege('hc_pin_control',c.oid,'INSERT') OR has_table_privilege('hc_pin_control',c.oid,'UPDATE') OR has_table_privilege('hc_pin_control',c.oid,'DELETE'))");
 await client.query('ROLLBACK');
 console.log('HC_CONTROL_PREFLIGHT '+JSON.stringify({schema,controlLogin:control.rolcanlogin,priv,state,externalRelations:external.n}));
 if(priv.db_create||priv.db_temp||priv.public_create||external.n!==0)stop('CONTROL_ISOLATION');
 if(schema.admin&&(!schema.registry||!schema.rate))stop('PARTIAL_ADMIN_SCHEMA');
 console.log('HC_CONTROL_PREFLIGHT:PASS');
}catch(e){console.error('HC_CONTROL_PREFLIGHT:BLOCKED '+(e.safe??(/^[0-9A-Z]{5}$/.test(e.code??'')?e.code:'CONNECTION_OR_QUERY')));process.exitCode=1}
finally{await client?.end().catch(()=>{})}
