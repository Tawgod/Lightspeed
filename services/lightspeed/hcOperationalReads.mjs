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
  // Exact supplier consignment metadata is checked before line disclosure.
  // Accept an exact singleton collection as well as a detail object; do not
  // depend on an unrelated record or a browser assertion of PO type.
  const rawMeta=await transport.request('/api/2026-07/consignments/'+encodeURIComponent(poId));
  const meta=row(rawMeta),p=Array.isArray(meta?.data)&&meta.data.length===1?meta.data[0]:Array.isArray(meta)&&meta.length===1?meta[0]:meta;
  if(p?.id!==poId||p.type!=='SUPPLIER'||p.deleted_at){const e=Error('PO_METADATA_UNVERIFIED');e.code='LIGHTSPEED_PO_METADATA_UNVERIFIED';throw e}
  const raw=await transport.request('/api/2.0/consignments/'+encodeURIComponent(poId)+'/products');
  const lines=requireLightspeedRows(raw);need(lines.length<=1000);
  const result=[];
  for(const l of lines){
   const productId=l.product_id??l.product?.id;if(!id(productId))continue;
   // Legacy rows can lack a line ID. Preserve the observation for display,
   // but never invent a line ID or treat it as an executable receipt target.
   const d={lineId:id(l.id)?l.id:null,productId,ordered:decimal(l.count??l.quantity_ordered??l.quantity),received:decimal(l.received??l.quantity_received)};
   copy(d,'name',l.product?.name??l.name);copy(d,'sku',l.product?.sku??l.sku);result.push(d);
  }
  const known=result.filter(l=>l.lineId!==null);if(new Set(known.map(l=>l.lineId)).size!==known.length){const e=Error('PO_LINE_DUPLICATE');e.code='LIGHTSPEED_PO_LINE_DUPLICATE';throw e}
  return {data:{...po(p),lines:result},complete:false};
 }
 async function items({ids}){
  // Restore the original exact product detail method. Parallel bounded
  // reads avoid serial N+1 delays; unknown products are explicitly omitted.
  const results=[];
  for(let offset=0;offset<ids.length;offset+=8){
   const chunk=await Promise.all(ids.slice(offset,offset+8).map(async productId=>{
    try{const raw=await transport.request('/api/2.0/products/'+encodeURIComponent(productId)),p=row(raw);if(p?.id!==productId)return null;
     const d={productId};copy(d,'name',p.name??p.variant_name);copy(d,'sku',p.sku);const price=decimal(p.price_including_tax);if(price!==null)d.retailIncludingTax=price;
     return d;
    }catch{return null}
   }));results.push(...chunk.filter(Boolean));
  }
  return {data:results,complete:results.length===ids.length};
 }
 async function inventory({productId}){
  // Use the original working inventory endpoint. A product may legitimately
  // have no stock record; do not convert an absent quantity to zero.
  const r=await transport.request('/api/2026-04/inventory/'+encodeURIComponent(productId)),d=r?.data??r;
  let rows=Array.isArray(d)?d:Array.isArray(d?.inventory)?d.inventory:d&&id(d.outlet_id)?[d]:null;
  if(!rows||!rows.length){const p=row(await transport.request('/api/2.0/products/'+encodeURIComponent(productId)));need(p?.id===productId);if(Array.isArray(p.inventory))rows=p.inventory;}
  need(rows&&rows.length<=100);
  const data=rows.map(x=>{
   const outletId=x.outlet_id??x.outlet?.id;need(id(outletId)&&(!x.product_id||x.product_id===productId));
   const out={outletId};
   for(const [k,v] of [['onHand',x.current_amount??x.on_hand??x.quantity??x.count],['reorderPoint',x.reorder_point],['reorderAmount',x.reorder_amount]]){
    if((typeof v==='string'&&/^-?\d{1,18}(?:\.\d{1,8})?$/.test(v))||typeof v==='number'&&Number.isFinite(v))out[k]=String(v);
   }return out;
  });need(new Set(data.map(x=>x.outletId)).size===data.length);return {data,complete:false};
 }
 return {poList,poDetail,items,inventory};
}
