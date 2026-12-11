import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {prepareAlphaLedger,verifyAlphaLedger} from '../services/lightspeed/hcAlphaLedger.mjs';
import {createAlphaLiveWrites,decodeAlphaWrite} from '../services/lightspeed/hcAlphaLiveWrites.mjs';
import {createPostgresRemoteWriterStore} from '../services/lightspeed/postgresRemoteWriterStore.mjs';
import {fingerprintLightspeedPayload as hash} from '../services/lightspeed/idempotency.js';
import {createAlphaWriteMount} from '../services/lightspeed/hcAlphaWriteMount.mjs';
const db=process.env.HC_TEST_LEDGER_DATABASE_URL;
const P='10000000-0000-4000-8000-000000000001',F='20000000-0000-4000-8000-000000000001',C='30000000-0000-4000-8000-000000000001',S='40000000-0000-4000-8000-000000000001',B='50000000-0000-4000-8000-000000000001',K='60000000-0000-4000-8000-000000000001';
const json=x=>new Response(JSON.stringify(x),{status:200,headers:{'content-type':'application/json'}});
const q=(operation,input,tool='products',requestId=randomUUID())=>({actor:'42',tool,operation,requestId,input});
function vendor(){
 let p=null,f=null,c=null,drop=false,failReadback=false,failNextRead=false;const calls=[];
 const fetchImpl=async(url,o)=>{
  const u=new URL(url),path=u.pathname,method=o.method,b=o.body?JSON.parse(o.body):null;
  calls.push({path,method});
  assert.equal(u.hostname,'fixture.retail.lightspeed.app');assert.equal(o.redirect,'error');
  if(method==='GET'&&path==='/api/2026-10/products')return json({data:p&&p.codes.some(x=>x.code===u.searchParams.get('sku'))?[p]:[]});
  if(method==='POST'&&path==='/api/2026-10/product_families'){
   assert.equal(b.classification,'STANDARD');assert.equal(b.products.length,1);assert.equal(b.products[0].codes[0].code,'0012');
   f={id:F,classification:'STANDARD',name:b.name,description:b.description??null,brand_id:b.brand_id??null,category_id:b.category_id??null,track_inventory:b.track_inventory??true,products:[{id:P}]};p={id:P,family_id:F,variant_name:b.name,codes:b.products[0].codes,prices:b.products[0].prices,suppliers:b.products[0].suppliers??null};
   return json({data:{product_family_id:F,product_ids:[P]}});
  }
  if(method==='GET'&&path==='/api/2026-10/products/'+P){if(failNextRead){failNextRead=false;throw Error('interrupted readback')}return json({data:p})}
  if(method==='GET'&&path==='/api/2026-10/products/'+P+'/family')return json({data:f});
  if(method==='PATCH'&&path==='/api/2026-10/products/'+P){if(failReadback){failReadback=false;failNextRead=true}if(b.prices)p.prices={...p.prices,...b.prices};if(b.codes)p.codes=b.codes;if(b.suppliers)p.suppliers=b.suppliers;return json({data:{id:P}})}
  if(method==='PATCH'&&path==='/api/2026-10/product_families/'+F){Object.assign(f,b);if(b.name)p.variant_name=b.name;return json({data:{id:F}})}
  if(method==='GET'&&path==='/api/2026-07/suppliers')return json({data:[{id:S,name:'Fixture supplier'}]});
  if(method==='GET'&&path==='/api/2026-07/brands')return json({data:[{id:B,name:'Fixture brand'}]});
  if(method==='GET'&&path==='/api/2026-10/product_categories')return json({data:[{id:K,name:'Fixture category',parent_id:null}]});
  if(method==='GET'&&path==='/api/2026-10/search')return json({data:c?[C]:[]});
  if(method==='POST'&&path==='/api/2026-10/customers'){assert.equal(b.do_not_email,true);assert.equal(b.enable_promotional_sms,false);c={id:C,version:1,...b};if(drop)throw Error('lost acknowledgement');return json({data:{id:C}})}
  if(method==='GET'&&path==='/api/2026-10/customers/'+C)return json({data:c});
  if(method==='PUT'&&path==='/api/2026-10/customers/'+C){c={...c,...b,version:Number(c.version??0)+1};if(drop)throw Error('lost customer update acknowledgement');return json({data:{id:C}})}
  throw Error('unexpected vendor call');
 };
 return {fetchImpl,calls,drop:()=>drop=true,interruptReadback:()=>failReadback=true,writes:()=>calls.filter(x=>x.method!=='GET').length};
}
test('exact full-function operations reject arbitrary vendor paths, credit, payment, other tool or actor',()=>{
 assert.ok(decodeAlphaWrite(q('product.create',{name:'Kit',sku:'0012',retail:'12.50'},'scanner')));
 assert.ok(decodeAlphaWrite(q('product.create',{name:'Kit',sku:'0012',retail:'12.50',description:'Native form',codes:[{kind:'CUSTOM',value:'0012'}]},'orders')));
 assert.equal(decodeAlphaWrite(q('product.description',{productId:P,variantId:P,before:null,value:'Whole family'})),null);
 assert.equal(decodeAlphaWrite(q('product.create',{name:'Kit',sku:'0012',retail:'12.50',codes:[{kind:'UPC',value:'0012'}]})),null);
 assert.equal(decodeAlphaWrite(q('product.create',{name:'Kit',sku:'0012',retail:'12.50',cost:'10.00'})),null);
 assert.equal(decodeAlphaWrite(q('customer.create',{first_name:'Fixture',last_name:'Customer',email:null,phone:null},'products')),null);
 assert.equal(decodeAlphaWrite(q('customer.create',{first_name:'Fixture',last_name:'Customer',email:null,phone:null,credit:100},'orders')),null);
 assert.equal(decodeAlphaWrite({...q('product.name',{productId:P,variantId:null,before:'Kit',value:'New'}),actor:'Owner'}),null);
});
test('disposable PG18 actual shared ledger, create/edit/readback, replay, stale and uncertain mutation',async t=>{
 assert.ok(db,'Dedicated test database required');
 const pool=new pg.Pool({connectionString:db,max:4});t.after(async()=>pool.end());
 const c=await pool.connect();try{assert.equal(await verifyAlphaLedger(c),'ABSENT')}finally{c.release()}
 assert.equal(await prepareAlphaLedger({pool,install:false}),'ABSENT');
 assert.equal(await prepareAlphaLedger({pool,install:true}),'READY');
 assert.equal(await prepareAlphaLedger({pool,install:false}),'READY');
 const f=vendor(),make=()=>createAlphaLiveWrites({pool,domain:'fixture',token:'fixture-only',fetchImpl:f.fetchImpl,isEnabled:()=>true});
 const w=make(),create=q('product.create',{name:'Kit',sku:'0012',retail:'12.50',description:'Initial description',brandId:B,categoryId:K,trackInventory:true,codes:[{kind:'CUSTOM',value:'0012'},{kind:'UPC',value:'000123456789'}],suppliers:[{supplierId:S,code:'V-001',price:'0.00'}]},'orders');
 const created=await w.execute(create);assert.equal(created.state,'verified',JSON.stringify(created));assert.equal(created.result.providerId,P);assert.equal(f.writes(),1);
 assert.deepEqual(await make().execute(create),created);assert.deepEqual(await make().status({actor:'42',tool:'orders',requestId:create.requestId}),created);assert.equal(f.writes(),1);
 assert.equal((await w.execute({...create,input:{...create.input,name:'Changed'}})).state,'conflict');assert.equal(f.writes(),1);
 assert.equal((await w.execute(q('product.create',{name:'Duplicate',sku:'0012',retail:'12.50'}))).state,'conflict');assert.equal(f.writes(),1);
 const price=q('product.retail',{productId:P,variantId:null,before:'12.50',value:'14.00'});
 assert.equal((await w.execute(price)).state,'verified');assert.equal(f.writes(),2);
 assert.equal((await w.execute(q('product.retail',{productId:P,variantId:null,before:'12.50',value:'15.00'}))).state,'conflict');assert.equal(f.writes(),2);
 const name=q('product.name',{productId:P,variantId:null,before:'Kit',value:'New Kit'});
 assert.equal((await w.execute(name)).state,'verified');assert.equal(f.writes(),3);

 const sku=q('product.sku',{productId:P,variantId:null,before:'0012',value:'0013'},'scanner');
 assert.equal((await w.execute(sku)).state,'verified');assert.equal(f.writes(),4);
 const desc=q('product.description',{productId:P,variantId:null,before:'Initial description',value:'Updated description'},'orders');
 assert.equal((await w.execute(desc)).state,'verified');assert.equal(f.writes(),5);
 const cost=q('product.supplier',{productId:P,variantId:null,supplierId:S,before:{code:'V-001',price:'0.00'},value:{code:'V-001',price:'3.25'}},'products');
 assert.equal((await w.execute(cost)).state,'verified');assert.equal(f.writes(),6);
 const cat=q('product.category',{productId:P,variantId:null,before:K,value:null});
 assert.equal((await w.execute(cat)).state,'verified');assert.equal(f.writes(),7);

 // Readback interruption after an acknowledged effect: receipt-only recovery
 // from a fresh writer instance, no second vendor mutation.
 f.interruptReadback();const recovered=q('product.retail',{productId:P,variantId:null,before:'14.00',value:'15.00'});
 assert.equal((await w.execute(recovered)).state,'unknown');assert.equal(f.writes(),8);
 assert.equal((await make().status({actor:'42',tool:'products',requestId:recovered.requestId})).state,'verified');assert.equal(f.writes(),8);
 // Verify the exact old receipt can be a successor and a proven
 // undispatched cancellation restores the preceding target reservation.
 const store=createPostgresRemoteWriterStore({pool}),tenant='hobby-corner';
 const rec=await make().status({actor:'42',tool:'products',requestId:recovered.requestId});
 const m={tenant,key:'cancel-fixture-'+randomUUID(),digest:hash('fixture-cancel'),approvalDigest:hash('fixture-approval')};
 const keys=[['target',P,null],['revision',P,null,rec.result.revision],['sku','UNUSED-FIXTURE']];
 assert.equal((await store.reserve({...m,keys})).state,'claimed');assert.equal(await store.cancelUndispatched(m),true);
 assert.equal((await store.lookup(m)).state,'blocked');assert.equal(await store.cancelUndispatched(m),false);
 const afterCancel=q('product.retail',{productId:P,variantId:null,before:'15.00',value:'16.00'});
 assert.equal((await w.execute(afterCancel)).state,'verified');assert.equal(f.writes(),9);
 const customer=q('customer.create',{first_name:'Fixture',last_name:'Customer',email:null,phone:null},'orders');
 const createdC=await w.execute(customer);assert.equal(createdC.state,'verified');assert.equal(createdC.result.providerId,C);assert.deepEqual(await make().execute(customer),createdC);assert.equal(f.writes(),10);
 const updateCustomer=q('customer.update',{customerId:C,before:{first_name:'Fixture'},value:{first_name:'Updated'}},'orders');
 const updatedC=await w.execute(updateCustomer);assert.equal(updatedC.state,'verified');assert.equal(updatedC.result.providerId,C);assert.equal(f.writes(),11);
 assert.deepEqual(await make().execute(updateCustomer),updatedC);assert.equal(f.writes(),11);
 const updateRaw=(await pool.query('SELECT original FROM hc_shared_writer.catalog_originals WHERE tenant=$1 AND key=$2',['hobby-corner','alpha2:'+updateCustomer.requestId])).rows[0].original;
 assert.ok(!JSON.stringify(updateRaw).includes('Fixture'));assert.ok(!JSON.stringify(updateRaw).includes('Updated'));
 assert.equal((await make().status({actor:'43',tool:'orders',requestId:customer.requestId})).state,'unknown');assert.equal(f.writes(),11);
 f.drop();const uncertain=q('customer.create',{first_name:'Second',last_name:'Fixture',email:null,phone:null},'orders');
 assert.equal((await w.execute(uncertain)).state,'unknown');assert.equal((await make().execute(uncertain)).state,'unknown');assert.equal(f.writes(),12);
 const a=await pool.query('SELECT count(*)::int AS n FROM hc_shared_writer.audit');assert.ok(a.rows[0].n>=16);
 await assert.rejects(pool.query('UPDATE hc_shared_writer.audit SET record=record'));
 await assert.rejects(pool.query('DELETE FROM hc_shared_writer.catalog_originals'));
 const raw=(await pool.query('SELECT original FROM hc_shared_writer.catalog_originals WHERE tenant=$1 AND key=$2',['hobby-corner','alpha2:'+customer.requestId])).rows[0].original;
 assert.ok(!JSON.stringify(raw).includes('Fixture'));assert.ok(!JSON.stringify(raw).includes('Customer'));
});
