import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkspace} from './workspace.mjs';
const d={productId:'000P',variantId:null,sku:'00007',complete:true,revision:'r1',observedAt:'2026-12-03T00:00:00.000Z',identifiers:[{kind:'UPC',value:'0001'},{kind:'CUSTOM',value:'0001'},{kind:'ITF',value:'003'}]};
test('add, replace and remove accumulate on exact staged collection, retain immutable original',()=>{
 const w=createWorkspace();w.previewIdentifier(d,{action:'add',kind:'EAN',value:'000009'});w.previewIdentifier(d,{action:'replace',kind:'UPC',existing:'0001',value:'0002'});const p=w.previewIdentifier(d,{action:'remove',kind:'CUSTOM',existing:'0001'});
 assert.deepEqual(p.original,d.identifiers);assert.deepEqual(p.proposed,[{kind:'UPC',value:'0002'},{kind:'ITF',value:'003'},{kind:'EAN',value:'000009'}]);assert.equal(p.operations.length,3);assert.equal(p.executionEnabled,false);assert.equal(p.globalDuplicateCheck,'UNVERIFIED');assert.equal(w.list().length,1);assert.equal(d.sku,'00007');p.original[0].value='tampered';assert.equal(w.list()[0].original[0].value,'0001');
});
test('edit staged code, reject duplicate and invalid exact selection without changing preview',()=>{
 const w=createWorkspace();w.previewIdentifier(d,{action:'add',kind:'ISBN',value:'00042'});const p=w.previewIdentifier(d,{action:'replace',kind:'ISBN',existing:'00042',value:'00043'});
 assert.throws(()=>w.previewIdentifier(d,{action:'add',kind:'ISBN',value:'00043'}),/not already present/);assert.throws(()=>w.previewIdentifier(d,{action:'remove',kind:'ISBN',existing:'00042'}),/one exact/);assert.deepEqual(w.list(),[p]);
});
test('reverting exactly to original removes staged collection; distinct variants independent',()=>{
 const w=createWorkspace();const other={...d,variantId:'V001'};w.previewIdentifier(other,{action:'add',kind:'CUSTOM',value:'000X'});w.previewIdentifier(d,{action:'add',kind:'CUSTOM',value:'000Y'});const p=w.previewIdentifier(d,{action:'remove',kind:'CUSTOM',existing:'000Y'});assert.equal(p.status,'UNCHANGED');assert.equal(w.list().length,1);assert.equal(w.list()[0].variantId,'V001');w.remove(w.list()[0]);assert.equal(w.list().length,0);
});
test('changed original, stale revision or earlier observation rejects cumulative preview',()=>{
 const w=createWorkspace();const p=w.previewIdentifier(d,{action:'add',kind:'UPC',value:'0010'});const op={action:'remove',kind:'UPC',existing:'0001'};
 for(const candidate of [{...d,revision:'r2'},{...d,observedAt:'2026-12-02T00:00:00.000Z'},{...d,identifiers:[]}])assert.throws(()=>w.previewIdentifier(candidate,op),/STALE_REVISION/);assert.deepEqual(w.list(),[p]);
 const next={...d,observedAt:'2026-12-03T01:00:00.000Z'};assert.equal(w.previewIdentifier(next,op).observedAt,d.observedAt);
});
test('bounded history and disposal, incomplete and noneditable code collection remain denied',()=>{
 const w=createWorkspace();for(let i=0;i<20;i++)w.previewIdentifier(d,{action:'add',kind:'UPC',value:'100'+i});const before=w.list();assert.throws(()=>w.previewIdentifier(d,{action:'add',kind:'UPC',value:'2000'}),/Maximum 20/);assert.deepEqual(w.list(),before);assert.throws(()=>w.previewIdentifier({...d,complete:false},{action:'add',kind:'UPC',value:'2000'}),/Verified/);assert.throws(()=>w.previewIdentifier(d,{action:'remove',kind:'ITF',existing:'003'}),/editable type/);w.clear();assert.equal(w.list().length,0);
});
