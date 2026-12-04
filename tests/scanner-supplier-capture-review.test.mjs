import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareSupplierPreview,reviewManualIdentifier} from '../extension/product-scanner/supplier-capture-review.mjs';
const raw=(opts={})=>({candidates:1,requiresSelection:false,identifierReviewRequired:false,identifierEvidence:[{raw:'012345678905',valid:true}],product:{name:'Item',supplierSku:'0007',upc:'012345678905',cost:'0.00',sku:'wrong'},sourceUrl:'https://supplier.invalid/private',...opts});
test('literal zero, supplier SKU not store SKU, no URL or authority',()=>{
 const p=prepareSupplierPreview(raw());assert.equal(p.fields.upc,'012345678905');assert.equal(p.fields.supplierSku,'0007');assert.equal(p.fields.sku,undefined);assert.equal(p.sourceUrl,undefined);assert.equal(p.authority,'LOCAL_REVIEW_ONLY');
});
test('conflicts preserve raw evidence and manual proposal never verifies',()=>{
 const p=prepareSupplierPreview(raw({identifierReviewRequired:true,identifierEvidence:[{raw:'012345678905',valid:true},{raw:'ABC012345678905',valid:false},{raw:null,valid:false}]}));assert.equal(p.fields.upc,'');assert.equal(p.identifierReviewRequired,true);assert.equal(p.identifierEvidence[1].raw,'ABC012345678905');const corrected=reviewManualIdentifier(p,{kind:'CUSTOM',value:'000-A'});assert.deepEqual(corrected.identifierProposal,{kind:'CUSTOM',value:'000-A',verification:'UNVERIFIED_MANUAL_ENTRY'});assert.equal(corrected.fields.upc,'');assert.equal(corrected.identifierReviewRequired,true);assert.equal(p.identifierProposal,null);assert.throws(()=>reviewManualIdentifier(p,{kind:'UPC',value:'ABC012345678905'}),/INVALID_IDENTIFIER_FORMAT/);
});
test('ambiguous product suppresses all preview fields and corrections',()=>{
 const p=prepareSupplierPreview(raw({candidates:2,requiresSelection:true}));assert.deepEqual(p.fields,{});assert.deepEqual(p.identifierEvidence,[]);assert.throws(()=>reviewManualIdentifier(p,{kind:'CUSTOM',value:'000'}));assert.throws(()=>prepareSupplierPreview(raw({identifierEvidence:[{raw:'x',valid:true}]})),/INVALID_IDENTIFIER_EVIDENCE/);
});
test('unsubstantiated or conflicting candidate codes not projected',()=>{
 const unknown=prepareSupplierPreview(raw({identifierEvidence:[]}));assert.equal(unknown.fields.upc,'');assert.equal(unknown.identifierReviewRequired,true);
 const p=prepareSupplierPreview(raw({identifierEvidence:[{raw:'012345678905',valid:true},{raw:'012345678906',valid:true}]}));assert.equal(p.fields.upc,'');assert.equal(p.identifierReviewRequired,true);
});
