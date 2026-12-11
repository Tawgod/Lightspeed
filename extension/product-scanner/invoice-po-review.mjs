// Scanner invoice reconciliation proposal, not a provider, authorization or writer.
// Purchasing host must independently admit all evidence, capabilities and receipts.
export const INVOICE_RECONCILIATION_VERSION='hc.invoice-po-review/1';
const fail=k=>{throw Error(k)};
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const literal=v=>typeof v==='string'&&v.length>0&&v.length<=256&&v.trim()===v&&!/[\x00-\x1f\x7f]/.test(v);
const decimal=(v,scale)=>{
 if(typeof v!=='string'||!new RegExp('^(0|[1-9][0-9]{0,11})(\\.[0-9]{1,'+scale+'})?$').test(v))fail('INVALID_DECIMAL');
 const [a,b='']=v.split('.');return BigInt(a)*10n**BigInt(scale)+BigInt(b.padEnd(scale,'0'));
};
const cents=v=>decimal(v,2);
const unit=v=>decimal(v,6);
const qty=v=>{if(typeof v!=='string'||!/^[1-9][0-9]{0,8}$/.test(v))fail('INVALID_QUANTITY');return BigInt(v)};
const format=(n,scale=2)=>{const sign=n<0n?'-':'';n=n<0n?-n:n;const f=10n**BigInt(scale);return sign+(n/f)+'.'+(n%f).toString().padStart(scale,'0')};
const round=(n,d)=>(n+d/2n)/d;
const unique=(rows,key)=>{const s=new Set();for(const r of rows){if(!r||!id(r[key])||s.has(r[key]))fail('DUPLICATE_OR_INVALID_ID');s.add(r[key])}};
const pair=x=>id(x?.productId)&&(x.variantId===null||id(x.variantId));
const samePair=(a,b)=>a?.productId===b?.productId&&a?.variantId===b?.variantId;
// Single shared source-line handoff. Only the trusted host may bind verified
// catalog evidence to it; a browser assertion or a supplier code is not proof.
export function reviewResolution({draft,line,resolution}){
 if(!draft||!line||!resolution||!id(draft.draftId)||!id(draft.revision)||!id(draft.supplierId)||!id(draft.outletId)||!(draft.poId===null||id(draft.poId))||!id(line.lineId))fail('INVALID_REVIEW_CONTEXT');
 if(resolution.version!==INVOICE_RECONCILIATION_VERSION||resolution.draftId!==draft.draftId||resolution.draftRevision!==draft.revision||resolution.lineId!==line.lineId||resolution.poId!==draft.poId||resolution.supplierId!==draft.supplierId||resolution.outletId!==draft.outletId||!pair(resolution)||!id(resolution.catalogRevision)||!id(resolution.evidenceId)||!['VERIFIED_SELECTION','VERIFIED_PRODUCT_WRITE'].includes(resolution.kind)||!(resolution.kind==='VERIFIED_SELECTION'?resolution.productReceiptId===null:id(resolution.productReceiptId)))fail('RESOLUTION_MISMATCH');
 return Object.freeze({version:INVOICE_RECONCILIATION_VERSION,draftId:draft.draftId,draftRevision:draft.revision,lineId:line.lineId,poId:draft.poId,supplierId:draft.supplierId,outletId:draft.outletId,productId:resolution.productId,variantId:resolution.variantId,catalogRevision:resolution.catalogRevision,evidenceId:resolution.evidenceId,kind:resolution.kind,productReceiptId:resolution.productReceiptId});
}
// Largest remainder, deterministic source line ID tie-break; signed allocation
// for invoice discounts. No floating-point arithmetic or silent rounding plug.
export function allocateCharge(amount,weights){
 if(typeof amount!=='bigint'||!Array.isArray(weights)||!weights.length||weights.length>2000)fail('INVALID_ALLOCATION');
 unique(weights,'lineId');
 if(weights.some(x=>typeof x.weight!=='bigint'||x.weight<0n))fail('INVALID_WEIGHT');
 const sum=weights.reduce((s,x)=>s+x.weight,0n),sign=amount<0n?-1n:1n,total=amount*sign;
 if(sum===0n&&total!==0n)fail('ZERO_ALLOCATION_BASIS');
 if(sum===0n)return weights.map(x=>({lineId:x.lineId,amount:0n}));
 const shares=weights.map(x=>({lineId:x.lineId,amount:total*x.weight/sum,remainder:total*x.weight%sum}));
 let rest=total-shares.reduce((s,x)=>s+x.amount,0n);
 const order=[...shares].sort((a,b)=>a.remainder>b.remainder?-1:a.remainder<b.remainder?1:a.lineId<b.lineId?-1:a.lineId>b.lineId?1:0);
 for(const x of order){if(rest===0n)break;x.amount++;rest--}
 return shares.map(x=>({lineId:x.lineId,amount:sign*x.amount}));
}
// v1 intentionally limits to USD, whole EACH quantities, line totals rounded
// to cents, unit prices up to 6 decimals. Unsupported basis requires review.
export function planInvoicePo({draft,lines,charges,invoiceTotal,capabilities,po}={}){
 if(!draft||!id(draft.draftId)||!id(draft.revision)||!id(draft.supplierId)||!id(draft.outletId)||!literal(draft.invoiceReference)||draft.currency!=='USD'||!(draft.poId===null||id(draft.poId))||!Array.isArray(lines)||!lines.length||lines.length>2000||!Array.isArray(charges)||charges.length>200)fail('INVALID_INVOICE');
 unique(lines,'lineId');unique(charges,'chargeId');
 const total=cents(invoiceTotal),issues=[],rows=lines.map(l=>{
  if(l.unit!=='EACH')fail('UNSUPPORTED_UNIT');
  const q=qty(l.quantity),u=unit(l.unitCost),gross=round(q*u,10000n),discount=cents(l.lineDiscount),net=cents(l.lineTotal);
  if(discount>gross||gross-discount!==net)issues.push({code:'SOURCE_LINE_TOTAL_MISMATCH',lineId:l.lineId});
  let resolution=null;
  if(l.resolution!=null){resolution=reviewResolution({draft,line:l,resolution:l.resolution})}
  else issues.push({code:'PRODUCT_REVIEW_REQUIRED',lineId:l.lineId});
  return {lineId:l.lineId,q,net,allocated:0n,resolution,allocations:[]};
 });
 const subtotal=rows.reduce((s,x)=>s+x.net,0n);let expected=subtotal,shipping=0n,duty=0n,excludedTax=0n;
 const chargePlan=[];
 for(const ch of charges){
  const a=cents(ch.amount);
  if(!['SHIPPING','IMPORT_DUTY','LANDED_OTHER','DISCOUNT','TAX','UNKNOWN'].includes(ch.kind))fail('INVALID_CHARGE');
  const signed=ch.kind==='DISCOUNT'?-a:a;expected+=signed;
  if(ch.kind==='UNKNOWN'){issues.push({code:'UNCLASSIFIED_CHARGE',chargeId:ch.chargeId});continue}
  if(ch.kind==='TAX'){
   // Tax treatment must be determined by Purchasing; never capitalize blindly.
   if(ch.treatment!=='SEPARATE'){issues.push({code:'TAX_TREATMENT_REQUIRED',chargeId:ch.chargeId});continue}
   excludedTax+=a;chargePlan.push({chargeId:ch.chargeId,kind:ch.kind,mode:'SEPARATE_TAX',amount:format(a)});continue;
  }
  const native=ch.kind==='SHIPPING'&&capabilities?.shipping===true||ch.kind==='IMPORT_DUTY'&&capabilities?.importDuty===true;
  if(native&&ch.treatment==='NATIVE'){
   if(ch.kind==='SHIPPING')shipping+=a;else duty+=a;
   chargePlan.push({chargeId:ch.chargeId,kind:ch.kind,mode:'NATIVE',amount:format(a)});continue;
  }
  if(ch.treatment!=='ALLOCATE'){issues.push({code:'CHARGE_TREATMENT_REQUIRED',chargeId:ch.chargeId});continue}
  const ids=ch.lineIds??rows.map(r=>r.lineId);
  if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length||ids.some(k=>!rows.some(r=>r.lineId===k)))fail('INVALID_CHARGE_SCOPE');
  const weights=rows.filter(r=>ids.includes(r.lineId)).map(r=>({lineId:r.lineId,weight:r.net}));
  if(signed!==0n&&weights.every(r=>r.weight===0n)){issues.push({code:'ZERO_ALLOCATION_BASIS',chargeId:ch.chargeId});continue}
  const allocated=allocateCharge(signed,weights);
  for(const s of allocated){const r=rows.find(x=>x.lineId===s.lineId);r.allocated+=s.amount;r.allocations.push({chargeId:ch.chargeId,amount:format(s.amount)})}
  chargePlan.push({chargeId:ch.chargeId,kind:ch.kind,mode:'ALLOCATE',amount:format(signed)});
 }
 if(expected!==total)issues.push({code:'INVOICE_TOTAL_MISMATCH',difference:format(total-expected)});
 const proposed=rows.map(r=>{
  const landed=r.net+r.allocated;
  if(landed<0n)issues.push({code:'NEGATIVE_LANDED_COST',lineId:r.lineId});
  const u=landed>=0n?round(landed*10000n,r.q):0n;
  if(round(r.q*u,10000n)!==landed)issues.push({code:'UNIT_COST_ROUNDING_RESIDUAL',lineId:r.lineId,difference:format(landed-round(r.q*u,10000n))});
  return {lineId:r.lineId,productId:r.resolution?.productId??null,variantId:r.resolution?.variantId??null,quantity:r.q.toString(),unit:'EACH',invoiceNet:format(r.net),allocatedCharge:format(r.allocated),proposedUnitCost:format(u,6),proposedLineTotal:format(landed),allocations:r.allocations};
 });
 const proposedTotal=rows.reduce((s,r)=>s+r.net+r.allocated,shipping+duty+excludedTax);
 if(proposedTotal!==total)issues.push({code:'PROPOSED_TOTAL_MISMATCH',difference:format(total-proposedTotal)});
 // Compare only admitted exact source-line links. Never match by row position,
 // name, quantity or cost. Unrelated existing PO lines are preserved.
 let comparison=null;
 if(po!==undefined){
  if(!po||draft.poId===null||po.poId!==draft.poId||po.supplierId!==draft.supplierId||po.outletId!==draft.outletId||po.currency!==draft.currency||po.status!=='OPEN'||po.complete!==true||!id(po.revision)||!Array.isArray(po.lines))fail('PO_NOT_ADMITTED');
  unique(po.lines,'poLineId');
  const seen=new Set(),unrelated=[],differences=[];
  for(const p of po.lines){
   if(p.sourceLineId===null){unrelated.push(p.poLineId);continue}
   const r=proposed.find(x=>x.lineId===p.sourceLineId);
   if(!r||seen.has(r.lineId))fail('INVALID_PO_LINE_BINDING');seen.add(r.lineId);
   if(!r.productId||!samePair(p,r)){differences.push({code:'PO_PRODUCT_MISMATCH',lineId:r.lineId,poLineId:p.poLineId});continue}
   if(p.unit!=='EACH'||qty(p.quantity)!==qty(r.quantity))differences.push({code:'PO_QUANTITY_MISMATCH',lineId:r.lineId,poLineId:p.poLineId});
   if(unit(p.unitCost)!==unit(r.proposedUnitCost))differences.push({code:'PO_COST_MISMATCH',lineId:r.lineId,poLineId:p.poLineId});
  }
  for(const r of proposed)if(!seen.has(r.lineId))differences.push({code:'PO_LINE_MISSING',lineId:r.lineId});
  if(cents(po.shipping)!==shipping)differences.push({code:'PO_SHIPPING_MISMATCH'});
  if(cents(po.importDuty)!==duty)differences.push({code:'PO_DUTY_MISMATCH'});
  comparison={poId:po.poId,revision:po.revision,differences,unrelatedPoLineIds:unrelated,matchedInvoiceScopeOnly:true};
 }
 return {version:INVOICE_RECONCILIATION_VERSION,draftId:draft.draftId,draftRevision:draft.revision,poId:draft.poId,invoiceTotal:format(total),sourceMerchandise:format(subtotal),shipping:format(shipping),importDuty:format(duty),separateTax:format(excludedTax),proposedTotal:format(proposedTotal),lines:proposed,charges:chargePlan,issues,comparison,readyForProposal:issues.length===0,balancedInvoiceScope:issues.length===0&&comparison!==null&&comparison.differences.length===0,writeAuthority:false,cleanupAuthorized:false};
}
