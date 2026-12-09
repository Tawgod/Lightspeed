// Explicit fresh-schema commissioning of the previously reviewed shared ledger.
// Never change existing schemas, roles, tables, triggers or privileges. Existing
// schema must independently match; no automatic repair of unknown state.
import {readFile} from 'node:fs/promises';
const schema='hc_shared_writer';
const tables={audit:['event_id','occurred_at','record'],catalog_originals:['tenant','key','actor_id','execution_digest','original_digest','original','staged_at'],commands:['tenant','key','digest','approval_digest','target_identity','predecessor','state','event_id','receipt','acknowledgement'],reservations:['tenant','identity','key']};
const fail=()=>Error('SHARED_LEDGER_UNAVAILABLE');
const ok=x=>{if(!x)throw fail()};
export async function verifyAlphaLedger(c){
 const n=(await c.query("SELECT n.nspname, pg_get_userbyid(n.nspowner)=current_user AS owned, NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a WHERE a.grantee=0) AS no_public FROM pg_namespace n WHERE n.nspname=$1",[schema])).rows[0];
 if(!n)return 'ABSENT';
 ok(n.owned&&n.no_public);
 const t=(await c.query("SELECT c.relname,pg_get_userbyid(c.relowner)=current_user AS owned, NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a WHERE a.grantee=0) AS no_public FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1 AND c.relkind='r' ORDER BY c.relname",[schema])).rows;
 ok(t.length===4&&t.every(x=>Object.hasOwn(tables,x.relname)&&x.owned&&x.no_public));
 const columns=(await c.query("SELECT table_name,column_name FROM information_schema.columns WHERE table_schema=$1 ORDER BY table_name,ordinal_position",[schema])).rows;
 for(const [name,cols] of Object.entries(tables))ok(JSON.stringify(columns.filter(x=>x.table_name===name).map(x=>x.column_name))===JSON.stringify(cols));
 const constraints=(await c.query("SELECT c.relname,k.contype,pg_get_constraintdef(k.oid) AS definition FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1 ORDER BY c.relname,k.contype",[schema])).rows;
 const required=[['commands','p','PRIMARY KEY (tenant, key)'],['commands','u','UNIQUE (event_id)'],['reservations','p','PRIMARY KEY (tenant, identity)'],['catalog_originals','p','PRIMARY KEY (tenant, key)'],['audit','p','PRIMARY KEY (event_id)']];
 ok(required.every(([name,type,definition])=>constraints.some(x=>x.relname===name&&x.contype===type&&x.definition===definition)));
 ok(constraints.some(x=>x.relname==='reservations'&&x.contype==='f'&&x.definition.includes('FOREIGN KEY (tenant, key) REFERENCES hc_shared_writer.commands(tenant, key)')));
 const triggers=(await c.query("SELECT c.relname,t.tgname,t.tgenabled,t.tgtype,p.proname,n2.nspname AS function_schema, p.prosrc FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_namespace n2 ON n2.oid=p.pronamespace WHERE n.nspname=$1 AND NOT t.tgisinternal",[schema])).rows;
 ok(triggers.length===2&&[['audit','immutable_audit'],['catalog_originals','immutable_catalog_originals']].every(([table,name])=>triggers.some(t=>t.relname===table&&t.tgname===name&&t.tgenabled==='O'&&Number(t.tgtype)===58&&t.proname==='immutable_audit'&&t.function_schema===schema&&t.prosrc.trim()==="BEGIN RAISE EXCEPTION 'Shared writer audit is append only'; END;")));
 return 'READY';
}
export async function prepareAlphaLedger({pool,install=false,migration=undefined}={}){
 if(typeof pool?.connect!=='function')throw fail();
 const sql=migration??await readFile(new URL('../../db/shared_writer_remote_ledger.sql',import.meta.url),'utf8');
 const c=await pool.connect();try{
  await c.query('BEGIN');await c.query("SET LOCAL lock_timeout='1500ms'");await c.query("SET LOCAL statement_timeout='5000ms'");
  await c.query("SELECT pg_advisory_xact_lock(hashtextextended('hobby-corner:shared-writer-schema/v1',0))");
  const before=await verifyAlphaLedger(c);
  if(before==='ABSENT'){
   if(!install){await c.query('ROLLBACK');return 'ABSENT'}
   await c.query(sql);
   await c.query('REVOKE ALL ON SCHEMA hc_shared_writer FROM PUBLIC');
   await c.query('REVOKE ALL ON FUNCTION hc_shared_writer.immutable_audit() FROM PUBLIC');
   ok(await verifyAlphaLedger(c)==='READY');
  }
  await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK').catch(()=>{});throw fail()}finally{c.release()}
 const checked=await pool.connect();try{return await verifyAlphaLedger(checked)}finally{checked.release()}
}
