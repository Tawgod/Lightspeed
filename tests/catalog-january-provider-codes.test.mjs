import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectJanuaryProviderCodes as inspect} from '../services/lightspeed/catalogJanuaryProviderCodes.js';
import {createJanuaryCatalogLookup} from '../services/lightspeed/catalogJanuaryLookup.js';
const native={providerId:'0001',format:'2026-10'},legacy={providerId:'0001',format:'legacy'};
const codes=[{type:'CUSTOM',code:'000123'},{type:'CUSTOM',code:' 000124 '},{type:'UPC',code:'000000000001'},{type:'EAN',code:'0000000000002'},{type:'ISBN',code:'0000000000003'},{type:'ITF',code:'00000000000004'},{type:'JAN',code:'0000000000005'}];
test('native member list preserves repeated types, exact strings and no inferred SKU',()=>{
 const row={id:'0001',codes,sku:'stale'};const r=inspect(row,native);
 assert.equal(r.status,'OBSERVED');assert.deepEqual(r.codes,codes);assert.equal(r.legacySku,null);
 assert.equal(r.coverageVerified,false);assert.equal(r.identityVerified,false);
 r.codes[0].code='changed';assert.equal(row.codes[0].code,'000123');
});
test('legacy SKU remains separate from native CUSTOM',()=>{
 const r=inspect({id:'0001',sku:'000007',product_codes:codes},legacy);
 assert.equal(r.status,'OBSERVED');assert.equal(r.legacySku,'000007');assert.deepEqual(r.codes,codes);
 assert.equal(inspect({id:'0001',product_codes:[]},legacy).status,'OBSERVED');
});
test('missing, conflicting, wrong member and malformed lists fail closed',()=>{
 for(const row of [{id:'0002',codes},{id:'0001'},{id:'0001',codes:null},{id:'0001',codes:[]},{id:'0001',codes,product_codes:codes},{id:'0001',codes:[...codes,{type:'OTHER',code:'x'}]},{id:'0001',codes:[...codes,{type:'UPC',code:123}]},{id:'0001',codes:[null]},{id:'0001',codes:[{type:'CUSTOM',code:'  '}]}]){
  const r=inspect(row,native);assert.equal(r.status,'INCOMPLETE');assert.deepEqual(r.codes,[]);assert.equal(r.coverageVerified,false);
 }
 assert.equal(inspect({id:'0001',sku:123,product_codes:codes},legacy).status,'INCOMPLETE');
 assert.throws(()=>inspect({id:'0001',codes},{providerId:'0001',format:'guess'}));
});
test('duplicate provider entries are preserved and explicitly flagged',()=>{
 const r=inspect({id:'0001',codes:[codes[0],codes[0]]},native);
 assert.equal(r.duplicatePairs,true);assert.equal(r.codes.length,2);assert.equal(r.coverageVerified,false);
});
test('only independently admitted fixture evidence resolves typed codes; no inferred coverage',()=>{
 const r=inspect({id:'0001',codes},native),scope={tenant:'fictional',environment:'test',location:'01',sourceRef:'fixture',revision:'r1'};
 const row={productId:'p',variantId:'v',variantVerified:true,name:'Fixture',active:true,identifiers:r.codes.map(c=>({kind:c.type,value:c.code,verified:true,provenance:'fictional-admission'}))};
 const lookup=createJanuaryCatalogLookup({...scope,records:[row],coverage:{CUSTOM:true,TARGET:true}});
 assert.equal(lookup.resolve({...scope,value:' 000124 ',kind:'CUSTOM'}).status,'EXACT_UNIQUE');
 assert.equal(lookup.resolve({...scope,value:'000123'}).status,'INCOMPLETE');
 assert.equal(lookup.verifySelection({...scope,productId:'p',variantId:'v'}).status,'EXACT_UNIQUE');
 assert.equal(createJanuaryCatalogLookup({...scope,records:[{...row,identifiers:row.identifiers.map(c=>({...c,verified:false}))}],coverage:{CUSTOM:true}}).resolve({...scope,value:'000123',kind:'CUSTOM'}).status,'INCOMPLETE');
});
