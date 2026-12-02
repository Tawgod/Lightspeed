// Read-only commissioning evidence for the existing Timeclock identity pool.
// No PIN/employee row read, no grant, no DDL, no connection creation.
// An independently reviewed connection identity, TLS peer, database and privilege
// inventory is still required; this is not an authorization or attestation issuer.
const name=x=>typeof x==='string'&&/^[A-Za-z_][A-Za-z0-9_-]{0,62}$/.test(x);
const fields=['identity','tls','role','resolution','minimum','noBroadTable','noExtraColumn','noSchemaCreate','noSequence'];
const denied=()=>Object.freeze({status:'unavailable'});
export async function inspectRestrictedIdentityRole({pool,expectedRole,expectedDatabase,employeeSchema='public'}={}){
 if(typeof pool?.query!=='function'||!name(expectedRole)||!name(expectedDatabase)||!name(employeeSchema))return denied();
 try{
  const r=await pool.query({text:`
WITH targets AS (
 SELECT pg_catalog.to_regclass(pg_catalog.format('%I.employees',$3::text)) AS employees,
        pg_catalog.to_regclass('hc_security_identity.limits') AS limits
), relations AS (
 SELECT c.oid,c.relowner,c.relkind FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname NOT LIKE 'pg\\_%' ESCAPE '\\' AND n.nspname<>'information_schema'
), columns AS (
 SELECT c.oid,a.attnum,a.attname FROM relations c JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid
 WHERE c.relkind IN ('r','p','v','m','f') AND a.attnum>0 AND NOT a.attisdropped
), required AS (
 SELECT employees AS rel,'id' AS col,'SELECT' AS privilege FROM targets
 UNION ALL SELECT employees,'active','SELECT' FROM targets
 UNION ALL SELECT employees,'pin_hash','SELECT' FROM targets
 UNION ALL SELECT limits,v.col,v.privilege FROM targets CROSS JOIN
 (VALUES ('scope_key','SELECT'),('count','SELECT'),('window_start','SELECT'),
         ('scope_key','INSERT'),('count','INSERT'),('window_start','INSERT'),
         ('count','UPDATE'),('window_start','UPDATE')) AS v(col,privilege)
)
SELECT
 (current_user::text=$1 AND session_user::text=$1 AND pg_catalog.current_database()=$2) AS "identity",
 COALESCE((SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid=pg_catalog.pg_backend_pid()),false) AS "tls",
 (NOT (u.rolsuper OR u.rolcreaterole OR u.rolcreatedb OR u.rolreplication OR u.rolbypassrls)
  AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.member=u.oid)
  AND NOT pg_catalog.has_database_privilege(pg_catalog.current_database(),'CREATE')
  AND NOT pg_catalog.has_database_privilege(pg_catalog.current_database(),'TEMP')
  AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_database d WHERE d.datname=pg_catalog.current_database() AND d.datdba=u.oid)) AS "role",
 (t.employees IS NOT NULL AND t.limits IS NOT NULL AND pg_catalog.to_regclass('employees')=t.employees
  AND pg_catalog.has_schema_privilege($3,'USAGE') AND pg_catalog.has_schema_privilege('hc_security_identity','USAGE')
  AND NOT EXISTS(SELECT 1 FROM relations c WHERE c.oid IN (t.employees,t.limits) AND (c.relkind NOT IN ('r','p') OR c.relowner=u.oid))) AS "resolution",
 (NOT EXISTS(SELECT 1 FROM required q WHERE NOT EXISTS(
   SELECT 1 FROM columns a WHERE a.oid=q.rel AND a.attname=q.col AND pg_catalog.has_column_privilege(a.oid,a.attnum,q.privilege)))) AS "minimum",
 (NOT EXISTS(SELECT 1 FROM relations c CROSS JOIN
  (VALUES ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER')) AS p(privilege)
  WHERE c.relkind IN ('r','p','v','m','f') AND pg_catalog.has_table_privilege(c.oid,p.privilege))) AS "noBroadTable",
 (NOT EXISTS(SELECT 1 FROM columns a CROSS JOIN (VALUES ('SELECT'),('INSERT'),('UPDATE'),('REFERENCES')) AS p(privilege)
  WHERE pg_catalog.has_column_privilege(a.oid,a.attnum,p.privilege) AND NOT EXISTS(
   SELECT 1 FROM required q WHERE q.rel=a.oid AND q.col=a.attname AND q.privilege=p.privilege))) AS "noExtraColumn",
 (NOT EXISTS(SELECT 1 FROM pg_catalog.pg_namespace n WHERE n.nspname NOT LIKE 'pg\\_%' ESCAPE '\\' AND n.nspname<>'information_schema'
  AND (n.nspowner=u.oid OR pg_catalog.has_schema_privilege(n.oid,'CREATE')))) AS "noSchemaCreate",
 (NOT EXISTS(SELECT 1 FROM relations c CROSS JOIN (VALUES ('USAGE'),('SELECT'),('UPDATE')) AS p(privilege)
  WHERE c.relkind='S' AND pg_catalog.has_sequence_privilege(c.oid,p.privilege))) AS "noSequence"
FROM pg_catalog.pg_roles u CROSS JOIN targets t WHERE u.rolname=current_user
`,values:[expectedRole,expectedDatabase,employeeSchema],query_timeout:1000});
  const row=r?.rowCount===1&&r.rows?.length===1?r.rows[0]:null;
  if(!row||Object.keys(row).length!==fields.length||fields.some(k=>typeof row[k]!=='boolean'))return denied();
  const checks=Object.freeze(Object.fromEntries(fields.map(k=>[k,row[k]])));
  return Object.freeze({status:fields.every(k=>checks[k])?'ready':'blocked',checks});
 }catch{return denied();}
}
// Startup/currentness gate used only with the already approved identity connection.
// The host owns independent TLS peer and source approval, and cannot infer it from
// these SQL metadata checks. No alternative credential or broad pool fallback.
export async function verifyRestrictedIdentityAdmission({pool,expectedRole,expectedDatabase,employeeSchema,verifyConnection}={}){
 if(typeof verifyConnection!=='function')return false;
 try{
  if(await verifyConnection({phase:'before-role-read'})!==true)return false;
  const proof=await inspectRestrictedIdentityRole({pool,expectedRole,expectedDatabase,employeeSchema});
  return proof.status==='ready'&&await verifyConnection({phase:'before-confirm'})===true;
 }catch{return false;}
}
