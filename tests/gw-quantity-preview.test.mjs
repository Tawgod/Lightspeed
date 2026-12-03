import test from 'node:test';
import assert from 'node:assert/strict';
import {planGwQuantityPreview} from '../gw-quantity-preview.mjs';

const row={productId:'0001',externalEntryId:'question:0002',quantityFieldId:'entry.0003',mappingReviewed:true,quantityUnit:'SINGLE_ITEM',customerUnits:5,storeExtraUnits:2,packSize:4,packReviewed:true,reviewedSurplusUnits:1};
const input={campaignId:'fictional-campaign',sourceRevision:'r1',complete:true,rows:[row]};
const withRow=changes=>({...input,rows:[{...row,...changes}]});
const cases=[
 ['reviewed pack conversion',input,r=>{assert.equal(r.state,'PREVIEW_ONLY');assert.equal(r.lines[0].supplierPacks,2);assert.equal(r.lines[0].supplierUnits,8);assert.equal(r.lines[0].surplusUnits,1);assert.equal(r.lines[0].productId,'0001');assert.equal(r.lines[0].quantityFieldId,'entry.0003')}],
 ['unreviewed rounding',withRow({reviewedSurplusUnits:0}),'SURPLUS_REVIEW_REQUIRED'],
 ['incomplete source',{...input,complete:false},'INCOMPLETE_SNAPSHOT'],
 ['unreviewed field',withRow({mappingReviewed:false}),'UNVERIFIED_FIELD'],
 ['duplicate field',{...input,rows:[row,{...row,productId:'2',externalEntryId:'3'}]},'AMBIGUOUS_MAPPING'],
 ['duplicate product',{...input,rows:[row,{...row,externalEntryId:'3',quantityFieldId:'4'}]},'AMBIGUOUS_MAPPING'],
 ['duplicate external identity',{...input,rows:[row,{...row,productId:'2',quantityFieldId:'4'}]},'AMBIGUOUS_MAPPING'],
 ['unknown units',withRow({quantityUnit:'PACK'}),'UNVERIFIED_QUANTITY_OR_PACK'],
 ['fractional demand',withRow({customerUnits:1.5}),'UNVERIFIED_QUANTITY_OR_PACK'],
 ['negative extras',withRow({storeExtraUnits:-1}),'UNVERIFIED_QUANTITY_OR_PACK'],
 ['unreviewed pack',withRow({packReviewed:false}),'UNVERIFIED_QUANTITY_OR_PACK'],
 ['overflow',withRow({customerUnits:2147483647}),'QUANTITY_OVERFLOW'],
 ['zero demand',withRow({customerUnits:0,storeExtraUnits:0,reviewedSurplusUnits:0}),r=>{assert.equal(r.state,'PREVIEW_ONLY');assert.equal(r.lines[0].supplierPacks,0)}],
 ['single units',withRow({packSize:1,reviewedSurplusUnits:0}),r=>{assert.equal(r.state,'PREVIEW_ONLY');assert.equal(r.lines[0].supplierPacks,7)}],
 ['all-or-nothing preview',{...input,rows:[row,{...row,productId:'2',externalEntryId:'3',quantityFieldId:'4',customerUnits:-1}]},'UNVERIFIED_QUANTITY_OR_PACK']
];
for(const [name,value,expect] of cases)test(name,()=>{
 const before=JSON.stringify(value),result=planGwQuantityPreview(value);
 assert.equal(result.submissionAllowed,false);
 assert.equal(JSON.stringify(value),before);
 if(typeof expect==='function')expect(result);
 else{assert.equal(result.state,'REVIEW_REQUIRED');assert.equal(result.reason,expect);assert.deepEqual(result.lines,[])}
});
