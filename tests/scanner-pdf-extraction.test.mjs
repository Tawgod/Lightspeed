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
