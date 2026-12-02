// Unified staff list over the existing authoritative local tables, not another
// order store. Host owns DB connection, authorized scoped read and completeness.
// Do not mount on the legacy unscoped /orders endpoint.
export const unifiedOrderListSql=`
SELECT 'special-order' AS source_type,i.id::text AS source_id,o.id::text AS order_id,
       NULL::text AS campaign_id,NULL::text AS campaign_type,
       CASE WHEN o.source IN ('hc-individual-preorder','hc-january-test-preorder') OR i.status='PREORDER'
                 OR EXISTS (SELECT 1 FROM order_status_history h WHERE h.special_order_item_id=i.id AND (h.old_status='PREORDER' OR h.new_status='PREORDER'))
            THEN 'INDIVIDUAL_PREORDER' ELSE 'SPECIAL_ORDER' END AS order_kind,
       c.id::text AS local_customer_id,c.name AS customer_name,
       i.product_id::text AS local_product_id,i.requested_name AS item_name,i.requested_sku AS sku,
       i.quantity AS requested_quantity,NULL::int AS allocated_quantity,
       NULL::int AS picked_up_quantity,i.status AS request_status,NULL::text AS allocation_status,
       NULL::timestamptz AS pickup_deadline_at,i.created_at AS created_at
FROM special_order_items i JOIN special_orders o ON o.id=i.special_order_id
LEFT JOIN customers c ON c.id=o.customer_id
UNION ALL
SELECT 'preorder-request',pr.id::text,NULL::text,pc.id::text,pc.campaign_type,
       CASE pc.campaign_type WHEN 'GW_WEEKLY' THEN 'GW_PREORDER' WHEN 'GENERAL' THEN 'GENERAL_PREORDER' ELSE 'REVIEW' END,
       c.id::text,c.name,pp.product_id::text,pp.item_description,pp.sku,
       pr.requested_quantity,
       CASE WHEN pa.status IN ('ALLOCATED','READY','PICKED_UP') THEN pa.quantity ELSE 0 END,
       CASE WHEN pa.status='PICKED_UP' THEN pa.quantity ELSE 0 END,
       pr.status,pa.status,pa.pickup_deadline_at,pr.requested_at
FROM preorder_requests pr JOIN preorder_products pp ON pp.id=pr.preorder_product_id
JOIN preorder_campaigns pc ON pc.id=pp.preorder_campaign_id
JOIN customers c ON c.id=pr.customer_id LEFT JOIN preorder_allocations pa ON pa.preorder_request_id=pr.id
`;
// Identity is a source namespace plus literal key, never a name or SKU. Local
// numeric keys are NOT vendor or canonical IDs. Host must resolve/authorize
// canonical mappings before disclosing or using them in a write.
const id=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x);
const qty=x=>Number.isSafeInteger(x)&&x>=0;
const kinds=new Set(['SPECIAL_ORDER','INDIVIDUAL_PREORDER','GENERAL_PREORDER','GW_PREORDER','REVIEW']);
export function projectUnifiedOrderRows(rows){
 if(!Array.isArray(rows))throw TypeError('Admitted rows required');
 const keys=new Set();
 return rows.map(r=>{
  if(!r||!['special-order','preorder-request'].includes(r.source_type)||!id(r.source_id)||!id(r.local_customer_id)||!kinds.has(r.order_kind)||!qty(r.requested_quantity)||r.requested_quantity===0||typeof r.customer_name!=='string'||typeof r.item_name!=='string')throw Error('Invalid order source row');
  const key=r.source_type+':'+r.source_id;
  if(keys.has(key))throw Error('Duplicate source row; reconcile before display');keys.add(key);
  if(r.source_type==='special-order'){
   if(!id(r.order_id)||r.campaign_id!==null||r.allocated_quantity!==null||r.picked_up_quantity!==null||!['SPECIAL_ORDER','INDIVIDUAL_PREORDER'].includes(r.order_kind))throw Error('Invalid special order provenance');
  }else if(!id(r.campaign_id)||r.order_id!==null||!['GENERAL_PREORDER','GW_PREORDER','REVIEW'].includes(r.order_kind)||!qty(r.allocated_quantity)||!qty(r.picked_up_quantity)||r.picked_up_quantity>r.allocated_quantity||r.allocated_quantity>r.requested_quantity)throw Error('Invalid preorder capacity');
  if(typeof r.request_status!=='string'||(r.source_type==='preorder-request'&&(!['REQUESTED','ALLOCATED','CANCELLED','NO_PICKUP','COMPLETED'].includes(r.request_status)||![null,'ALLOCATED','READY','PICKED_UP','RELEASED'].includes(r.allocation_status))))throw Error('Unknown lifecycle state; review required');
  const closed=['CANCELLED','NO_PICKUP','COMPLETED'].includes(r.request_status)||(r.source_type==='preorder-request'&&r.picked_up_quantity===r.requested_quantity);
  // Legacy SO does not track partial fulfillment by line. Do not invent it.
  // For campaign requests, current schema permits one allocation row only.
  const remaining=r.source_type==='preorder-request'?(closed?0:r.requested_quantity-r.picked_up_quantity):closed?0:null;
  const ready=r.source_type==='preorder-request'&&!closed&&r.allocation_status==='READY'?r.allocated_quantity-r.picked_up_quantity:null;
  return Object.freeze({key,kind:r.order_kind,sourceType:r.source_type,sourceId:r.source_id,orderId:r.order_id,campaignId:r.campaign_id,customerName:r.customer_name,itemName:r.item_name,sku:r.sku??null,requested:r.requested_quantity,allocated:r.allocated_quantity,pickedUp:r.picked_up_quantity,remaining,ready,status:r.request_status,allocationStatus:r.allocation_status,closed,historyReview:r.order_kind==='REVIEW'||(r.source_type==='preorder-request'&&r.allocation_status==='RELEASED'&&!closed)});
 });
}
