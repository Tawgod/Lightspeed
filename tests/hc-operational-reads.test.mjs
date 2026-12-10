import test from 'node:test';import assert from 'node:assert/strict';import {createAlphaCatalogRead,decodeAlphaCatalogRead} from '../services/lightspeed/hcAlphaCatalogRead.mjs';
const po={id:'PO1',type:'SUPPLIER',number:123,status:'OPEN',supplier_id:'SUP1',supplier:{name:'Fixture supplier'},created_at:'2026-12-10'};
const p={id:'P1',family_id:'F1',variant_name:'Fixture kit',codes:[{type:'CUSTOM',code:'0001'}],active:{in_store:true}};
const requests=[];
const r=createAlphaCatalogRead({domain:'fictional',token:'fixture',currency:'USD',fetchImpl:async(u,o)=>{
 assert.equal(o.method,'GET');const x=new URL(u);requests.push(x);let body;
 if(x.pathname==='/api/2026-07/consignments')body={data:[po,{id:'STOCK1',type:'STOCKTAKE'}],version:{max:123}};
 else if(x.pathname==='/api/2.0/consignments/PO1')body={data:po};
 else if(x.pathname==='/api/2.0/consignments/PO1/products')body={data:[{id:'L1',product_id:'P1',count:4,received:0},{id:'L2',product_id:'P1',count:'2'}]};
 else if(x.pathname==='/api/2026-07/search'){assert.deepEqual(x.searchParams.getAll('_id'),['P1']);body={data:[{id:'P1',name:'Fixture kit',sku:'0001',price_including_tax:0,supply_price:12,secret:'hidden'}]}}
 else if(x.pathname==='/api/2026-07/products'){assert.equal(x.searchParams.get('name'),'Fixture kit');body={data:[{id:'P1',name:'Fixture kit'}]}}
 else if(x.pathname==='/api/2026-10/products/P1')body={data:p};
 else if(x.pathname.endsWith('/family'))body={data:{id:'F1',classification:'STANDARD',products:[{id:'P1'}]}};
 else if(x.pathname==='/api/2026-04/inventory/P1')body={data:[{product_id:'P1',outlet_id:'O1',current_amount:0,reorder_point:0,reorder_amount:4}]};
 else throw Error('fixture path '+x.pathname);
 return new Response(JSON.stringify(body));
}});
test('PO list and legacy line read preserve exact identity and zero vs unknown receipt',async()=>{
 const a=await r.read({operation:'poList',input:{after:null}});assert.equal(a.data.items[0].number,'123');assert.equal(a.data.next,'123');
 const b=await r.read({operation:'poDetail',input:{poId:'PO1'}});assert.equal(b.complete,false);assert.deepEqual(b.data.lines,[{lineId:'L1',productId:'P1',ordered:'4',received:'0'},{lineId:'L2',productId:'P1',ordered:'2',received:null}]);
 const d=await r.read({operation:'itemBatch',input:{ids:['P1']}});assert.deepEqual(d.data,[{productId:'P1',name:'Fixture kit',sku:'0001',retailIncludingTax:'0'}]);
});
test('name search reuses legacy exact name route, then confirms current modern identity',async()=>{
 const x=await r.read({operation:'nameSearch',input:{query:'Fixture kit'}});assert.equal(x.data.candidates[0].productId,'P1');assert.equal(x.complete,false);
});
test('stock retrieval keeps zero; reject arbitrary paths and broad requests',async()=>{
 assert.deepEqual((await r.read({operation:'inventory',input:{productId:'P1'}})).data,[{outletId:'O1',onHand:'0',reorderPoint:'0',reorderAmount:'4'}]);
 for(const q of [{operation:'poDetail',input:{poId:'../customers'}},{operation:'itemBatch',input:{ids:['P1','P1']}},{operation:'poList',input:{after:'bad'}},{operation:'inventory',input:{productId:'P1',extra:1}}])assert.equal(decodeAlphaCatalogRead(q),null);
});
