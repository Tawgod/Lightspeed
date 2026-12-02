import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const server=read('special-orders.js');
function route(path,next){
 const start=server.indexOf("  router.get('"+path+"'");
 const end=server.indexOf(next,start);
 assert.ok(start>=0&&end>start);
 let handler;const router={get:(p,guard,fn)=>{assert.equal(p,path);handler=fn}};
 const calls=[];const pool={query:async(sql,args)=>{calls.push({sql,args});return {rows:[]}}};
 const res={code:200,status(c){this.code=c;return this},json(body){this.body=body;return this}};
 vm.compileFunction(server.slice(start,end),['router','requireDb','pool'])(router,()=>{},pool);
 return {calls,res,handler:(query={},params={id:'0001'})=>handler({query,params},res)};
}
test('campaign list restricts explicit type and excludes terminal request rows',async()=>{
 const x=route('/preorders/campaigns','  function gwHtmlText');
 await x.handler({type:'GENERAL'});
 assert.equal(x.res.code,200);
 assert.deepEqual(x.calls[0].args,['GENERAL']);
 assert.match(x.calls[0].sql,/pc\.campaign_type=\$1/);
 assert.match(x.calls[0].sql,/count\(DISTINCT pr\.id\) FILTER \(WHERE pr\.status IN \('REQUESTED','ALLOCATED'\)\)/);
});
test('invalid explicit campaign type denied before query; omitted retains existing combined consumers',async()=>{
 for(const type of ['',null,['GENERAL'],'OTHER']){const x=route('/preorders/campaigns','  function gwHtmlText');await x.handler({type});assert.equal(x.res.code,400);assert.equal(x.calls.length,0);}
 const y=route('/preorders/campaigns','  function gwHtmlText');await y.handler();assert.deepEqual(y.calls[0].args,[]);assert.doesNotMatch(y.calls[0].sql,/pc\.campaign_type=\$1/);
});
test('campaign detail bound to requested category and literal id, mismatch not disclosed',async()=>{
 const x=route('/preorders/campaigns/:id',"  router.get('/preorders/products/:id/requests'");
 await x.handler({type:'GW_WEEKLY'});
 assert.equal(x.res.code,404);
 assert.deepEqual(x.calls[0].args,['0001','GW_WEEKLY']);
 assert.match(x.calls[0].sql,/WHERE id=\$1 AND campaign_type=\$2/);
 const y=route('/preorders/campaigns/:id',"  router.get('/preorders/products/:id/requests'");await y.handler({type:'OTHER'});assert.equal(y.res.code,400);assert.equal(y.calls.length,0);
});
test('current demand and allocated capacity are separately aggregated; picked-up quantity remains consumed',()=>{
 const start=server.indexOf("  router.get('/preorders/campaigns/:id'");
 const end=server.indexOf("  router.get('/preorders/products/:id/requests'",start);
 const query=server.slice(start,end);
 assert.match(query,/SELECT sum\(pr\.requested_quantity\) FROM preorder_requests pr WHERE pr\.preorder_product_id=pp\.id AND pr\.status IN \('REQUESTED','ALLOCATED'\)/);
 assert.match(query,/SELECT sum\(pa\.quantity\) FROM preorder_allocations pa JOIN preorder_requests pr ON pr\.id=pa\.preorder_request_id WHERE pr\.preorder_product_id=pp\.id AND pa\.status IN \('ALLOCATED','READY','PICKED_UP'\)/);
 assert.doesNotMatch(query,/LEFT JOIN preorder_allocations/);
});
test('GW submission candidate excludes cancelled and nonpickup demand',()=>{
 const start=server.indexOf("  router.post('/preorders/gw/campaigns/:id/mark-submitted'");
 const end=server.indexOf("  router.get('/preorders/campaigns/:id'",start);
 assert.match(server.slice(start,end),/sum\(pr\.requested_quantity\) FILTER \(WHERE pr\.status IN \('REQUESTED','ALLOCATED'\)\)/);
});
test('General and GW clients request only their own campaign list and details',()=>{
 const g=read('preorders-client.js'),w=read('gw-preorders-client.js');
 assert.ok(g.includes("getJson(api+'/preorders/campaigns?type=GENERAL')"));
 assert.ok(g.includes("getJson(api+'/preorders/campaigns/'+encodeURIComponent(id)+'?type=GENERAL')"));
 assert.ok(w.includes("getJson(api+'/preorders/campaigns?type=GW_WEEKLY')"));
 assert.ok(w.includes("getJson(api+'/preorders/campaigns/'+encodeURIComponent(id)+'?type=GW_WEEKLY')"));
 assert.ok(w.includes("getJson(api+'/preorders/campaigns/'+encodeURIComponent(c.id)+'?type=GW_WEEKLY')"));
});
