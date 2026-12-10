import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDelimited,classifyDocument,suggestColumnMapping,validateIntakeTemplate,previewDocumentRows,DOCUMENT_INTAKE_VERSION} from '../extension/product-scanner/document-intake.mjs';
const template={version:DOCUMENT_INTAKE_VERSION,name:'Fictional vendor invoice',documentType:'INVOICE',sourceType:'CSV',headers:['Vendor SKU','Description','Qty','Unit Cost'],columns:{supplierSku:0,description:1,quantity:2,unitCost:3}};
test('literal delimited values and quoting',()=>{
 assert.deepEqual(parseDelimited('SKU,Description,Qty\r\n000123,"Model, ""Blue""",02\r\n'),[['SKU','Description','Qty'],['000123','Model, "Blue"','02']]);
 assert.deepEqual(parseDelimited('SKU\tQty\n 001 \t2',{delimiter:'\t'}),[['SKU','Qty'],[' 001 ','2']]);
 assert.deepEqual(parseDelimited('a,b,\n1,2,'),[['a','b',''],['1','2','']]);
 assert.throws(()=>parseDelimited('a,"bad'));assert.throws(()=>parseDelimited('a,"b"x'));
});
test('document classification remains advisory',()=>{
 assert.equal(classifyDocument({filename:'invoice-100.pdf'}).suggestedType,'INVOICE');
 assert.equal(classifyDocument({text:'Order confirmation and invoice'}).suggestedType,'UNKNOWN');
 assert.equal(classifyDocument({text:'Tracking number'}).suggestedType,'SHIPPING_NOTICE');
 assert.equal(classifyDocument({}).requiresReview,true);
});
test('suggested columns and ambiguity',()=>{
 const r=suggestColumnMapping(template.headers);assert.deepEqual(r.suggestions,template.columns);
 const duplicate=suggestColumnMapping(['Qty','Quantity']);assert.equal(duplicate.suggestions.quantity,undefined);assert.equal(duplicate.ambiguous.length,1);
});
test('strict template mappings and changed layouts',()=>{
 assert.throws(()=>validateIntakeTemplate({...template,columns:{sku:0,supplierSku:0}}));
 assert.throws(()=>validateIntakeTemplate({...template,columns:{unknown:0}}));
 assert.throws(()=>validateIntakeTemplate({...template,columns:{quantity:4}}));
 assert.equal(previewDocumentRows({rows:[['SKU','Description','Qty','Unit Cost'],['0001','Model','1','2']],template}).status,'TEMPLATE_MISMATCH');
});
test('preview preserves exact values, row evidence and unresolved warnings',()=>{
 const result=previewDocumentRows({rows:[template.headers,['0001','Model','02','1.20'],['','=1+1','oops',''],['0002','Missing columns']],template});
 assert.equal(result.status,'REVIEW_REQUIRED');assert.equal(result.lines[0].values.supplierSku,'0001');assert.equal(result.lines[0].values.quantity,'02');assert.equal(result.lines[0].values.unitCost,'1.20');
 assert.equal(result.lines[1].sourceRow,3);assert.ok(result.lines[1].warnings.includes('FORMULA_LIKE_TEXT'));assert.ok(result.lines[1].warnings.includes('IDENTIFIER_UNRESOLVED'));assert.ok(result.lines[1].warnings.includes('REVIEW_quantity'));
 assert.equal(result.lines[2].values.quantity,null);assert.ok(result.lines[2].warnings.includes('COLUMN_COUNT_MISMATCH'));
});
test('limits reject malformed or excessive sources',()=>{
 assert.throws(()=>parseDelimited('x'.repeat(8193)));assert.throws(()=>parseDelimited(Array(129).fill('a').join(',')));
 assert.throws(()=>previewDocumentRows({rows:[template.headers,[123,'x','2','1']],template}));
});
test('opening BOM is consumed without changing literal identifier evidence',()=>{
 assert.deepEqual(parseDelimited('\uFEFF"Vendor SKU",Qty\r\n000123,02'),[['Vendor SKU','Qty'],['000123','02']]);
 assert.deepEqual(parseDelimited('SKU\tQty\n\uFEFF000123\t02',{delimiter:'\t'}),[['SKU','Qty'],['\uFEFF000123','02']]);
 assert.equal(parseDelimited('\uFEFF').length,0);
});
test('direct row preview enforces aggregate text bound and rejects sparse rows',()=>{
 const row=Array(4).fill('x'.repeat(8192));
 assert.equal(previewDocumentRows({rows:[template.headers,...Array(60).fill(row)],template}).lines.length,60);
 assert.throws(()=>previewDocumentRows({rows:[template.headers,...Array(62).fill(row)],template}),/LIMIT_EXCEEDED/);
 assert.throws(()=>previewDocumentRows({rows:[template.headers,new Array(4)],template}),/INVALID_ROWS/);
 assert.throws(()=>previewDocumentRows({rows:[template.headers,...new Array(1)],template}),/INVALID_ROWS/);
});

test('unmapped columns retain repeated headings, literal values and formula warnings',()=>{
 const headers=['SKU','Qty','Unit Cost','Maker code','Maker code'];
 const t={...template,headers,columns:{sku:0,quantity:1,unitCost:2}};
 const r=previewDocumentRows({rows:[headers,['0001','2','3.25','00007','=X']],template:t});
 assert.deepEqual(r.lines[0].additionalSourceFields,[
  {sourceRow:2,columnIndex:3,label:'Maker code',value:'00007'},
  {sourceRow:2,columnIndex:4,label:'Maker code',value:'=X'}]);
 assert.ok(r.lines[0].warnings.includes('FORMULA_LIKE_TEXT'));
 assert.equal(r.lines[0].values.unitCost,'3.25');
});
test('extra cells remain visible even when source column counts differ',()=>{
 const r=previewDocumentRows({rows:[template.headers,['0001','Model','2','3.25','EXTRA']],template});
 assert.ok(r.lines[0].warnings.includes('COLUMN_COUNT_MISMATCH'));
 assert.deepEqual(r.lines[0].additionalSourceFields,[{sourceRow:2,columnIndex:4,label:'',value:'EXTRA'}]);
});
