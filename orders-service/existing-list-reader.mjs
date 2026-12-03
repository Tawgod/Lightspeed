import {unifiedOrderListSql} from '../special-orders-unified-list.mjs';
// Exact existing-table read for the owner-admitted list. The host/DBA must
// provide the scoped read-only transaction and complete canonical mapping.
// This module creates no pool, database, schema, grants or identity provider.
const id=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x);
const exact=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const utc=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const key=(type,sourceId)=>JSON.stringify([type,sourceId]);
const fail=()=>{throw Error('Existing Orders list requires admitted source reconciliation');};
export const admittedOrderListSql=`WITH admitted AS (
 SELECT source_type,source_id,local_customer_id,local_product_id
 FROM jsonb_to_recordset($1::jsonb) AS x(source_type text,source_id text,local_customer_id text,local_product_id text)
), order_rows AS (${unifiedOrderListSql}), matched AS (
 SELECT r.* FROM order_rows r JOIN admitted a
 ON r.source_type=a.source_type AND r.source_id=a.source_id
 AND r.local_customer_id=a.local_customer_id
 AND r.local_product_id IS NOT DISTINCT FROM a.local_product_id
 ORDER BY r.source_type,r.source_id LIMIT $2
)
SELECT to_char(statement_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS observed_at,
 COALESCE(jsonb_agg(to_jsonb(matched) ORDER BY source_type,source_id),'[]'::jsonb) AS rows
FROM matched`;
// Both callbacks belong to the already admitted lease; neither accepts browser
// scope or arbitrary SQL. Only a complete, independently admitted membership
// can prove a complete snapshot. Missing rows never become zero obligations.
export function createExistingOrdersSnapshotReader({scopeRevision,readAdmittedScope,runReadOnly}={}){
 if(typeof scopeRevision!=='string'||!scopeRevision||typeof readAdmittedScope!=='function'||typeof runReadOnly!=='function')fail();
 return async function readRows({limit}={}){
  if(!Number.isSafeInteger(limit)||limit<2||limit>2001)fail();
  const scope=await readAdmittedScope();
  if(!exact(scope,['revision','complete','keys'])||scope.revision!==scopeRevision||scope.complete!==true||!Array.isArray(scope.keys)||scope.keys.length>=limit)fail();
  const expected=new Map(),params=[];
  for(const r of scope.keys){
   if(!exact(r,['sourceType','sourceId','localCustomerId','localProductId'])||!['special-order','preorder-request'].includes(r.sourceType)||!id(r.sourceId)||!id(r.localCustomerId)||!(r.localProductId===null||id(r.localProductId)))fail();
   const k=key(r.sourceType,r.sourceId);if(expected.has(k))fail();
   const v={source_type:r.sourceType,source_id:r.sourceId,local_customer_id:r.localCustomerId,local_product_id:r.localProductId};
   expected.set(k,v);params.push(v);
  }
  // The owner opens a read-only snapshot under its reviewed role and returns
  // the native query result. No query-string interpolation, no fallback.
  const result=await runReadOnly({sql:admittedOrderListSql,params:[JSON.stringify(params),limit]});
  if(!Array.isArray(result?.rows)||result.rows.length!==1)fail();
  const observed=result.rows[0];
  if(!utc(observed?.observed_at)||!Array.isArray(observed.rows)||observed.rows.length!==expected.size)fail();
  const seen=new Set();
  for(const r of observed.rows){
   const k=key(r?.source_type,r?.source_id),e=expected.get(k);
   if(!e||seen.has(k)||r.local_customer_id!==e.local_customer_id||r.local_product_id!==e.local_product_id)fail();seen.add(k);
  }
  return {revision:scopeRevision,complete:true,observedAt:observed.observed_at,rows:observed.rows};
 };
}
