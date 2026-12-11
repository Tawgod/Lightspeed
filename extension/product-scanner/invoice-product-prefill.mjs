// Invoice-to-Product Manager display proposals only. Never a catalog write intent.
import {INVOICE_RECONCILIATION_VERSION} from './invoice-po-review.mjs';
export const INVOICE_PREFILL_VERSION='hc.invoice-product-prefill/1';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const literal=(x,n)=>typeof x==='string'&&x.length>0&&x.length<=n&&x.trim().length>0&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(x);
const money=x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,11})(\.[0-9]{1,6})?$/.test(x);
const fields=Object.freeze(['name','sku','supplierSku','upc','ean','isbn','custom','description','unitCost','msrp','mapPrice','retail','brand','category','sourceUrl','imageUrl','weight','weightUnit','length','width','height','dimensionsUnit']);
const prices=new Set(['unitCost','msrp','mapPrice','retail']);
// Compare decimal values exactly without floating point, while retaining source text.
const decimalKey=value=>{const [whole,fraction='']=value.split('.');return whole+'.'+fraction.replace(/0+$/,'')};
const codes=new Set(['sku','supplierSku','upc','ean','isbn','custom']);
const exactText=(x,n)=>literal(x,n)&&x.trim()===x&&!/[\r\n\t]/.test(x);
const valid=(field,value)=>prices.has(field)?money(value):codes.has(field)?exactText(value,256):literal(value,field==='description'?8192:2048);
const candidate=(value,source,evidenceId)=>({value,source,evidenceId});
export function buildInvoiceProductPrefill({draft,line,invoiceValues,additionalSourceFields=[],supplierEvidence=[],catalog=null,approvedPricing=null}={}){
 if(!draft||!id(draft.draftId)||!id(draft.revision)||!id(draft.supplierId)||!id(draft.outletId)||!(draft.poId===null||id(draft.poId))||!exactText(draft.invoiceReference,256)||draft.currency!=='USD'||!line||!id(line.lineId)||!id(line.evidenceId)||!exactText(line.quantity,64)||!exactText(line.unit,64)||!money(line.unitCost)||!invoiceValues||Object.getPrototypeOf(invoiceValues)!==Object.prototype||!Array.isArray(supplierEvidence)||supplierEvidence.length>20)throw Error('INVALID_PREFILL_CONTEXT');
 const options={},warnings=[];
 if(!Array.isArray(additionalSourceFields)||additionalSourceFields.length>128)throw Error('INVALID_ADDITIONAL_SOURCE_FIELDS');
 const columns=new Set();let sourceRow=null,additionalLength=0;
 const additional=additionalSourceFields.map(field=>{
  if(!field||Object.getPrototypeOf(field)!==Object.prototype||!Number.isSafeInteger(field.sourceRow)||field.sourceRow<2||!Number.isInteger(field.columnIndex)||field.columnIndex<0||field.columnIndex>=128||typeof field.label!=='string'||field.label.length>8192||typeof field.value!=='string'||field.value.length>8192||columns.has(field.columnIndex))throw Error('INVALID_ADDITIONAL_SOURCE_FIELDS');
  if(sourceRow!==null&&sourceRow!==field.sourceRow)throw Error('ADDITIONAL_SOURCE_SCOPE');
  if(line.sourceRow!==undefined&&line.sourceRow!==field.sourceRow)throw Error('ADDITIONAL_SOURCE_SCOPE');
  sourceRow=field.sourceRow;columns.add(field.columnIndex);additionalLength+=field.label.length+field.value.length;
  if(additionalLength>2000000)throw Error('ADDITIONAL_SOURCE_LIMIT');
  return {sourceKind:'INVOICE',lineId:line.lineId,evidenceId:line.evidenceId,sourceRow:field.sourceRow,columnIndex:field.columnIndex,label:field.label,value:field.value,disposition:'UNRESOLVED'};
 });
 const add=(field,value,source,evidenceId)=>{
  if(!fields.includes(field)||value===null||value===undefined||value==='')return;
  if(!valid(field,value)){warnings.push({code:'INVALID_SOURCE_FIELD',field,source,evidenceId});return}
  (options[field]??=[]).push(candidate(value,source,evidenceId));
 };
 for(const field of fields)if(field!=='unitCost')add(field,invoiceValues[field],'INVOICE',line.evidenceId);
 // The reviewed purchasing line is authoritative for the invoice cost, not
 // supplier/catalog cost or freight-adjusted landed cost.
 add('unitCost',line.unitCost,'INVOICE',line.evidenceId);
 if(invoiceValues.unitCost!=null&&invoiceValues.unitCost!==''&&(!money(invoiceValues.unitCost)||decimalKey(invoiceValues.unitCost)!==decimalKey(line.unitCost)))warnings.push({code:'SOURCE_COST_DIFFERS_FROM_REVIEWED_LINE',field:'unitCost'});
 for(const e of supplierEvidence){
  if(!e||e.supplierId!==draft.supplierId||e.lineId!==line.lineId||!id(e.evidenceId)||!e.values||Object.getPrototypeOf(e.values)!==Object.prototype)throw Error('SUPPLIER_EVIDENCE_SCOPE');
  for(const field of fields)if(field!=='unitCost'&&field!=='retail')add(field,e.values[field],'SUPPLIER',e.evidenceId);
 }
 if(catalog!==null){
  if(!id(catalog.productId)||!(catalog.variantId===null||id(catalog.variantId))||!id(catalog.revision)||!id(catalog.evidenceId)||!catalog.values||Object.getPrototypeOf(catalog.values)!==Object.prototype)throw Error('INVALID_CATALOG_CANDIDATE');
  // Caller must independently admit the selected catalog identity and projection.
  for(const field of fields)if(field!=='supplierSku')add(field,catalog.values[field],'CATALOG',catalog.evidenceId);
  if(catalog.supplierId===draft.supplierId)add('supplierSku',catalog.values.supplierSku,'CATALOG',catalog.evidenceId);
 }
 if(approvedPricing!==null){
  if(!id(approvedPricing.ruleId)||!id(approvedPricing.evidenceId)||!money(approvedPricing.retail)||approvedPricing.currency!==draft.currency||approvedPricing.lineId!==line.lineId||approvedPricing.draftRevision!==draft.revision)throw Error('INVALID_PRICING_PROPOSAL');
  add('retail',approvedPricing.retail,'PRICING_RULE',approvedPricing.evidenceId);
 }
 // A short invoice description is useful as a name suggestion, not a verified
 // catalog name. Never invent a general SKU from a supplier SKU or barcode.
 if(!options.name?.length&&options.description?.length){
  const d=options.description.find(x=>x.source==='INVOICE')??options.description[0];
  if(d.value.length<=256&&!/[\r\n\t]/.test(d.value))add('name',d.value,'DESCRIPTION_SUGGESTION',d.evidenceId);
 }
 const suggestions={};
 for(const field of fields){
  const values=options[field]??[];
  const distinct=[...new Set(values.map(x=>prices.has(field)?decimalKey(x.value):x.value))];
  const current=values.find(x=>x.source==='CATALOG')??null;
  const proposed=values.find(x=>x.source==='INVOICE')??values.find(x=>x.source==='SUPPLIER')??values.find(x=>x.source==='DESCRIPTION_SUGGESTION')??values.find(x=>x.source==='PRICING_RULE')??current;
  // For current retail prefer the selected catalog price, never MSRP/MAP.
  const preferred=field==='retail'&&current?current:proposed;
  suggestions[field]={value:preferred?.value??null,source:preferred?.source??null,currentValue:current?.value??null,conflict:distinct.length>1,candidates:values,requiresReview:true};
 }
 return {version:INVOICE_PREFILL_VERSION,reconciliationVersion:INVOICE_RECONCILIATION_VERSION,draftId:draft.draftId,draftRevision:draft.revision,lineId:line.lineId,poId:draft.poId,supplierId:draft.supplierId,outletId:draft.outletId,invoiceReference:draft.invoiceReference,currency:draft.currency,invoiceQuantity:line.quantity,invoiceUnit:line.unit,invoiceUnitCost:line.unitCost,productId:catalog?.productId??null,variantId:catalog?.variantId??null,suggestions,additionalSourceFields:additional,warnings,writeAuthority:false};
}
