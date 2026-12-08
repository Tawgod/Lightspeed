import test from 'node:test';
import assert from 'node:assert/strict';
import {mountAuthenticatedProductManager} from './authenticated-mount.mjs';
// Host integration test must load the exact Web owner module from a reviewed
// checkout, not another login implementation. Pass factory from that module.
export function registerSharedAuthenticationTests(createSharedToolSession){
 const target={productId:'000P',variantId:null},release={mode:'bounded',target},stamp='2026-12-08T00:00:00.000Z';
 const session=tools=>({status:'AUTHENTICATED',session:{employeeId:'42',tools,idleUntil:Date.now()+60000,expiresAt:Date.now()+120000}});
 const json=(status,body)=>({status,ok:status===200,json:async()=>body});
 function fixture(respond,override={}){
  const calls=[],listeners=new Map(),clients=[],nodes=new Map();
  function node(){return {children:[],_text:'',value:'',disabled:false,append(x){this.children.push(x)},replaceChildren(){this.children=[];this._text=''},set textContent(v){this._text=String(v);this.children=[]},get textContent(){return this._text+this.children.map(c=>c.textContent).join(' ')},setAttribute(){}}}
  const root=node();root.ownerDocument={createElement:node};root.innerHTML='';root.querySelector=s=>{if(!nodes.has(s))nodes.set(s,node());return nodes.get(s)};const replace=root.replaceChildren;root.replaceChildren=function(){replace.call(this);this.innerHTML='';nodes.clear()};
  const win={addEventListener:(k,f)=>listeners.set(k,f),removeEventListener:(k,f)=>{if(listeners.get(k)===f)listeners.delete(k)}};
  const status=node(),factory=opts=>{assert.deepEqual(opts,{tool:'products',basePath:'/HobbyCorner'});const c=createSharedToolSession({...opts,windowRef:win,documentRef:{visibilityState:'visible'},fetchImpl:async(path,opts)=>{calls.push({path,opts});return respond(path)}});clients.push(c);return c;};
  const app=mountAuthenticatedProductManager({root,status,windowRef:win,createSharedToolSession:factory,release,...override});
  const find=(id,n=root)=>n.id===id?n:n.children.map(c=>find(id,c)).find(Boolean);
  return {root,status,app,calls,clients,listeners,find,n:id=>root.querySelector('#alpha'+id),win,factory};
 }
 const api='/HobbyCorner/tools/product-manager/api/hc/v1/products/000P?variantId=';
 const success=path=>path==='/HobbyCorner/private/session'?json(200,session(['products'])):json(200,{version:'hc.alpha.read/1',readOnly:true,revision:'r1',complete:false,observedAt:stamp,data:{...target,sku:'00007',name:'Reviewed test record'}});
 test('one shared status check, explicit bounded GET, exact prefix and no per-action preflight',async()=>{
  const f=fixture(success);assert.equal(await f.app.ready,true);assert.deepEqual(f.calls.map(c=>c.path),['/HobbyCorner/private/session']);assert.match(f.status.textContent,/approved product read only/);
  await f.find('pmReviewedRead').onclick();assert.deepEqual(f.calls.map(c=>c.path),['/HobbyCorner/private/session',api]);assert.match(f.find('pmReviewedDetails').textContent,/00007/);assert.equal(f.calls[1].opts.credentials,'same-origin');assert.equal(f.calls[1].opts.cache,'no-store');assert.equal(f.calls[1].opts.redirect,'error');assert.equal(f.calls[1].opts.method,undefined);f.app.dispose();
 });
 test('unassigned, unauthenticated, device denied and unavailable never mount or call Core',async()=>{
  for(const [response,message] of [[json(200,session([])),/not assigned/],[json(401,{}),/dashboard/],[json(403,{}),/not authorized/],[json(503,{}),/unavailable/]]){
   const f=fixture(()=>response);assert.equal(await f.app.ready,false);assert.equal(f.calls.length,1);assert.equal(f.root.children.length,0);assert.match(f.status.textContent,message);f.app.dispose();
  }
 });
 test('API denial or unavailable clears private UI without retry or login redirect',async()=>{
  for(const code of [401,403,503]){const f=fixture(path=>path===api?json(code,{}):success(path));await f.app.ready;const click=f.find('pmReviewedRead').onclick;await click();assert.equal(f.root.children.length,0);assert.match(f.status.textContent,/ended/);await click();assert.equal(f.calls.length,2);f.app.dispose();}
 });
 test('pagehide clears pending data and BFCache restore creates fresh shared client exactly once',async()=>{
  let finish;const f=fixture(path=>path===api?new Promise(r=>finish=r):success(path));await f.app.ready;const pending=f.find('pmReviewedRead').onclick();f.listeners.get('pagehide')();finish(success(api));await pending;assert.equal(f.root.children.length,0);
  f.listeners.get('pageshow')({persisted:false});assert.equal(f.calls.length,2);f.listeners.get('pageshow')({persisted:true});for(let i=0;i<15;i++)await Promise.resolve();assert.equal(f.clients.length,2);assert.deepEqual(f.calls.map(c=>c.path),['/HobbyCorner/private/session',api,'/HobbyCorner/private/session']);assert.ok(f.find('pmReviewedRead'));f.app.dispose();assert.equal(f.listeners.size,0);
 });
 test('full mode requires all reviewed read operations; no partial capability inference',async()=>{
  assert.throws(()=>fixture(success,{release:{mode:'full',operations:['product.read']}}),/EXACT_PRODUCT_READ_RELEASE_REQUIRED/);assert.throws(()=>fixture(success,{release:{mode:'bounded',target},renderLabelPdf:()=>{}}),/BOUNDED_READ_ONLY/);
  const f=fixture(success,{release:{mode:'full',operations:['catalog.lookup','catalog.name','catalog.selection','product.read','catalog.categories','catalog.brands','catalog.tags','catalog.suppliers','catalog.customFields','catalog.productCustomFields']}});
  assert.equal(await f.app.ready,true);assert.equal(f.calls.length,1);assert.match(f.status.textContent,/product workspace/);assert.equal(f.root.querySelector('#alphaRows').children.length,0);f.app.dispose();
 });
 test('full released workflow exact lookup, explicit selection and detail reuse the same session',async()=>{
  const operations=['catalog.lookup','catalog.name','catalog.selection','product.read','catalog.categories','catalog.brands','catalog.tags','catalog.suppliers','catalog.customFields','catalog.productCustomFields'];
  const prefix='/HobbyCorner/tools/product-manager/api/hc/v1';
  const candidate={...target,name:'Reviewed test record',active:true};
  const ok=data=>json(200,{version:'hc.alpha.read/1',readOnly:true,revision:'r1',complete:true,observedAt:stamp,data});
  const f=fixture(path=>{
   if(path==='/HobbyCorner/private/session')return json(200,session(['products']));
   if(path===prefix+'/catalog/lookup?value=00007&kind=SKU')return ok({status:'EXACT_UNIQUE',complete:true,candidates:[candidate]});
   if(path===prefix+'/catalog/selection?productId=000P&variantId=')return ok({status:'VERIFIED_SELECTION',complete:true,candidates:[candidate]});
   if(path===api)return ok({...candidate,sku:'00007',retail:{amount:'0.00',currency:'USD',basis:'test'}});
   throw Error('Unexpected route '+path);
  },{release:{mode:'full',operations}});
  await f.app.ready;f.n('Namespace').value='SKU';f.n('Query').value='00007';
  await f.n('Exact').onclick();assert.equal(f.calls.length,2);
  assert.equal(f.n('Rows').children.length,1);await f.n('Rows').children[0].children[4].children[0].onclick();
  assert.deepEqual(f.calls.map(c=>c.path),['/HobbyCorner/private/session',prefix+'/catalog/lookup?value=00007&kind=SKU',prefix+'/catalog/selection?productId=000P&variantId=',api]);
  assert.match(f.n('Details').textContent,/00007.*USD 0\.00/s);f.n('Field').value='retail';f.n('Field').onchange();f.n('Amount').value='0.25';f.n('Stage').onclick();
  assert.match(f.n('Review').textContent,/PREVIEW ONLY/);assert.equal(f.calls.length,4);f.app.dispose();
 });
 test('pending session response after pagehide cannot mount; duplicate controller denied before request',async()=>{
  let finish;const f=fixture(()=>new Promise(r=>finish=r));
  assert.throws(()=>mountAuthenticatedProductManager({root:f.root,status:f.status,windowRef:f.win,createSharedToolSession:f.factory,release}),/ALREADY_MOUNTED/);
  assert.equal(f.calls.length,1);f.listeners.get('pagehide')();finish(json(200,session(['products'])));assert.equal(await f.app.ready,false);assert.equal(f.root.children.length,0);f.app.dispose();
 });
}
