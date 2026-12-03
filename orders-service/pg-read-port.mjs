import {admittedOrderListSql,createExistingOrdersSnapshotReader} from './existing-list-reader.mjs';
// Compose an already approved dedicated Orders read-only pool. The pool,
// scope resolver, admission and expected database/role are owner inputs.
// No connection string discovery, role creation, DDL, fallback or write path.
const atom=x=>typeof x==='string'&&/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(x);
const literal=x=>typeof x==='string'&&x.length>0&&x.length<=200&&!/[\x00-\x1f\x7f]/.test(x);
const fn=x=>typeof x==='function';
const unavailable=()=>Error('Existing Orders read unavailable');
export function createOrdersPgReadPort({pool,expectedDatabase,expectedRole,expectedSchema,scopeRevision,checkCurrent,readAdmittedScope}={}){
 if(!fn(pool?.connect)||!literal(expectedDatabase)||!atom(expectedRole)||!atom(expectedSchema)||['pg_catalog','pg_temp','information_schema'].includes(expectedSchema)||expectedSchema.startsWith('pg_')||!literal(scopeRevision)||!fn(checkCurrent)||!fn(readAdmittedScope))throw TypeError('Approved Orders PostgreSQL scope required');
 const schema='"'+expectedSchema+'"';
 const current=async()=>{if(await checkCurrent()!==true)throw unavailable()};
 return async function readRows({limit}={}){
  if(!Number.isSafeInteger(limit)||limit<2||limit>2001)throw unavailable();
  let client,begun=false,discard=false,output;
  try{
   await current();
   client=await pool.connect();
   if(!fn(client?.query)||!fn(client?.release))throw unavailable();
   await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   begun=true;
   // Restrict name resolution to the reviewed schema; pg_temp explicitly last.
   await client.query('SET LOCAL search_path TO pg_catalog, '+schema+', pg_temp');
   await client.query("SET LOCAL statement_timeout = '5s'");
   await client.query("SET LOCAL lock_timeout = '1s'");
   await client.query("SET LOCAL idle_in_transaction_session_timeout = '10s'");
   const r=await client.query("SELECT current_database() AS db,current_user AS role,current_setting('transaction_read_only') AS read_only,current_setting('transaction_isolation') AS isolation");
   const facts=r?.rows?.[0];
   if(r?.rows?.length!==1||facts?.db!==expectedDatabase||facts.role!==expectedRole||facts.read_only!=='on'||facts.isolation!=='repeatable read')throw unavailable();
   await current();
   // Scope resolution belongs to the admitted owner, never request headers.
   // Resolve complete source membership on the same read-only transaction.
   // Callback is trusted server code; this is not an arbitrary SQL API.
   const query=async(sql,params=[])=>{
    if(typeof sql!=='string'||!Array.isArray(params))throw unavailable();
    return client.query(sql,params);
   };
   const read=createExistingOrdersSnapshotReader({scopeRevision,readAdmittedScope:()=>readAdmittedScope({query,scopeRevision}),runReadOnly:async({sql,params})=>{
    if(sql!==admittedOrderListSql)throw unavailable();
    await current();return query(sql,params);
   }});
   output=await read({limit});
   // Always roll back, even after a successful read. Never commit any work.
   await client.query('ROLLBACK');begun=false;
   await current();
   return output;
  }catch{
   // A failed BEGIN is not proof that no transaction opened on the server.
   discard=true;throw unavailable();
  }finally{
   if(client){
    if(begun){try{await client.query('ROLLBACK')}catch{discard=true}}
    try{client.release(discard)}catch{}
   }
  }
 };
}
