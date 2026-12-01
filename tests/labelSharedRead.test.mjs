import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareSharedProductLabels as products,prepareSharedPoLabels as po} from '../Templates/label-shared-read.mjs';
const wrap=(data,extra={})=>({version:'hc.alpha.read/1',readOnly:true,complete:true,revision:'R1',observedAt:'2026-12-01T12:00:00.000Z',data,...extra});
const target={productId:'P01',variantId:null};
const product={...target,sku:'0000123',name:'Fictional paint',retail:{amount:'4.9900',currency:'USD',basis:'retail'}};
const selection={...target,qty:2,envelope:wrap(product)};
const poEnvelope=wrap({poId:'PO01',lines:[{lineId:'L01',...target,ordered:'2'},{lineId:'L02',...target,ordered:'1'}]});
test('product projection prepares existing renderer payload',()=>{
 const r=products({selections:[selection],settings:{startRow:10,startCol:3}});
 assert.equal(r.items[0].sku,'0000123');assert.equal(r.items[0].price,'$4.99');assert.equal(r.items[0].qty,2);assert.equal(r.startRow,10);assert.equal(r.startCol,3);
});
test('reject incomplete, wrong revision, wrong identity, unknown price and subcent values',()=>{
 for(const e of [wrap(product,{complete:false}),wrap(product,{readOnly:false}),wrap(product,{version:'unknown'}),wrap({...product,variantId:'V1'}),wrap({...product,sku:123}),wrap({...product,retail:null}),wrap({...product,retail:{amount:'1.001',currency:'USD'}}),wrap({...product,retail:{amount:'1',currency:'EUR'}})])assert.throws(()=>products({selections:[{...selection,envelope:e}]}),TypeError);
 assert.throws(()=>products({selections:[selection,{...selection,productId:'P02',envelope:wrap({...product,productId:'P02'},{revision:'R2'})}]}),TypeError);
});
test('PO exact lines retained separately and manual quantities not inferred from receipts',()=>{
 const r=po({poId:'PO01',poEnvelope,selections:[{lineId:'L01',qty:3,envelope:wrap(product)},{lineId:'L02',qty:1,envelope:wrap(product)}]});
 assert.equal(r.poId,'PO01');assert.deepEqual(r.items.map(x=>x.qty),[3,1]);assert.equal(r.items[0].sku,'0000123');
});
test('PO mismatches and unavailable special association rejected',()=>{
 const s={lineId:'L01',qty:1,envelope:wrap(product)};
 for(const patch of [{poId:'OTHER'},{poEnvelope:wrap(poEnvelope.data,{complete:false})},{selections:[s,s]},{selections:[{...s,lineId:'missing'}]},{selections:[{...s,soQty:1,customerName:'Fictional Customer'}]},{selections:[{...s,envelope:wrap({...product,productId:'P02'})}]}])assert.throws(()=>po({poId:'PO01',poEnvelope,selections:[s],...patch}),TypeError);
});
