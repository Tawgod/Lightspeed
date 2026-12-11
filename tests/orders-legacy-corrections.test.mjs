import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../special-orders.js',import.meta.url),'utf8');
const first=source.indexOf('export function verifiedReceivedQuantity'),last=source.indexOf('// Feature-local read-only rehearsal projection',first);
const {planPreorderAllocation,verifiedReceivedQuantity}=new Function(source.slice(first,last).replace(/^export /gm,'')+'\nreturn {planPreorderAllocation,verifiedReceivedQuantity}')();
test('batched fair share preserves original round robin results',()=>{
 for(let a=1;a<=8;a++)for(let b=1;b<=8;b++)for(let c=1;c<=4;c++)for(let cap=0;cap<=24;cap++){
 const rows=[a,b,c].map((v,i)=>({id:String(i+1),requested_quantity:v,already_allocated:0}));
 const need=rows.map(r=>({...r,left:r.requested_quantity,give:0}));let remaining=cap;
 while(remaining>0&&need.some(r=>r.left>0))for(const r of need){if(!remaining)break;if(r.left<=0)continue;r.left--;r.give++;remaining--}
 assert.deepEqual(planPreorderAllocation(rows,cap,'FAIR_SHARE'),{need,remaining});
 }
});
test('large quantities and invalid duplicate requests',()=>{
 assert.deepEqual(planPreorderAllocation([{id:'1',requested_quantity:2147483647,already_allocated:0},{id:'2',requested_quantity:2147483647,already_allocated:0}],2147483647,'FAIR_SHARE').need.map(x=>x.give),[1073741824,1073741823]);
 assert.throws(()=>planPreorderAllocation([{id:'1',requested_quantity:true,already_allocated:0}],1,'QUEUE'));
 assert.throws(()=>planPreorderAllocation([{id:'1',requested_quantity:1,already_allocated:0},{id:'1',requested_quantity:1,already_allocated:0}],1,'QUEUE'));
});
function fixture({quantity=3,status='OOS',reserved='0',lines=[{id:'7',quantity_received:0,floor_quantity:5,status:'DRAFT'}],failHistory=false}={}){
 const first=source.indexOf("  router.patch('/items/:id',"),last=source.indexOf("  router.delete('/items/:id',",first);
 let handler,queries=[];
 const router={patch:(p,m,h)=>handler=h},client={query:async(sql,args)=>{queries.push({sql,args});if(sql.includes('SELECT * FROM special_order_items'))return {rows:[{id:'1',special_order_id:'2',quantity:2,status}]};if(sql.includes('sum(quantity)'))return {rows:[{qty:reserved}]};if(sql.includes('SELECT soi.id'))return {rows:lines};if(sql.startsWith('UPDATE special_order_items'))return {rows:[{id:'1',quantity:3}]};if(failHistory&&sql.includes('INSERT INTO special_order_item_activity'))throw Error('history failure');return {rows:[]}},release(){}};
 new Function('router','requireDb','pool','verifiedReceivedQuantity',source.slice(first,last))(router,()=>{}, {connect:async()=>client},verifiedReceivedQuantity);
 const res={code:200,status(n){this.code=n;return this},json(x){this.body=x;return this}};
 return {queries,res,run:()=>handler({params:{id:'1'},body:{quantity}},res)};
}
test('quantity edit retains floor stock and appends history before commit',async()=>{
 const f=fixture();await f.run();assert.equal(f.res.code,200);
 const line=f.queries.find(x=>x.sql.startsWith('UPDATE supplier_order_items'));assert.ok(line.sql.includes('COALESCE(floor_quantity,0)'));assert.deepEqual(line.args,[3,'7']);
 const history=f.queries.find(x=>x.sql.includes('INSERT INTO special_order_item_activity'));assert.deepEqual(history.args,['1','2','3']);assert.equal(f.queries.at(-1).sql,'COMMIT');
});
test('quantity edit denies unsafe changes and rolls back on history failure',async()=>{
 for(const opts of [{status:'CUSTOMER_NOTIFIED'},{reserved:'4'},{lines:[{id:'7',status:'DRAFT'},{id:'8',status:'DRAFT'}]},{failHistory:true}]){const f=fixture(opts);await f.run();assert.ok(f.res.code>=400);assert.equal(f.queries.at(-1).sql,'ROLLBACK')}
 const f=fixture({quantity:2});await f.run();assert.equal(f.queries.at(-1).sql,'ROLLBACK');assert.ok(!f.queries.some(x=>x.sql.startsWith('UPDATE ')));
});
