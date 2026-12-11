// Group admitted unified-list rows using server-owned exact customer mapping.
// Never group by a display name or a guessed provider identifier.
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(x);
export function groupOrdersForReview({rows,customerMappings,view='customer',complete}={}){
 if(complete!==true||!Array.isArray(rows)||!Array.isArray(customerMappings)||!['customer','request'].includes(view))throw Error('CURRENT_SCOPED_ORDERS_REQUIRED');
 const mappings=new Map(),seen=new Set(),groups=new Map();
 for(const m of customerMappings){if(!m||!id(m.key)||!id(m.customerId)||mappings.has(m.key))throw Error('INVALID_CUSTOMER_MAPPING');mappings.set(m.key,m.customerId)}
 for(const r of rows){
  if(!r||!['special-order','preorder-request'].includes(r.sourceType)||!id(r.sourceId)||r.key!==r.sourceType+':'+r.sourceId||seen.has(r.key)||!mappings.has(r.key)||typeof r.customerName!=='string'||typeof r.closed!=='boolean')throw Error('INVALID_ORDER_ROW');
  seen.add(r.key);const customerId=mappings.get(r.key);
  if(r.sourceType==='special-order'&&!id(r.orderId))throw Error('INVALID_ORDER_HEADER');
  const key=view==='customer'?'customer:'+customerId:r.sourceType==='special-order'?'order:'+r.orderId:r.key;
  if(!groups.has(key))groups.set(key,{key,customerId,customerName:r.customerName,items:[],openCount:0,closedCount:0});
  const g=groups.get(key);if(g.customerId!==customerId)throw Error('ORDER_CUSTOMER_CONFLICT');
  g.items.push({...r});if(r.closed)g.closedCount++;else g.openCount++;
 }
 return [...groups.values()];
}
