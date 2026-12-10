// Live reads only, using the existing canonical Lightspeed transport. 
// Keep the original working consignment/product path for PO lines. No raw
// vendor rows, customer contacts, guessed quantities, or mutation behavior.
import {requireLightspeedRows} from './readCollection.js';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const safe=x=>typeof x==='string'&&x.length<=256&&!/[\x00-\x1f\x7f]/.test(x);
const literal=x=>safe(x)&&x.trim().length>0;
const row=x=>x?.data&&!Array.isArray(x.data)?x.data:x;
const decimal=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0?String(x):typeof x==='string'&&/^\d{1,18}(?:\.\d{1,8})?$/.test(x)?x:null;
const integer=x=>typeof x==='string'&&/^\d{1,20}$/.test(x)?x:Number.isSafeInteger(x)&&x>=0?String(x):null;
const need=x=>{if(!x)throw Error('OPERATIONAL_READ_UNAVAILABLE')};
const copy=(o,k,x)=>{if(literal(x))o[k]=x.trim()};
function po(p){
 need(id(p?.id));
 const d={poId:p.id};
 copy(d,'number',typeof p.number==='number'&&Number.isSafeInteger(p.number)?String(p.number):p.number??p.consignment_number??p.order_number??p.reference??p.name);
 copy(d,'name',p.name);copy(d,'status',p.status??p.state);
 copy(d,'date',p.created_at??p.created??p.order_date);
 copy(d,'supplierName',p.supplier?.name??p.supplier_name);
 if(id(p.supplier_id??p.supplier?.id))d.supplierId=p.supplier_id??p.supplier.id;
 if(id(p.outlet_id??p.delivery_outlet_id))d.outletId=p.outlet_id??p.delivery_outlet_id;
 return d;
}
export function createOperationalReads({transport}){
 async function poList({after=null}={}){
  const body=await transport.request('/api/2026-07/consignments?type=SUPPLIER&page_size=100'+(after?'&after='+encodeURIComponent(after):''));
  const rows=requireLightspeedRows(body);need(rows.length<=1000);
  // Legacy consignment API is the original stock-order source. A vendor
  // returning a non-supplier record is never passed through.
  const items=rows.filter(x=>!x.deleted_at&&x.type==='SUPPLIER'&&id(x.id)).map(po);need(items.length<=100);need(new Set(items.map(x=>x.poId)).size===items.length);
  const cursor=integer(body?.version?.max);
  const next=rows.length&&cursor&&(!after||BigInt(cursor)>BigInt(after))?cursor:null;
  return {data:{items,next},complete:rows.length===0||rows.length<100&&!next&&items.length===rows.length};
 }
 async function poDetail({poId}){
  // Modern metadata is independently checked before disclosing legacy lines.
  const p=row(await transport.request('/api/2.0/consignments/'+encodeURIComponent(poId)));
  need(p?.id===poId&&p.type==='SUPPLIER'&&!p.deleted_at);
  const raw=await transport.request('/api/2.0/consignments/'+encodeURIComponent(poId)+'/products');
  const lines=requireLightspeedRows(raw);need(lines.length<=1000);
  const result=lines.map(l=>{
   const productId=l.product_id??l.product?.id;need(id(l?.id)&&id(productId));const d={lineId:l.id,productId,ordered:decimal(l.count??l.quantity_ordered??l.quantity),received:decimal(l.received??l.quantity_received)};
   copy(d,'name',l.product?.name??l.name);copy(d,'sku',l.product?.sku??l.sku);
   return d;
  });need(new Set(result.map(l=>l.lineId)).size===result.length);
  // No assumption that legacy collection is exhaustive. Positive rows may
  // be used for review, not an automatic receipt or allocation.
  return {data:{...po(p),lines:result},complete:false};
 }
 async function items({ids}){
  // Existing versioned search accepts repeat _id filters. Only disclose exact
  // requested products. This is a display projection, not variant/write proof.
  const q=new URLSearchParams({type:'products',page_size:String(ids.length)});
  for(const i of ids)q.append('_id',i);
  const rows=requireLightspeedRows(await transport.request('/api/2026-07/search?'+q));
  need(rows.length<=ids.length&&new Set(rows.map(x=>x.id)).size===rows.length&&rows.every(x=>ids.includes(x.id)));
  const data=rows.map(p=>{
   const d={productId:p.id};copy(d,'name',p.name??p.variant_name);copy(d,'sku',p.sku);
   const price=decimal(p.price_including_tax);if(price!==null)d.retailIncludingTax=price;
   return d;
  });return {data,complete:data.length===ids.length};
 }
 async function inventory({productId}){
  const r=await transport.request('/api/2026-04/inventory/'+encodeURIComponent(productId)),d=r?.data??r;
  const rows=Array.isArray(d)?d:Array.isArray(d?.inventory)?d.inventory:null;need(rows&&rows.length<=100);
  const data=rows.map(x=>{
   need(id(x.outlet_id)&&(!x.product_id||x.product_id===productId));
   const out={outletId:x.outlet_id};
   for(const [k,v] of [['onHand',x.current_amount??x.on_hand??x.quantity],['reorderPoint',x.reorder_point],['reorderAmount',x.reorder_amount]]){
    if((typeof v==='string'&&/^-?\d{1,18}(?:\.\d{1,8})?$/.test(v))||typeof v==='number'&&Number.isFinite(v))out[k]=String(v);
   }return out;
  });need(new Set(data.map(x=>x.outletId)).size===data.length);return {data,complete:false};
 }
 return {poList,poDetail,items,inventory};
}
