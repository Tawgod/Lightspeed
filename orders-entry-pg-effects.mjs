// Existing Orders schema effect port. The Core owner supplies the SAME
// transaction client that holds the shared claim, audit and receipt. Never
// instantiate a pool, begin/commit/rollback independently, or run as a route.
const dbid=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const validKey=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{8,100}$/.test(x);
const fail=()=>{throw Error('Order entry effect cannot be verified')};
const one=r=>{if(!Array.isArray(r?.rows)||r.rows.length!==1)fail();return r.rows[0]};
const status=Object.freeze({SPECIAL_ORDER:'OOS',INDIVIDUAL_PREORDER:'PREORDER'});
const exact=(o,ks)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const note=x=>typeof x==='string'&&x.length<=2000&&!x.includes('\0');
const label=x=>typeof x==='string'&&x.trim().length>0&&x.length<=256&&!/[\x00-\x1f\x7f]/.test(x);
const code=x=>x===null||label(x);
export function validatePreparedOrderEntry(p){
 if(!exact(p,['version','requestId','actor','revision','customerId','localCustomerId','customerProviderId','notes','items'])||p.version!=='hc.orders.entry/1'||!validKey(p.requestId)||!dbid(p.actor)||!label(p.revision)||!id(p.customerId)||!dbid(p.localCustomerId)||!id(p.customerProviderId)||!note(p.notes)||!Array.isArray(p.items)||p.items.length<1||p.items.length>50)fail();
 const mapped=new Map(),providers=new Map();
 for(const [n,i] of p.items.entries()){
  if(!exact(i,['productId','variantId','quantity','notes','orderKind','localProductId','providerId','name','sku','upc','status','lineKey'])||!id(i.productId)||!(i.variantId===null||id(i.variantId))||!Number.isSafeInteger(i.quantity)||i.quantity<1||i.quantity>2147483647||!note(i.notes)||!Object.hasOwn(status,i.orderKind)||i.status!==status[i.orderKind]||!dbid(i.localProductId)||!id(i.providerId)||!label(i.name)||!code(i.sku)||!code(i.upc)||i.lineKey!=='hc-order-entry:'+p.requestId+':'+(n+1))fail();
  const identity=JSON.stringify([i.productId,i.variantId,i.providerId]);
  if(mapped.has(i.localProductId)&&mapped.get(i.localProductId)!==identity||providers.has(i.providerId)&&providers.get(i.providerId)!==i.localProductId)fail();
  mapped.set(i.localProductId,identity);providers.set(i.providerId,i.localProductId);
 }
 return structuredClone(p);
}
const keys=p=>p.items.map(i=>i.lineKey);
export function createOrderEntryPgEffects({query}={}){
 if(typeof query!=='function')throw TypeError('Existing transaction query required');
 async function inspect(plan){
  const p=validatePreparedOrderEntry(plan);
  // Do not infer a missing or partial result is rollback; caller owns ledger.
  const r=await query("SELECT o.id::text AS order_id,o.customer_id::text AS customer_id,o.source,o.notes AS order_notes,o.created_by,i.id::text AS item_id,i.product_id::text AS product_id,i.requested_name,i.requested_sku,i.requested_upc,i.quantity,i.status,i.notes AS item_notes,i.import_key,(SELECT count(*)::int FROM order_status_history h WHERE h.special_order_item_id=i.id AND h.old_status IS NULL AND h.new_status=i.status AND h.changed_by=o.created_by AND h.note='Order item created') AS initial_history,(SELECT count(*)::int FROM special_order_items all_items WHERE all_items.special_order_id=o.id) AS item_count FROM special_order_items i JOIN special_orders o ON o.id=i.special_order_id WHERE i.import_key=ANY($1::text[])",[keys(p)]);
  if(!Array.isArray(r?.rows)||r.rows.length!==p.items.length)fail();
  const byKey=new Map(r.rows.map(x=>[x.import_key,x]));
  if(byKey.size!==p.items.length)fail();
  let orderId;const itemIds=new Set();
  for(const i of p.items){
   const x=byKey.get(i.lineKey);
   if(!x||!dbid(x.order_id)||!dbid(x.item_id)||itemIds.has(x.item_id)||orderId!==undefined&&x.order_id!==orderId||x.customer_id!==p.localCustomerId||x.source!=='dashboard'||x.created_by!==p.actor||x.order_notes!==p.notes||x.product_id!==i.localProductId||x.requested_name!==i.name||x.requested_sku!==i.sku||x.requested_upc!==i.upc||x.quantity!==i.quantity||x.status!==i.status||x.item_notes!==i.notes||x.initial_history!==1||x.item_count!==p.items.length)fail();
   orderId=x.order_id;itemIds.add(x.item_id);
  }
  return {requestId:p.requestId,orderId,revision:1};
 }
 async function insert(plan){
  const p=validatePreparedOrderEntry(plan);
  // Deterministic locks; never create or update customer/catalog mappings here.
  const c=one(await query('SELECT id::text AS id,lightspeed_customer_id FROM customers WHERE id=$1::bigint FOR SHARE',[p.localCustomerId]));
  if(c.id!==p.localCustomerId||c.lightspeed_customer_id!==p.customerProviderId)fail();
  const products=[...new Map(p.items.map(i=>[i.localProductId,i])).values()].sort((a,b)=>BigInt(a.localProductId)<BigInt(b.localProductId)?-1:1);
  for(const i of products){
   const x=one(await query('SELECT id::text AS id,lightspeed_product_id,is_active FROM products WHERE id=$1::bigint FOR SHARE',[i.localProductId]));
   if(x.id!==i.localProductId||x.lightspeed_product_id!==i.providerId||x.is_active!==true)fail();
  }
  // Only the shared writer can establish replay. Existing import keys are
  // collision protection, not authorization or an alternate idempotency ledger.
  const existing=await query('SELECT id FROM special_order_items WHERE import_key=ANY($1::text[]) LIMIT 1',[keys(p)]);
  if(!Array.isArray(existing?.rows)||existing.rows.length!==0)fail();
  const h=one(await query("INSERT INTO special_orders(customer_id,source,notes,created_by) VALUES($1::bigint,'dashboard',$2,$3) RETURNING id::text AS id",[p.localCustomerId,p.notes,p.actor]));
  if(!dbid(h.id))fail();
  for(const i of p.items){
   const x=one(await query("INSERT INTO special_order_items(special_order_id,product_id,requested_name,requested_sku,requested_upc,quantity,status,notes,import_key,placeholder_product,product_data_status) VALUES($1::bigint,$2::bigint,$3,$4,$5,$6,$7,$8,$9,FALSE,'COMPLETE') RETURNING id::text AS id",[h.id,i.localProductId,i.name,i.sku,i.upc,i.quantity,i.status,i.notes,i.lineKey]));
   if(!dbid(x.id))fail();
   const a=await query("INSERT INTO order_status_history(special_order_item_id,new_status,note,changed_by) VALUES($1::bigint,$2,'Order item created',$3)",[x.id,i.status,p.actor]);
   if(a?.rowCount!==1)fail();
  }
  const r=await inspect(p);
  if(r.orderId!==h.id)fail();
  return r;
 }
 return Object.freeze({insert,inspect});
}
