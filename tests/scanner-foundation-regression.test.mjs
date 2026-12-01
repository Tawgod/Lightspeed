import test from 'node:test';
import assert from 'node:assert/strict';
import {captureSupplierProductPage} from '../extension/product-scanner/page-capture.js';
import {productCompleteness} from '../extension/product-scanner/completeness.js';
import {createScannerLookup} from '../extension/product-scanner/scanner-lookup.mjs';
import {mountScannerLookup} from '../extension/product-scanner/scanner-lookup-ui.mjs';

const product=fields=>({'@type':'Product',name:'Fictional',...fields});
function capture(rows,meta={}){
 const previousDocument=globalThis.document,previousLocation=globalThis.location;
 try{
  globalThis.document={title:'Fixture',body:{innerText:''},querySelectorAll:()=>rows.map(x=>({textContent:JSON.stringify(x)})),querySelector:s=>{const k=Object.keys(meta).find(k=>s.includes('"'+k+'"'));return k?{content:meta[k]}:null}};
  globalThis.location={href:'https://supplier.invalid/item',hostname:'supplier.invalid'};
  return captureSupplierProductPage();
 }finally{if(previousDocument===undefined)delete globalThis.document;else globalThis.document=previousDocument;if(previousLocation===undefined)delete globalThis.location;else globalThis.location=previousLocation;}
}
test('supplier literal identifiers and ambiguity',()=>{
 const x=capture([product({gtin12:'012345678901',sku:'0001'})]);
 assert.equal(x.product.upc,'012345678901');assert.equal(x.product.supplierSku,'0001');
 for(const raw of ['012-345678901',123456789012,' 012345678901 ']){
  const y=capture([product({gtin12:raw})]);assert.equal(y.product.upc,'');assert.equal(y.identifierReviewRequired,true);
 }
 const conflict=capture([product({gtin12:'012345678901',gtin13:'0012345678901'})]);assert.equal(conflict.product.upc,'');assert.equal(conflict.identifierReviewRequired,true);
 const multi=capture([product({gtin12:'012345678901'}),product({gtin12:'012345678902'})],{'product:upc':'012345678901'});assert.equal(multi.requiresSelection,true);assert.equal(multi.product.upc,'');
});
test('completeness unknown is not missing',()=>{
 assert.ok(productCompleteness({}).unknown.includes('UPC'));
 assert.ok(productCompleteness({upcKnown:true}).missing.includes('UPC'));
 assert.ok(!productCompleteness({upc:'0001'}).missing.includes('UPC'));
 assert.ok(productCompleteness({weightKnown:true,weight:'0 lb'}).missing.includes('Weight'));
 assert.ok(productCompleteness({}).unknown.includes('Picture'));
});
const scope={tenant:'fiction',environment:'test',location:'outlet',sourceRef:'fixture',revision:'1'};
const a={productId:'a',variantId:null,name:'A',active:true},b={productId:'b',variantId:'blue',name:'B',active:true};
const response=candidates=>({scope,complete:true,status:candidates.length>1?'AMBIGUOUS':candidates.length?'EXACT_UNIQUE':'NO_MATCH',candidates});
const operations={resolve:({value})=>response(value==='SHARED'?[a,b]:value==='0001'?[a]:[]),verifySelection:({productId,variantId})=>response([a,b].filter(x=>x.productId===productId&&x.variantId===variantId))};
test('exact lookup and explicit selection',async()=>{
 const lookup=createScannerLookup(operations);
 assert.equal((await lookup.search('0001')).selected.productId,'a');
 assert.equal((await lookup.search('1')).status,'NO_MATCH');
 assert.equal((await lookup.search('SHARED')).status,'AMBIGUOUS');
 assert.equal((await lookup.select(b)).selected.variantId,'blue');
 assert.equal((await lookup.search('')).status,'INVALID');
});
test('stale result and revision mismatch fail closed',async()=>{
 let release;const lookup=createScannerLookup({...operations,resolve:q=>q.value==='slow'?new Promise(r=>release=r):operations.resolve(q)});
 const pending=lookup.search('slow');assert.equal((await lookup.search('0001')).status,'SELECTED');release(response([b]));assert.equal(await pending,null);
 const mismatch=createScannerLookup({...operations,verifySelection:q=>({...operations.verifySelection(q),scope:{...scope,revision:'2'}})});
 assert.equal((await mismatch.search('0001')).status,'INCOMPLETE');
});
class El{
 constructor(){this.listeners={};this.children=[];this.disabled=false;this.value='';this.textContent='';}
 addEventListener(k,f){this.listeners[k]=f;}
 removeEventListener(k){delete this.listeners[k];}
 replaceChildren(){this.children=[];}
 append(x){this.children.push(x);}
 focus(){this.focused=true;}
 select(){this.selected=true;}
 querySelector(){return this.button;}
 async fire(k,e={}){return this.listeners[k]?.({preventDefault(){},...e});}
}
test('UI selection, stale buttons, exact launch and teardown',async()=>{
 const els=Object.fromEntries(['identifier-lookup','scan-identifier','lookup-status','lookup-results','lookup-mode'].map(k=>['#'+k,new El()]));
 const form=els['#identifier-lookup'],input=els['#scan-identifier'],results=els['#lookup-results'];form.button=new El();
 const doc={querySelector:k=>els[k],createElement:()=>new El()};let launches=[];
 const dispose=mountScannerLookup(doc,{...operations,fixture:true,openProductManager:x=>launches.push(x)});
 assert.equal(input.disabled,false);input.value='SHARED';await form.fire('submit');assert.equal(results.children.length,2);
 const obsolete=results.children[0];input.value='0001';await input.fire('input');await form.fire('submit');
 await obsolete.fire('click');assert.equal(results.children.length,2);assert.ok(input.focused&&input.selected);
 const launch=results.children[1];await launch.fire('click');assert.deepEqual(launches,[{productId:'a',variantId:null}]);
 await input.fire('keydown',{key:'Escape'});await launch.fire('click');assert.equal(launches.length,1);assert.equal(input.value,'');
 dispose();assert.equal(input.disabled,true);assert.equal(form.listeners.submit,undefined);
 assert.equal(mountScannerLookup({querySelector:()=>null},operations),null);
});
