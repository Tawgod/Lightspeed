// Alpha 2 label-only consumer of the existing Core projection. No network,
// credentials, new authority, vendor mutation, or renderer implementation.
import {buildLabelPrintRequest} from './label-print-request.mjs';
const revision='hc-live-catalog-2026-10-v1';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const literal=x=>typeof x==='string'&&x.length>0&&x.length<=256&&x.trim()===x&&!/[\x00-\x1f\x7f]/.test(x);
const fail=m=>{throw new TypeError(m)};
function data(e){
 if(e?.version!=='hc.alpha.read/1'||e.readOnly!==true||e.revision!==revision||typeof e.complete!=='boolean'||e.error||typeof e.observedAt!=='string'||!Number.isFinite(Date.parse(e.observedAt))||!e.data)fail('Verified Alpha catalog response required');
 return e.data;
}
function pair(p){return id(p?.productId)&&(p.variantId===null||p.variantId===p.productId)}
function same(p,q){return pair(p)&&pair(q)&&p.productId===q.productId&&p.variantId===q.variantId}
export function alphaLabelCandidates(envelope){
 const d=data(envelope);
 if(!['CANDIDATES','AMBIGUOUS','INCOMPLETE'].includes(d.status)||!Array.isArray(d.candidates)||d.candidates.length>8)fail('Invalid candidate response');
 const keys=new Set();
 return d.candidates.map(p=>{if(!pair(p)||!literal(p.name)||keys.has(p.productId))fail('Invalid candidate identity');keys.add(p.productId);return {productId:p.productId,variantId:p.variantId,name:p.name}});
}
export function alphaLabelItem({selection,detail,target,qty}={}){
 const s=data(selection),d=data(detail);
 if(selection.complete!==true||s.status!=='VERIFIED_SELECTION'||s.complete!==true||!Array.isArray(s.candidates)||s.candidates.length!==1||!same(s.candidates[0],target)||!same(d,target))fail('Explicit current product selection required');
 // Alpha detail is intentionally partial. Accept only individually verified
 // label fields, never treat its partial flag as full catalog coverage.
 if(!literal(d.name)||!literal(d.sku)||d.sku==='UNKNOWN'||!Array.isArray(d.identifiers)||d.identifiers.filter(x=>x?.kind==='CUSTOM').length!==1||!d.identifiers.some(x=>x?.kind==='CUSTOM'&&x.value===d.sku))fail('Verified primary SKU required');
 if(d.retail?.currency!=='USD'||d.retail.basis!=='price_excluding_tax'||typeof d.retail.amount!=='string'||!/^(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,8})?$/.test(d.retail.amount))fail('Verified USD retail required');
 const [whole,fraction='']=d.retail.amount.split('.');
 if(/[^0]/.test(fraction.slice(2)))fail('Retail requires approved cent rounding');
 if(!Number.isSafeInteger(qty)||qty<1||qty>1000)fail('Invalid label quantity');
 return {productId:d.productId,variantId:d.variantId,sku:d.sku,name:d.name,price:'$'+whole+'.'+fraction.padEnd(2,'0').slice(0,2),qty};
}
export function prepareAlphaLabelList({rows,settings={}}={}){
 if(!Array.isArray(rows)||rows.length>100||!rows.length)fail('Select a bounded product list');
 const seen=new Set();
 const items=rows.map(r=>{const item=alphaLabelItem(r);if(seen.has(item.productId))fail('Duplicate product selection');seen.add(item.productId);return item});
 return buildLabelPrintRequest({...settings,sourceId:'SELECTED_PRODUCTS',templateId:'Avery_5960',items});
}
