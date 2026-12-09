// Presentation-only label allocation from independently admitted, line-specific
// customer allocations. Never infer a customer or change inventory/order state.
import {buildLabelPrintRequest} from './label-print-request.mjs';
const integer=n=>Number.isSafeInteger(n)&&n>=0&&n<=1000;
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
export function prepareAllocatedPoLabels({poId,lines,settings={}}={}){
 if(!id(poId)||!Array.isArray(lines)||!lines.length)throw new TypeError('Exact PO and reviewed lines required');
 const seenLines=new Set(),seenAllocations=new Set(),items=[];
 for(const line of lines){
  if(!line||!id(line.lineId)||seenLines.has(line.lineId)||!integer(line.qty)||line.associationsComplete!==true||!Array.isArray(line.allocations))throw new TypeError('Complete unique PO line allocation required');
  seenLines.add(line.lineId);
  let special=0;
  const rows=[];
  for(const a of line.allocations){
   if(!a||!id(a.allocationId)||seenAllocations.has(a.allocationId)||!id(a.customerId)||typeof a.customerName!=='string'||!a.customerName.trim()||!integer(a.qty)||!a.qty)throw new TypeError('Invalid or duplicate customer allocation');
   seenAllocations.add(a.allocationId);
   special+=a.qty;
   if(special>line.qty)throw new TypeError('Customer allocations exceed selected print quantity');
   rows.push({sku:line.sku,name:line.name,price:line.price,qty:a.qty,soQty:a.qty,customerName:a.customerName});
  }
  if(line.qty>special)items.push({sku:line.sku,name:line.name,price:line.price,qty:line.qty-special,soQty:0,customerName:''});
  items.push(...rows);
 }
 return buildLabelPrintRequest({...settings,sourceId:poId,templateId:'Avery_5960',items});
}
