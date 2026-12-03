import test from 'node:test';
import assert from 'node:assert/strict';
import {validateWebpageTemplate,previewWebpageTemplate,WEB_TEMPLATE_VERSION} from '../extension/product-scanner/webpage-template.mjs';
const template={version:WEB_TEMPLATE_VERSION,name:'Fictional supplier order',documentType:'ORDER_CONFIRMATION',hostname:'supplier.invalid',pathPrefix:'/orders',rowSelector:'.item',fields:{supplierSku:'.sku',quantity:'.qty',description:'.name'}};
const source={protocol:'https:',hostname:'supplier.invalid',pathname:'/orders/100'};
const node=textContent=>({textContent,matches:()=>false,querySelector:()=>null});
const row=(cells)=>({querySelectorAll:s=>cells[s]||[]});
const root=rows=>({querySelectorAll:s=>s==='.item'?rows:[]});
test('web template captures literal fields and repeated rows',()=>{
 const result=previewWebpageTemplate({template,source,root:root([row({'.sku':[node('0001')],'.qty':[node('02')],'.name':[node('Model')]}),row({'.sku':[node(' 0002 ')],'.qty':[node('1')],'.name':[node('Kit')]})])});
 assert.equal(result.status,'REVIEW_REQUIRED');assert.equal(result.lines.length,2);assert.equal(result.lines[0].values.supplierSku,'0001');assert.equal(result.lines[1].values.supplierSku,' 0002 ');assert.equal(result.lines[1].sourceRow,2);
});
test('web template requires exact source and safe selector vocabulary',()=>{
 for(const invalid of ['.sku, .other','input[value]','a[href]','div:has(input)','script + div'])assert.throws(()=>validateWebpageTemplate({...template,fields:{supplierSku:invalid}}));
 for(const mismatch of [{...source,hostname:'other.invalid'},{...source,pathname:'/orders-old/100'},{...source,protocol:'http:'}])assert.equal(previewWebpageTemplate({template,source:mismatch,root:root([])}).status,'SOURCE_MISMATCH');
 assert.equal(previewWebpageTemplate({template:{...template,pathPrefix:'/'},source,root:root([])}).status,'NO_ROWS');
});
test('web missing, ambiguous and unsafe content remain unresolved',()=>{
 const result=previewWebpageTemplate({template,source,root:root([row({'.sku':[node('0001'),node('0002')],'.qty':[{...node('secret'),matches:()=>true}]})])});
 assert.equal(result.lines[0].values.supplierSku,null);assert.equal(result.lines[0].values.quantity,null);assert.equal(result.lines[0].values.description,null);assert.ok(result.lines[0].warnings.includes('AMBIGUOUS_supplierSku'));assert.ok(result.lines[0].warnings.includes('UNSAFE_quantity'));
 assert.equal(previewWebpageTemplate({template,source,root:root(Array(2001).fill(row({})))}).status,'LIMIT_EXCEEDED');
});
test('hidden or editable ancestors and descendants cannot disclose selected text',()=>{
 const hidden={...node('hidden canary'),closest:s=>s.includes('[hidden]')?{}:null};
 const editable={...node('editable canary'),closest:s=>s.includes('[contenteditable]')?{}:null};
 const parent={...node('descendant canary'),querySelector:s=>s.includes('[aria-hidden="true"]')?{}:null};
 const r=previewWebpageTemplate({template,source,root:root([row({'.sku':[hidden],'.qty':[editable],'.name':[parent]})])});
 assert.deepEqual(r.lines[0].values,{supplierSku:null,quantity:null,description:null});assert.equal(r.lines[0].warnings.length,3);
});
test('web preview stops rather than exposing a truncated oversized document',()=>{
 const big=row({'.sku':[node('x'.repeat(8192))],'.qty':[node('x'.repeat(8192))],'.name':[node('x'.repeat(8192))]});
 assert.equal(previewWebpageTemplate({template,source,root:root(Array(81).fill(big))}).lines.length,81);
 assert.deepEqual(previewWebpageTemplate({template,source,root:root(Array(82).fill(big))}),{status:'LIMIT_EXCEEDED',requiresReview:true,lines:[]});
});
