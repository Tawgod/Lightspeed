// CR-03 review on an already admitted, checked-out restricted PostgreSQL client.
// No credentials, employee rows, DDL, network opener or authorization issuer.
import {inspectRestrictedIdentityRole} from './identity-role-preflight.mjs';
const name = x => typeof x === 'string' && /^[A-Za-z_][A-Za-z0-9_-]{0,62}$/.test(x);
const unavailable = () => Object.freeze({status:'unavailable'});
const fields = ['identity','login','searchPath','noCallableUserRoutine','noForeignSchemaOwnership'];
export async function reviewIdentityRuntimeRole({client,expectedRole,expectedDatabase,employeeSchema='public',verifyConnection}={}) {
  if (typeof client?.query !== 'function' || typeof verifyConnection !== 'function' ||
      ![expectedRole,expectedDatabase,employeeSchema].every(name) || /^pg_/i.test(employeeSchema) || employeeSchema==='information_schema') return unavailable();
  try {
    if (await verifyConnection({client,phase:'before-review'}) !== true) return unavailable();
    const base = await inspectRestrictedIdentityRole({pool:client,expectedRole,expectedDatabase,employeeSchema});
    if (base.status === 'unavailable') return unavailable();
    const r = await client.query({text:`SELECT
      (current_user::text=$1 AND session_user::text=$1 AND pg_catalog.current_database()=$2) AS "identity",
      u.rolcanlogin AS "login",
      (pg_catalog.current_schemas(true)=ARRAY['pg_catalog'::name,$3::name]) AS "searchPath",
      NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname NOT LIKE 'pg\\_%' ESCAPE '\\' AND n.nspname<>'information_schema'
          AND pg_catalog.has_schema_privilege(n.oid,'USAGE') AND pg_catalog.has_function_privilege(p.oid,'EXECUTE')) AS "noCallableUserRoutine",
      NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace n WHERE n.nspowner=u.oid) AS "noForeignSchemaOwnership"
      FROM pg_catalog.pg_roles u WHERE u.rolname=current_user`,values:[expectedRole,expectedDatabase,employeeSchema],query_timeout:1000});
    const row = r?.rowCount===1 && r.rows?.length===1 ? r.rows[0] : null;
    if (!row || Object.keys(row).length!==fields.length || fields.some(k=>typeof row[k]!=='boolean')) return unavailable();
    if (await verifyConnection({client,phase:'before-confirm'})!==true) return unavailable();
    const checks=Object.freeze(Object.fromEntries(fields.map(k=>[k,row[k]])));
    return Object.freeze({status:base.status==='ready'&&fields.every(k=>checks[k])?'ready':'blocked',base:base.checks,checks});
  } catch { return unavailable(); }
}
