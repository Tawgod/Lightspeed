import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../special-orders.js',import.meta.url),'utf8');
const start=source.indexOf("  router.patch('/notifications/:id/review'");
const end=source.indexOf("  router.get('/notifications/delivery-queue'",start);
assert.ok(start>=0&&end>start);
function setup({prior=[],itemStatus='HELD',completed_at=null,cancelled_at=null,updateMissing=false}={}){
 const calls=[];let handler;
 const review={id:'1',status:'PENDING',special_order_item_id:'2',customer_id:'3',customer_name:'Fixture',requested_name:'Kit',discord_user_id:'100000000000000001',email:'fixture@example.test'};
 const db={release(){},async query(sql,args){calls.push({sql,args});if(sql.startsWith('SELECT special_order_item_id'))return {rows:[{special_order_item_id:'2'}]};if(sql.startsWith('SELECT id,status,completed_at'))return {rows:[{id:'2',status:itemStatus,completed_at,cancelled_at}]};if(sql.startsWith('SELECT n.*,i.requested_name'))return {rows:[review]};if(sql.startsWith('SELECT id,channel,status'))return {rows:prior};if(sql.startsWith('UPDATE notifications SET customer_id'))return {rows:updateMissing?[]:[{id:'4'}]};return {rows:[]}}};
 vm.compileFunction(source.slice(start,end),['router','requireDb','pool'])({patch:(p,g,f)=>{handler=f}},()=>{},{connect:async()=>db});
 return {calls,async run(channel='DISCORD_READY'){const res={code:200,status(c){this.code=c;return this},json(body){this.body=body;return this}};await handler({params:{id:'1'},body:{action:'ACKNOWLEDGED',delivery_channel:channel,reviewed_by:'fixture'}},res);return res}};
}
const row=(status,channel='DISCORD_READY',patch={})=>({id:'4',status,channel,external_message_id:null,sent_at:null,...patch});
test('SENDING, ERROR, SENT and cross-channel existing delivery held without requeue',async()=>{for(const prior of [[row('SENDING')],[row('ERROR')],[row('FAILED')],[row('SENT')],[row('QUEUED','EMAIL_READY')],[row('QUEUED','DISCORD_READY',{external_message_id:'100000000000000002'})],[row('QUEUED'),row('PENDING')]]){const x=setup({prior});const r=await x.run();assert.equal(r.code,409);assert.equal(r.body.retryAllowed,false);assert.equal(x.calls.at(-1).sql,'ROLLBACK');assert.equal(x.calls.some(q=>/^(UPDATE|INSERT)/.test(q.sql)),false);}});
test('cross-channel bypass is held even if current item is eligible',async()=>{const x=setup({prior:[row('SENDING')]});assert.equal((await x.run('EMAIL_READY')).code,409);assert.equal(x.calls.some(q=>/^(UPDATE|INSERT)/.test(q.sql)),false)});
test('item lock precedes review lock; terminal state never creates notification',async()=>{for(const o of [{itemStatus:'CANCELLED'},{itemStatus:'COMPLETED'},{completed_at:'fixture'},{cancelled_at:'fixture'}]){const x=setup(o);assert.equal((await x.run()).code,409);assert.match(x.calls[2].sql,/FOR UPDATE/);assert.match(x.calls[3].sql,/FOR UPDATE OF n/);assert.equal(x.calls.some(q=>/^(UPDATE|INSERT)/.test(q.sql)),false);}});
test('same-channel pending or queued delivery updates only guarded row; lost guard rolls back',async()=>{for(const status of ['PENDING','QUEUED']){const x=setup({prior:[row(status)]});assert.equal((await x.run()).code,200);assert.match(x.calls.find(q=>q.sql.startsWith('UPDATE notifications SET customer_id')).sql,/status IN \('PENDING','QUEUED'\) AND external_message_id IS NULL AND sent_at IS NULL RETURNING id/);assert.equal(x.calls.at(-1).sql,'COMMIT');}const y=setup({prior:[row('QUEUED')],updateMissing:true});assert.equal((await y.run()).code,409);assert.equal(y.calls.at(-1).sql,'ROLLBACK');});
test('new eligible delivery inserts once and records review activity',async()=>{const x=setup();assert.equal((await x.run()).code,200);assert.equal(x.calls.filter(q=>q.sql.startsWith('INSERT INTO notifications')).length,1);assert.equal(x.calls.filter(q=>q.sql.startsWith('INSERT INTO special_order_item_activity')).length,1);assert.equal(x.calls.at(-1).sql,'COMMIT');});
