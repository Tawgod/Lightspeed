// Read-only preflight for the proposed operational session role. No DDL, grants,
// connection opener, fixture substitution, policy publication or session engine.
import {createHash} from 'node:crypto';
const scope=Object.freeze({projectId:'120de974-f2e8-46be-9a00-8eb8b1be4cc4',environmentId:'8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c'});
const name=x=>typeof x==='string'&&/^[a-z_][a-z0-9_]{0,62}$/.test(x);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const tables={settings:['tenant','version','idle_ms'],state:['tenant','employee','version','status','generation','policy','employment_version','employment_hold','employment_fence','employment_expected'],revisions:['tenant','employee','kind','value'],sessions:['tenant','key','employee','scope','generation','policy','created','last_activity','idle_until','expires','revision','revoked'],employment_receipts:['tenant','event_id','employee','change_version','event']};
const read=new Set(['settings','state','sessions']);
const changes=new Set(['last_activity','idle_until','revision','revoked']);
const canonical=x=>Array.isArray(x)?x.map(canonical):x!==null&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
// The exact four existing invoker-only PL/pgSQL trigger routines are not directly callable.
// All ordinary routines, definer triggers, other triggers, foreign relations, CREATE and TEMP remain denied.
// The reviewed digest is computed from an independently reviewed catalog snapshot,
// not from a runtime's own claim that it has appropriate privileges.
export const fingerprintHcSessionRoleCatalog=x=>createHash('sha256').update(JSON.stringify(canonical(x))).digest('hex');
export const sessionRoleCatalogSql=`WITH ns AS (SELECT oid,nspowner FROM pg_namespace WHERE nspname=$1),
 me AS (SELECT * FROM pg_roles WHERE rolname=current_user),
 rel AS (SELECT c.* FROM pg_class c JOIN ns ON c.relnamespace=ns.oid WHERE c.relkind IN ('r','p','v','m','f','S'))
 SELECT jsonb_build_object(
 'database',current_database(),'role',current_user,'loginRole',session_user,'schema',$1::text,
 'privileged',(me.rolsuper OR me.rolcreaterole OR me.rolcreatedb OR me.rolreplication OR me.rolbypassrls),
 'member',EXISTS(SELECT 1 FROM pg_auth_members WHERE member=me.oid),
 'databaseOwner',EXISTS(SELECT 1 FROM pg_database WHERE datname=current_database() AND datdba=me.oid),
 'databaseCreate',has_database_privilege(current_database(),'CREATE'),
 'databaseTemp',has_database_privilege(current_database(),'TEMPORARY'),
 'schemaOwner',ns.nspowner=me.oid,'schemaUsage',has_schema_privilege(ns.oid,'USAGE'),'schemaCreate',has_schema_privilege(ns.oid,'CREATE'),
 'foreignSchemaCreate',EXISTS(SELECT 1 FROM pg_namespace n WHERE n.oid<>ns.oid AND n.nspname<>'information_schema' AND left(n.nspname,3)<>'pg_' AND (n.nspowner=me.oid OR has_schema_privilege(n.oid,'CREATE'))),
 'foreignAccess',EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.oid<>ns.oid AND n.nspname<>'information_schema' AND left(n.nspname,3)<>'pg_' AND
 CASE WHEN c.relkind='S' THEN has_sequence_privilege(c.oid,'USAGE,SELECT,UPDATE')
 WHEN c.relkind IN ('r','p','v','m','f') THEN has_table_privilege(c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(c.oid,'SELECT,INSERT,UPDATE,REFERENCES') ELSE false END),
 'userRoutineAccess',EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname<>'information_schema' AND left(n.nspname,3)<>'pg_' AND has_function_privilege(p.oid,'EXECUTE') AND NOT (n.nspname='public' AND p.proname IN ('hc_admin_auth_event_append_only','hc_passkey_audit_append_only','hc_staff_recovery_append_only','hc_first_owner_activation_events_immutable') AND p.prokind='f' AND p.prorettype='pg_catalog.trigger'::regtype AND p.pronargs=0 AND NOT p.prosecdef AND p.prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql'))),
 'tables',COALESCE((SELECT jsonb_agg(jsonb_build_object('name',c.relname,'kind',c.relkind,'owner',c.relowner=me.oid,'rls',c.relrowsecurity,'forceRls',c.relforcerowsecurity,
 'select',has_table_privilege(c.oid,'SELECT'),'insert',has_table_privilege(c.oid,'INSERT'),'update',has_table_privilege(c.oid,'UPDATE'),
 'otherWrite',has_table_privilege(c.oid,'DELETE,TRUNCATE,REFERENCES,TRIGGER'),
 'columns',COALESCE((SELECT jsonb_agg(jsonb_build_object('name',a.attname,'select',has_column_privilege(c.oid,a.attnum,'SELECT'),'insert',has_column_privilege(c.oid,a.attnum,'INSERT'),'update',has_column_privilege(c.oid,a.attnum,'UPDATE'),'references',has_column_privilege(c.oid,a.attnum,'REFERENCES'),'type',format_type(a.atttypid,a.atttypmod),'notNull',a.attnotnull,'default',pg_get_expr(d.adbin,d.adrelid)) ORDER BY a.attname) FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),'[]'::jsonb),
 'policies',COALESCE((SELECT jsonb_agg(jsonb_build_object('name',p.polname,'command',p.polcmd,'permissive',p.polpermissive,'roles',ARRAY(SELECT CASE WHEN x=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x)::text END FROM unnest(p.polroles) x ORDER BY 1),'using',pg_get_expr(p.polqual,p.polrelid),'check',pg_get_expr(p.polwithcheck,p.polrelid)) ORDER BY p.polname) FROM pg_policy p WHERE p.polrelid=c.oid),'[]'::jsonb),
 'constraints',COALESCE((SELECT jsonb_agg(pg_get_constraintdef(k.oid,true) ORDER BY k.conname) FROM pg_constraint k WHERE k.conrelid=c.oid),'[]'::jsonb),
 'triggers',COALESCE((SELECT jsonb_agg(jsonb_build_object('definition',pg_get_triggerdef(g.oid,true),'enabled',g.tgenabled,'function',pg_get_functiondef(g.tgfoid)) ORDER BY g.tgname) FROM pg_trigger g WHERE g.tgrelid=c.oid AND NOT g.tgisinternal),'[]'::jsonb)) ORDER BY c.relname) FROM rel c WHERE c.relkind<>'S'),'[]'::jsonb),
 'sequenceCount',(SELECT count(*)::int FROM rel WHERE relkind='S')) AS catalog FROM ns CROSS JOIN me`;
function acceptable(c,e){
 if(!c||c.database!==e.database||c.role!==e.role||c.loginRole!==e.role||c.schema!==e.schema||c.schemaUsage!==true||c.sequenceCount!==0)return false;
 for(const k of ['privileged','member','databaseOwner','databaseCreate','databaseTemp','schemaOwner','schemaCreate','foreignSchemaCreate','foreignAccess','userRoutineAccess'])if(c[k]!==false)return false;
 if(!Array.isArray(c.tables)||c.tables.length!==Object.keys(tables).length||new Set(c.tables.map(t=>t.name)).size!==c.tables.length)return false;
 for(const t of c.tables){
  if(!Object.hasOwn(tables,t.name)||t.kind!=='r'||t.owner!==false||t.rls!==true||t.forceRls!==true||t.select!==read.has(t.name)||t.insert!==(t.name==='sessions')||t.update!==false||t.otherWrite!==false||!Array.isArray(t.policies)||!t.policies.length||!Array.isArray(t.constraints)||!t.constraints.length||!Array.isArray(t.triggers)||(t.name==='sessions'&&!t.triggers.length)||!Array.isArray(t.columns)||t.columns.length!==tables[t.name].length||new Set(t.columns.map(x=>x.name)).size!==t.columns.length)return false;
  for(const col of t.columns){if(!tables[t.name].includes(col.name)||col.select!==read.has(t.name)||col.insert!==(t.name==='sessions')||col.update!==(t.name==='sessions'&&changes.has(col.name))||col.references!==false)return false;}
 }
 return true;
}
// Read-only, fail-closed; role/schema fingerprint must come from the independent
// migration/tenant-policy review. This does not establish admission or currentness.
export async function verifyHcSessionRuntimeRole({enabled=false,environment,deployment,client,review}={}){
 if(enabled!==true||environment!=='test'||deployment?.projectId!==scope.projectId||deployment?.environmentId!==scope.environmentId||typeof client?.query!=='function'||!name(review?.database)||!name(review?.role)||!name(review?.schema)||review.schema.startsWith('hc_session_fixture_')||!digest(review?.catalogDigest))return false;
 try{const r=await client.query(sessionRoleCatalogSql,[review.schema]);if(!Array.isArray(r?.rows)||r.rows.length!==1)return false;const c=r.rows[0].catalog;return acceptable(c,review)&&fingerprintHcSessionRoleCatalog(c)===review.catalogDigest;}catch{return false;}
}
