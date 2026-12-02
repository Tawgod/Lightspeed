// Native PostgreSQL acceptance of the existing ready-review route and unified
// order read SQL. Explicit disposable local database only. Never use a live store.
// HC_ORDERS_DISPOSABLE_PG_URL=postgresql://...@127.0.0.1/.../hc_orders_test... 
// node --test tests/special-orders-lifecycle-pg.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import vm from 'node:vm';
import {unifiedOrderListSql,projectUnifiedOrderRows} from '../special-orders-unified-list.mjs';
const url=process.env.HC_ORDERS_DISPOSABLE_PG_URL;
const source=readFileSync(new URL('../special-orders.js',import.meta.url),'utf8');
function mountReview(pool){
 const start=source.indexOf("  router.patch('/notifications/:id/review'");
 const end=source.indexOf("  router.get('/notifications/delivery-queue'",start);
 assert.ok(start>=0&&end>start);
 let handler;
 vm.compileFunction(source.slice(start,end),['router','requireDb','pool'])({patch:(path,guard,fn)=>{handler=fn}},()=>{},pool);
 return async(id,channel='DISCORD_READY')=>{
  const res={code:200,status(c){this.code=c;return this},json(body){this.body=body;return this}};
  await handler({params:{id},body:{action:'ACKNOWLEDGED',delivery_channel:channel,reviewed_by:'fixture'}},res);
  return res;
 };
}
test('disposable PG: ready review preserves SENDING and uncertain outcomes; union retains source identity', {skip:!url},async()=>{
 const u=new URL(url);
 assert.ok(['postgres:','postgresql:'].includes(u.protocol)&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)&&/^\/hc_orders_test(?:_[A-Za-z0-9]+)?$/.test(u.pathname)&&!u.search&&!u.hash,'Explicit disposable loopback Orders test database required');
 const {Pool}=await import('pg').then(m=>m.default);
 const admin=new Pool({connectionString:url,max:1});
 const schema='hc_orders_'+randomUUID().replaceAll('-','');
 let pool;
 try{
  await admin.query('CREATE SCHEMA '+schema);
  pool=new Pool({connectionString:url,options:'-c search_path='+schema,max:4});
  await pool.query(`
  CREATE TABLE customers(id bigint PRIMARY KEY,name text,discord_user_id text,facebook_messenger_id text,whatsapp_number text,email text,phone text);
  CREATE TABLE special_orders(id bigint PRIMARY KEY,customer_id bigint,source text);
  CREATE TABLE special_order_items(id bigint PRIMARY KEY,special_order_id bigint,product_id bigint,requested_name text,requested_sku text,quantity int,status text,completed_at timestamptz,cancelled_at timestamptz,created_at timestamptz DEFAULT now());
  CREATE TABLE order_status_history(special_order_item_id bigint,old_status text,new_status text);
  CREATE TABLE notifications(id bigserial PRIMARY KEY,special_order_item_id bigint,customer_id bigint,channel text,recipient text,status text,message text,error text,external_message_id text,sent_at timestamptz,suppression_reason text,suppressed_at timestamptz);
  CREATE TABLE special_order_item_activity(special_order_item_id bigint,activity_type text,message text,new_value text,changed_by text);
  CREATE TABLE preorder_campaigns(id bigint PRIMARY KEY,campaign_type text);
  CREATE TABLE preorder_products(id bigint PRIMARY KEY,preorder_campaign_id bigint,product_id bigint,item_description text,sku text);
  CREATE TABLE preorder_requests(id bigint PRIMARY KEY,preorder_product_id bigint,customer_id bigint,requested_quantity int,status text,requested_at timestamptz DEFAULT now());
  CREATE TABLE preorder_allocations(preorder_request_id bigint UNIQUE,quantity int,status text,pickup_deadline_at timestamptz);
  INSERT INTO customers VALUES (1,'Fixture customer','100000000000000001',null,null,'fixture@example.test',null);
  INSERT INTO special_orders VALUES(1,1,'hc-january-test-preorder'),(2,1,'dashboard');
  INSERT INTO special_order_items(id,special_order_id,product_id,requested_name,requested_sku,quantity,status) VALUES(1,1,3,'Fixture kit','0001',4,'HELD'),(2,2,3,'Fixture kit','0001',1,'RECEIVED');
  INSERT INTO order_status_history VALUES(1,'PREORDER','HELD');
  INSERT INTO preorder_campaigns VALUES(1,'GENERAL'),(2,'GW_WEEKLY');
  INSERT INTO preorder_products VALUES(1,1,3,'Fixture kit','0001'),(2,2,3,'Fixture kit','0001');
  INSERT INTO preorder_requests(id,preorder_product_id,customer_id,requested_quantity,status) VALUES(1,1,1,4,'ALLOCATED'),(2,2,1,2,'ALLOCATED');
  INSERT INTO preorder_allocations VALUES(1,2,'PICKED_UP',null),(2,2,'READY',now()+interval '1 day');
  `);
  const review=mountReview(pool);
  const add=async(item,channel,status)=>String((await pool.query('INSERT INTO notifications(special_order_item_id,customer_id,channel,status) VALUES($1,1,$2,$3) RETURNING id',[item,channel,status])).rows[0].id);
  const state=async(id)=>(await pool.query('SELECT status FROM notifications WHERE id=$1',[id])).rows[0].status;
  const n=await add(1,'READY_REVIEW','PENDING'),sending=await add(1,'DISCORD_READY','SENDING');
  for(const channel of ['DISCORD_READY','EMAIL_READY']){const r=await review(n,channel);assert.equal(r.code,409);assert.equal(r.body.retryAllowed,false);assert.equal(await state(sending),'SENDING');assert.equal(await state(n),'PENDING');}
  await pool.query("UPDATE notifications SET status='ERROR' WHERE id=$1",[sending]);
  assert.equal((await review(n)).code,409);assert.equal(await state(sending),'ERROR');
  await pool.query("UPDATE notifications SET status='SENT',external_message_id='100000000000000002',sent_at=now() WHERE id=$1",[sending]);
  assert.equal((await review(n)).code,409);assert.equal(await state(sending),'SENT');
  const a=await add(2,'READY_REVIEW','PENDING'),b=await add(2,'READY_REVIEW','PENDING');
  const outcomes=await Promise.all([review(a),review(b)]);
  assert.ok(outcomes.every(x=>x.code===200||x.code===409));
  assert.equal(Number((await pool.query("SELECT count(*) AS n FROM notifications WHERE special_order_item_id=2 AND channel='DISCORD_READY' AND status='QUEUED'")).rows[0].n),1);
  const rows=projectUnifiedOrderRows((await pool.query(unifiedOrderListSql)).rows);
  assert.equal(rows.length,4);assert.equal(rows.find(r=>r.key==='special-order:1').kind,'INDIVIDUAL_PREORDER');
  assert.equal(rows.find(r=>r.key==='preorder-request:1').remaining,2);
  assert.equal(rows.find(r=>r.key==='preorder-request:2').ready,2);
 }finally{if(pool)await pool.end();try{await admin.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE')}finally{await admin.end()}}
});
