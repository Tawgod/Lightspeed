import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {scannerProductIntent,connectNativeWorkflow} from './native-tool-connections.mjs';
const id='d0a00000-0000-4000-8000-000000000001';
const base={name:'Fixture product',sku:'000123',retail:'0.00'};
test('exact create intent preserves zero, leading zeros and omitted values',()=>{
 assert.deepEqual(scannerProductIntent(base),{...base,codes:[{kind:'CUSTOM',value:'000123'}]});
 assert.deepEqual(scannerProductIntent({...base,codeKind:'UPC',code:'000000001234',supplierId:id,supplierCode:'0007',supplierPrice:'0',description:'Two\nlines',brandId:id,categoryId:id,trackInventory:'no'}),{...base,codes:[{kind:'CUSTOM',value:'000123'},{kind:'UPC',value:'000000001234'}],description:'Two\nlines',brandId:id,categoryId:id,suppliers:[{supplierId:id,code:'0007',price:'0'}],trackInventory:false});
});
test('reject invalid money, unsupported codes, missing supplier and malformed references',()=>{
 for(const value of [{retail:'-1'},{retail:'00.01'},{retail:'1e2'},{retail:'1.1234567'},{sku:' A'},{name:'A\nB'},{code:'0001'},{codeKind:'GTIN',code:'0001'},{codeKind:'UPC'},{supplierPrice:'0'},{supplierId:id,supplierPrice:'-0.01'},{categoryId:'Unknown'},{description:'x'.repeat(2001)},{trackInventory:'maybe'}])assert.throws(()=>scannerProductIntent({...base,...value}),undefined,JSON.stringify(value));
});
test('exact native seam, no change to unrelated pages; embedded script parses',()=>{
 const html='<body><section id="capture"></section></body>';
 const rendered=connectNativeWorkflow('scanner.html',html);
 assert.match(rendered,/id="scanner-create-form"/);assert.match(rendered,/Review and create in Lightspeed/);assert.match(rendered,/Check original receipt/);
 assert.equal((rendered.match(/id="scanner-create-form"/g)||[]).length,1);
 assert.throws(()=>connectNativeWorkflow('scanner.html','<body></body>'),/SCANNER_CREATE_SEAM_CHANGED/);
 assert.equal(connectNativeWorkflow('inventory.html',html),html);
 for(const m of rendered.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(m[1]);
});
