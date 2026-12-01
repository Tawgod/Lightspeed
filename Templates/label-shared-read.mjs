// Pure consumer of Core hc.alpha.read/1 projections. No transport or authority.
// Only call with responses from the approved shared runtime or explicit test fixtures.
import {buildLabelPrintRequest} from './label-print-request.mjs';
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const fail=m=>{throw new TypeError(m)};
function read(envelope,revision){
 if(envelope?.version!=='hc.alpha.read/1'||envelope.readOnly!==true||envelope.complete!==true||typeof envelope.revision!=='string'||!envelope.revision.trim()||envelope.error||!envelope.data||typeof envelope.observedAt!=='string'||!Number.isFinite(Date.parse(envelope.observedAt))||new Date(envelope.observedAt).toISOString()!==envelope.observedAt)fail('Complete shared read required');
 if(revision!==undefined&&envelope.revision!==revision)fail('Shared read revision changed');
 return envelope.data;
}
function productItem(envelope,target,revision){
 const p=read(envelope,revision);
 if(!id(target?.productId)||!(target.variantId===null||id(target.variantId))||p.productId!==target.productId||p.variantId!==target.variantId)fail('Product selection changed');
 if(p.retail?.currency!=='USD'||typeof p.retail.amount!=='string'||!/^(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,8})?$/.test(p.retail.amount))fail('Verified USD retail price required');
 const [whole,fraction='']=p.retail.amount.split('.');
 if(/[^0]/.test(fraction.slice(2)))fail('Retail price requires explicit cent rounding policy');
 return {sku:p.sku,name:p.name,price:'$'+whole+'.'+fraction.padEnd(2,'0').slice(0,2)};
}
export function prepareSharedProductLabels({selections,settings={}}={}){
 if(!Array.isArray(selections)||!selections.length)fail('Select products');
 const revision=selections[0]?.envelope?.revision;
 const seen=new Set();
 const items=selections.map(s=>{
  const item=productItem(s.envelope,s,revision);
  const key=JSON.stringify([s.productId,s.variantId]);
  if(seen.has(key))fail('Duplicate selected product');
  seen.add(key);
  return {...item,qty:s.qty};
 });
 return buildLabelPrintRequest({...settings,sourceId:'SELECTED_PRODUCTS',items});
}
// PO projection is not a special-order association contract. Preserve line IDs
// and require an explicit reviewed selection; do not infer customer allocation.
export function prepareSharedPoLabels({poId,poEnvelope,selections,settings={}}={}){
 const po=read(poEnvelope);
 if(!id(poId)||po.poId!==poId||!Array.isArray(po.lines)||!Array.isArray(selections)||!selections.length)fail('Exact PO and selected lines required');
 const lines=new Map();
 for(const l of po.lines){
  if(!id(l.lineId)||lines.has(l.lineId)||!id(l.productId)||!(l.variantId===null||id(l.variantId)))fail('Unresolved PO line identity');
  lines.set(l.lineId,l);
 }
 const seen=new Set();
 const items=selections.map(s=>{
  const line=lines.get(s.lineId);
  if(!line||seen.has(s.lineId))fail('Invalid or duplicate PO selection');
  seen.add(s.lineId);
  if(s.soQty!==undefined&&s.soQty!==0||s.customerName)fail('Shared special-order association not available');
  return {...productItem(s.envelope,line,poEnvelope.revision),qty:s.qty};
 });
 return buildLabelPrintRequest({...settings,sourceId:poId,items});
}
