import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {extractSupplierPdfText} from '../extension/product-scanner/pdf-text-extraction.mjs';
// Generate simple deterministic PDF fixtures with no dependency on supplier files.
function pdf(pages,blank=false){
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
 const kids=[];
 for(let i=0;i<pages;i++){
  const page=objects.length+1; kids.push(page+' 0 R');
  const text=blank?'':('BT /F1 12 Tf 70 750 Td (Fictional invoice '+(i+1)+') Tj 0 -40 Td (SKU 000123 Quantity 02 Cost 12.50) Tj ET');
  objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents '+(page+1)+' 0 R >>');
  objects.push('<< /Length '+Buffer.byteLength(text)+' >>\nstream\n'+text+'\nendstream');
 }
 objects[1]='<< /Type /Pages /Count '+pages+' /Kids ['+kids.join(' ')+'] >>';
 let s='%PDF-1.4\n';const offsets=[0];
 objects.forEach((o,i)=>{offsets.push(Buffer.byteLength(s));s+=(i+1)+' 0 obj\n'+o+'\nendobj\n'});
 const x=Buffer.byteLength(s);s+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n';
 for(const offset of offsets.slice(1))s+=String(offset).padStart(10,'0')+' 00000 n \n';
 return Buffer.from(s+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+x+'\n%%EOF\n');
}
test('fictional invoice preserves page evidence, literal SKU and fingerprint',async()=>{
 const b=pdf(2),r=await extractSupplierPdfText(b);
 assert.equal(r.status,'REVIEW_REQUIRED');assert.equal(r.pages.length,2);assert.equal(r.pages[1].page,2);assert.match(r.pages[0].text,/000123/);assert.equal(r.complete,false);assert.equal(r.sha256,createHash('sha256').update(b).digest('hex'));
});
test('malformed PDF rejected',async()=>assert.equal((await extractSupplierPdfText(Buffer.from('%PDF-bogus'))).status,'EXTRACTION_FAILED'));
test('blank PDF requires OCR review',async()=>assert.equal((await extractSupplierPdfText(pdf(1,true))).status,'NO_TEXT_OCR_REQUIRED'));
test('21 pages rejected',async()=>assert.equal((await extractSupplierPdfText(pdf(21))).status,'LIMIT_EXCEEDED'));
test('oversized or non-PDF inputs rejected',async()=>{assert.equal((await extractSupplierPdfText(Buffer.alloc(5000001))).status,'INVALID_PDF');assert.equal((await extractSupplierPdfText(Buffer.from('not pdf'))).status,'INVALID_PDF')});

import {validatePdfTextSource,readPdfSelection,previewPdfSelections} from '../extension/product-scanner/document-intake.mjs';
const span=(source,page,value)=>{const start=source.pages[page-1].text.indexOf(value);assert.ok(start>=0);return {page,start,end:start+value.length};};
test('actual extractor output maps explicitly selected fields with page provenance and literal zeros',async()=>{
 const b=pdf(2),source=await extractSupplierPdfText(b);const first={sku:span(source,1,'000123'),quantity:span(source,1,'02'),unitCost:span(source,1,'12.50')};const second={sku:span(source,2,'000123'),quantity:span(source,2,'02')};
 const result=previewPdfSelections({source,documentType:'INVOICE',rows:[first,second]});assert.equal(result.status,'REVIEW_REQUIRED');assert.equal(result.complete,false);assert.equal(result.requiresReview,true);assert.equal(result.sourceSha256,createHash('sha256').update(b).digest('hex'));assert.deepEqual(result.lines[0].values,{sku:'000123',quantity:'02',unitCost:'12.50'});assert.deepEqual(result.lines[1].evidence.sku,second.sku);assert.equal(result.lines[1].evidence.sku.page,2);assert.equal(result.lines[0].warnings.length,0);
});
const mockSource={status:'REVIEW_REQUIRED',complete:false,sha256:'a'.repeat(64),pages:[{page:1,text:' 0001 😀\n=1+1 bad qty'},{page:2,text:'02 1.20'}]};
test('review rejects unverified shape, excess UTF-8 output, nonsequential pages and OCR-only input',()=>{
 assert.throws(()=>validatePdfTextSource({...mockSource,complete:true}),/INVALID_PDF_TEXT_SOURCE/);assert.throws(()=>validatePdfTextSource({...mockSource,sha256:'fake'}));assert.throws(()=>validatePdfTextSource({...mockSource,pages:[{page:2,text:'data'}]}),/INVALID_PDF_PAGE/);assert.throws(()=>validatePdfTextSource({...mockSource,pages:[{page:1,text:'é'.repeat(500001)}]}),/LIMIT_EXCEEDED/);assert.throws(()=>validatePdfTextSource({...mockSource,pages:[{page:1,text:'\n '}]}),/NO_TEXT_OCR_REQUIRED/);
});
test('manual selection must be in bounds and preserve exact source text and Unicode',()=>{
 assert.equal(readPdfSelection(mockSource,{page:1,start:0,end:6}).value,' 0001 ');const emoji=span(mockSource,1,'😀');assert.equal(readPdfSelection(mockSource,emoji).value,'😀');assert.throws(()=>readPdfSelection(mockSource,{...emoji,end:emoji.end-1}));assert.throws(()=>readPdfSelection(mockSource,{page:1,start:0,end:999}));assert.throws(()=>readPdfSelection(mockSource,{page:0,start:0,end:1}));assert.throws(()=>readPdfSelection(mockSource,{page:1,start:0,end:1}),/EMPTY_PDF_SELECTION/);
});
test('review requires explicit document type and warns about cross-page, repeated and malformed evidence',()=>{
 const row={sku:span(mockSource,1,'0001'),description:span(mockSource,1,'=1+1'),quantity:span(mockSource,1,'bad qty'),unitCost:span(mockSource,2,'1.20')};
 assert.throws(()=>previewPdfSelections({source:mockSource,documentType:'UNKNOWN',rows:[row]}),/CONFIRM_DOCUMENT_TYPE/);const result=previewPdfSelections({source:mockSource,documentType:'INVOICE',rows:[row,row]});assert.ok(result.lines[0].warnings.includes('FORMULA_LIKE_TEXT'));assert.ok(result.lines[0].warnings.includes('REVIEW_quantity'));assert.ok(result.lines[0].warnings.includes('MULTI_PAGE_ROW_REVIEW'));assert.ok(result.lines[1].warnings.includes('REUSED_SOURCE_SELECTION'));assert.throws(()=>previewPdfSelections({source:mockSource,documentType:'INVOICE',rows:[{unknown:row.sku}]}),/INVALID_MAPPING/);
});
