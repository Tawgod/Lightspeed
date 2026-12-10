import test from 'node:test';
import assert from 'node:assert/strict';
import {buildInvoiceProductPrefill as build} from '../extension/product-scanner/invoice-product-prefill.mjs';
const draft={draftId:'D',revision:'R',supplierId:'S',outletId:'O',poId:'P',invoiceReference:'0007',currency:'USD'};
const line={lineId:'L',evidenceId:'E',quantity:'4',unit:'EACH',unitCost:'3.25'};
const args={draft,line,invoiceValues:{description:'Miniature paint',supplierSku:'000123',upc:'012345678905',msrp:'7.99',brand:'Paint Co'}};
test('invoice prefill preserves literal identifiers and reviewed purchasing context',()=>{const r=build(args);assert.equal(r.suggestions.name.value,'Miniature paint');assert.equal(r.suggestions.supplierSku.value,'000123');assert.equal(r.suggestions.upc.value,'012345678905');assert.equal(r.suggestions.unitCost.value,'3.25');assert.equal(r.invoiceQuantity,'4');assert.equal(r.supplierId,'S');assert.equal(r.invoiceReference,'0007');assert.equal(r.suggestions.sku.value,null);assert.equal(r.suggestions.retail.value,null);assert.equal(r.writeAuthority,false)});
test('selected catalog values and conflicts stay visible, retail not inferred from MSRP',()=>{const r=build({...args,catalog:{productId:'P1',variantId:null,revision:'C',evidenceId:'CE',supplierId:'OTHER',values:{name:'Paint',sku:'0009',supplierSku:'wrong',upc:'098765432109',retail:'8.50',unitCost:'3.00'}}});assert.equal(r.suggestions.upc.conflict,true);assert.equal(r.suggestions.upc.currentValue,'098765432109');assert.equal(r.suggestions.sku.value,'0009');assert.equal(r.suggestions.retail.value,'8.50');assert.equal(r.suggestions.unitCost.conflict,true);assert.equal(r.suggestions.supplierSku.value,'000123')});
test('same supplier evidence supplements fields; conflicts do not disappear',()=>{const r=build({...args,supplierEvidence:[{supplierId:'S',lineId:'L',evidenceId:'SE',values:{name:'Supplier name',category:'Models',supplierSku:'000124',weight:'2',retail:'9.99',unitCost:'99'}}]});assert.equal(r.suggestions.name.value,'Supplier name');assert.equal(r.suggestions.category.value,'Models');assert.equal(r.suggestions.supplierSku.conflict,true);assert.equal(r.suggestions.retail.value,null);assert.equal(r.suggestions.unitCost.value,'3.25')});
test('reject wrong source line or supplier, stale pricing rule',()=>{assert.throws(()=>build({...args,supplierEvidence:[{supplierId:'X',lineId:'L',evidenceId:'SE',values:{}}]}),/SUPPLIER_EVIDENCE_SCOPE/);assert.throws(()=>build({...args,approvedPricing:{ruleId:'R',evidenceId:'PE',lineId:'L',draftRevision:'OLD',currency:'USD',retail:'5'}}),/INVALID_PRICING_PROPOSAL/)});
test('explicit pricing proposal is labeled and requires review',()=>{const r=build({...args,approvedPricing:{ruleId:'R',evidenceId:'PE',lineId:'L',draftRevision:'R',currency:'USD',retail:'5'}});assert.equal(r.suggestions.retail.value,'5');assert.equal(r.suggestions.retail.source,'PRICING_RULE');assert.equal(r.suggestions.retail.requiresReview,true)});
test('invalid source numeric identifiers/costs not normalized; no false category identity',()=>{const r=build({...args,invoiceValues:{sku:123,unitCost:'9',category:'Models',msrp:'$2'}});assert.equal(r.suggestions.sku.value,null);assert.equal(r.suggestions.msrp.value,null);assert.equal(r.suggestions.unitCost.value,'3.25');assert.equal(r.suggestions.category.value,'Models');assert.ok(r.warnings.some(x=>x.code==='SOURCE_COST_DIFFERS_FROM_REVIEWED_LINE'))});

test('extra invoice fields survive as scoped unresolved evidence without catalog writes',()=>{
 const extra=[{sourceRow:2,columnIndex:3,label:'Maker code',value:'00007'},{sourceRow:2,columnIndex:4,label:'Maker code',value:'=X'}];
 const r=build({...args,line:{...line,sourceRow:2},additionalSourceFields:extra});
 assert.deepEqual(r.additionalSourceFields.map(x=>[x.label,x.value,x.columnIndex,x.disposition]),[['Maker code','00007',3,'UNRESOLVED'],['Maker code','=X',4,'UNRESOLVED']]);
 assert.equal(r.additionalSourceFields[0].lineId,'L');assert.equal(r.additionalSourceFields[0].evidenceId,'E');
 assert.equal(r.invoiceQuantity,'4');assert.equal(r.invoiceUnitCost,'3.25');assert.equal(r.writeAuthority,false);
 assert.equal(r.suggestions.custom.value,null);
});
test('additional field scope, duplicate occurrences and bounds fail closed',()=>{
 const f={sourceRow:2,columnIndex:3,label:'Code',value:'0001'};
 assert.throws(()=>build({...args,additionalSourceFields:[f,f]}),/INVALID_ADDITIONAL_SOURCE_FIELDS/);
 assert.throws(()=>build({...args,line:{...line,sourceRow:3},additionalSourceFields:[f]}),/ADDITIONAL_SOURCE_SCOPE/);
 assert.throws(()=>build({...args,additionalSourceFields:Array(129).fill(f)}),/INVALID_ADDITIONAL_SOURCE_FIELDS/);
});

test('equivalent monetary decimals do not produce false conflicts; literal evidence stays intact',()=>{
 const r=build({...args,invoiceValues:{...args.invoiceValues,unitCost:'3.250000',retail:'5.00'},catalog:{productId:'P1',variantId:null,revision:'C',evidenceId:'CE',values:{unitCost:'3.250',retail:'5'}}});
 assert.equal(r.suggestions.unitCost.conflict,false);
 assert.equal(r.suggestions.retail.conflict,false);
 assert.equal(r.suggestions.retail.candidates.find(c=>c.source==='INVOICE').value,'5.00');
 assert.ok(!r.warnings.some(w=>w.code==='SOURCE_COST_DIFFERS_FROM_REVIEWED_LINE'));
});
