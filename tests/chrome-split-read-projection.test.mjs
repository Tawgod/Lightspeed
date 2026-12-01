import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewCustomerSearch,reviewSaleSearch,reviewCredit,reviewSaleLines} from '../extension/shared-ui/split-read-projection.mjs';
const observedAt='2026-12-01T12:00:00.000Z', revision='fixture-rev';
const wrap=(data,complete=true)=>({version:'hc.alpha.read/1',readOnly:true,revision,observedAt,complete,data});
test('same customer names remain distinct and incomplete search is explicit',()=>{
 const data=[{customerId:'001',name:'Alex Example'},{customerId:'002',name:'Alex Example'}];
 assert.deepEqual(reviewCustomerSearch(wrap(data)).rows.map(x=>x.customerId),['001','002']);
 assert.equal(reviewCustomerSearch(wrap(data,false)).status,'INCOMPLETE');
 assert.equal(reviewCustomerSearch(wrap([data[0],data[0]])).status,'UNAVAILABLE');
});
test('sale search binds exact customer and revision and preserves invoice zeros',()=>{
 const row={saleId:'sale-1',customerId:'001',invoiceNumber:'00042',state:'parked',status:'OPEN'};
 assert.equal(reviewSaleSearch(wrap([row]),'001',revision).rows[0].invoiceNumber,'00042');
 assert.equal(reviewSaleSearch(wrap([row]),'002',revision).status,'UNAVAILABLE');
 assert.equal(reviewSaleSearch(wrap([row]),'001','old').status,'UNAVAILABLE');
 assert.equal(reviewSaleSearch(wrap([row,row]),'001',revision).status,'UNAVAILABLE');
});
test('credit verified zero distinct from unknown and missing',()=>{
 const base={customerId:'001',sourceRevision:'source-rev',observedAt};
 assert.deepEqual(reviewCredit(wrap({...base,balanceStatus:'VERIFIED',balance:{amount:'0.00',currency:'USD',basis:'fixture'}}),'001',revision),{status:'VERIFIED',amount:'0.00',currency:'USD'});
 assert.equal(reviewCredit(wrap({...base,balanceStatus:'UNKNOWN',balance:null},false),'001',revision).status,'UNKNOWN');
 assert.equal(reviewCredit(wrap({...base,balanceStatus:'UNKNOWN',balance:null}),'001',revision).status,'UNAVAILABLE');
 assert.equal(reviewCredit(wrap({...base,balanceStatus:'VERIFIED',balance:null}),'001',revision).status,'UNAVAILABLE');
});
test('line review never invents fulfilled or outstanding quantity',()=>{
 const row={saleId:'sale-1',customerId:'001',sourceRevision:'source-rev',observedAt,lines:[{lineId:'line-1',productId:'P1',variantId:null,quantity:'3',unit:'EACH'}]};
 const opts={customerId:'001',saleId:'sale-1',revision};
 const review=reviewSaleLines(wrap(row),opts);
 assert.equal(review.status,'REVIEW_ONLY');assert.equal(review.executionEnabled,false);
 assert.equal(review.rows[0].fulfilled,null);assert.equal(review.rows[0].outstanding,null);
 assert.equal(reviewSaleLines(wrap(row),{...opts,saleId:'other'}).status,'UNAVAILABLE');
 assert.equal(reviewSaleLines(wrap({...row,lines:[{...row.lines[0],quantity:null}]}),opts).status,'UNAVAILABLE');
});
test('malformed or error envelopes cannot become review data',()=>{
 for(const e of [null,{...wrap([]),version:'other'},{...wrap([]),readOnly:false},{...wrap([]),error:{code:'DENIED'}},{...wrap([]),observedAt:'invalid'}])assert.equal(reviewCustomerSearch(e).status,'UNAVAILABLE');
});
