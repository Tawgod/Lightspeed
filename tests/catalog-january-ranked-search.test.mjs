import test from 'node:test';
import assert from 'node:assert/strict';
import {createJanuaryCatalogLookup,validateCatalogMatchText} from '../services/lightspeed/catalogJanuaryLookup.js';
const scope={tenant:'fixture',environment:'test',location:'O',sourceRef:'source',revision:'r1'};
const kinds=['STORE_TAG','SKU','UPC','EAN','ISBN','GTIN','SUPPLIER_SKU','MANUFACTURER_PART','ALIAS','CUSTOM','ITF','JAN'];
const coverage=Object.fromEntries([...kinds,'TARGET','NAME'].map(k=>[k,true]));
const code=(kind,value,extra={})=>({kind,value,verified:true,provenance:'fixture',...extra});
const row=(productId,name,identifiers=[],extra={})=>({productId,variantId:null,variantVerified:true,name,active:true,identifiers,...extra});
const build=(records,c=coverage)=>createJanuaryCatalogLookup({...scope,coverage:c,records});
const search=(l,name,extra={})=>l.searchName({...scope,name,limit:20,...extra});
const ids=r=>r.candidates.map(c=>c.productId);
test('single scan resolves literal SKU UPC CUSTOM and supplier code; distinct scopes and collisions',()=>{
 const l=build([row('a','Kit',[code('SKU','AB-001'),code('UPC','0001'),code('CUSTOM','0002'),code('CUSTOM','0003'),code('SUPPLIER_SKU','004',{supplierId:'S1'})]),row('b','Other',[code('SKU','0002'),code('SUPPLIER_SKU','004',{supplierId:'S2'})])]);
 for(const v of ['AB-001','0001','0003'])assert.equal(l.resolve({...scope,value:v}).status,'EXACT_UNIQUE');
 assert.equal(l.resolve({...scope,value:'0002'}).status,'AMBIGUOUS');assert.equal(l.resolve({...scope,kind:'CUSTOM',value:'0002'}).candidates[0].productId,'a');
 assert.equal(l.resolve({...scope,value:'004'}).status,'AMBIGUOUS');assert.equal(l.resolve({...scope,kind:'SUPPLIER_SKU',supplierId:'S1',value:'004'}).candidates[0].productId,'a');
 for(const v of ['AB001','ab-001','1','2','3'])assert.equal(l.resolve({...scope,value:v}).status,'NO_MATCH');
 assert.equal(build([row('a','Kit',[code('UPC','0001')])],{UPC:true}).resolve({...scope,value:'0001'}).status,'INCOMPLETE');
});
test('rank exact name, prefix and keyword suggestions without treating names as identity',()=>{
 const l=build([row('a','Elite Infantry Blue'),row('b','Blue Elite Infantry'),row('z','Blue Infantry'),row('c','Blue Infantry Expansion'),row('d','Paintbrush')]);
 const r=search(l,'Blue Infantry');assert.equal(r.status,'CANDIDATES');assert.equal(r.candidates[0].productId,'z');assert.equal(r.candidates[1].productId,'c');assert.ok(ids(r).includes('a'));assert.ok(ids(r).includes('b'));assert.ok(!ids(r).includes('d'));
 assert.equal(search(l,'Infantry Blue').status,'CANDIDATES');assert.equal(search(l,'Infan').status,'CANDIDATES');assert.equal(search(l,'zxy').status,'NO_MATCH');assert.equal(l.verifySelection({...scope,productId:'a',variantId:null}).status,'EXACT_UNIQUE');
});
test('only explicitly selected reviewed fields affect candidate search; no raw metadata or ranking reason leaks',()=>{
 const l=build([row('a','Kit Alpha',[],{matchText:{description:['Frost dragon'],supplierDescription:['winter beast'],brand:['Northstar'],manufacturer:['Maker One']}}),row('b','Kit Beta',[],{matchText:{description:[],supplierDescription:[],brand:[],manufacturer:[]}})]);
 for(const [field,q] of [['description','Frost dragon'],['supplierDescription','winter beast'],['brand','Northstar'],['manufacturer','Maker One']]){
  assert.equal(search(l,q).status,'NO_MATCH');const r=search(l,q,{matchFields:['name',field]});assert.equal(r.status,'CANDIDATES');assert.deepEqual(ids(r),['a']);assert.deepEqual(Object.keys(r.candidates[0]),['productId','variantId','name','active']);assert.doesNotMatch(JSON.stringify(r),/Frost dragon|winter beast|Northstar|Maker One/);
 }
 assert.throws(()=>search(l,'x',{matchFields:['description']}));assert.throws(()=>search(l,'x',{matchFields:['name','unknown']}));assert.throws(()=>search(l,'x',{matchFields:['name','name']}));
});
test('missing or malformed reviewed search fields never establish complete absence; explicit empty is verified',()=>{
 const l=build([row('a','Kit',[],{matchText:{description:['Rare dragon']}}),row('b','Other')]);assert.equal(search(l,'Rare dragon',{matchFields:['name','description']}).status,'INCOMPLETE');assert.equal(search(l,'absent',{matchFields:['name','description']}).status,'INCOMPLETE');assert.equal(search(l,'Kit').status,'CANDIDATES');
 const complete=build([row('a','Kit',[],{matchText:{description:[]}})]);assert.equal(search(complete,'absent',{matchFields:['name','description']}).status,'NO_MATCH');
 assert.equal(validateCatalogMatchText({description:'not array'}),false);assert.equal(validateCatalogMatchText({secret:['not permitted']}),false);assert.equal(validateCatalogMatchText({description:['x'.repeat(16385)]}),false);
});
test('deterministic ranking, bounded result, same-name variants and inactive candidates; no identity change',()=>{
 const records=[row('b','Kit'),row('a','Kit',[],{variantId:'V',active:false}),row('a','Kit')];const l=build(records),r=search(l,'Kit',{limit:2});assert.equal(r.status,'INCOMPLETE');assert.deepEqual(r.candidates,search(build([...records].reverse()),'Kit',{limit:2}).candidates);assert.equal(l.verifySelection({...scope,productId:'a',variantId:'V'}).candidates[0].active,false);assert.throws(()=>l.searchName({...scope,revision:'old',name:'Kit',limit:5}));
});
test('legacy partial or normalized code hints are opt-in candidates only, never exact identity',()=>{
 const records=[row('a','Kit',[code('SKU','AB-0012')]),row('b','Other',[code('CUSTOM','AB0012')]),row('c','Third',[code('SUPPLIER_SKU','X-AB0012',{supplierId:'S1'})])];
 const l=build(records);assert.equal(l.resolve({...scope,value:'ab0012'}).status,'NO_MATCH');assert.equal(l.resolve({...scope,value:'AB0012'}).candidates[0].productId,'b');assert.equal(search(l,'ab0012').status,'NO_MATCH');
 const r=search(l,'ab0012',{matchFields:['name','identifier']});assert.equal(r.status,'CANDIDATES');assert.deepEqual(ids(r),['a','b','c']);assert.equal(search(l,'0012',{matchFields:['name','identifier']}).status,'CANDIDATES');
 assert.equal(search(build(records,{SKU:true,NAME:true}),'ab0012',{matchFields:['name','identifier']}).status,'INCOMPLETE');assert.equal(validateCatalogMatchText({identifier:['not a metadata field']}),false);
});
