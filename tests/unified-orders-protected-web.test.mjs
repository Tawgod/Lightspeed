import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {buildProtectedOrdersBody,mountProtectedOrdersBody} from '../unified-orders-protected-web.mjs';
const source=readFileSync(new URL('../special-orders.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../special-orders.html',import.meta.url),'utf8');
const start=source.indexOf('export function createUnifiedOrdersAlphaConsumer');
const end=source.indexOf('// Existing single-request schema',start);
assert.ok(start>=0&&end>start);
const createDispatcher=vm.compileFunction(source.slice(start,end).replace(/^export function /gm,'function ')+'\nreturn createUnifiedOrdersProtectedReadDispatcher;')();
const stamp='2026-12-02T12:00:00.000Z';
const scope={environment:'isolated-alpha',revision:'scope-1'};
const originalRequest={requestId:'fictional-request'};
const customer=[{customerId:'0001',name:'Fixture'}];
const target={productId:'0002',variantId:'0003',name:'Fixture Kit',active:true};
const ok=(data,patch={})=>({status:200,body:{version:'hc.alpha.read/1',readOnly:true,revision:scope.revision,complete:true,observedAt:stamp,data,...patch}});
const denied=(status,code)=>({status,body:{version:'hc.alpha.read/1',readOnly:true,error:{code}}});
function setup({respond=()=>ok(customer),admit=true,authorize=()=>true}={}){
 const seen=[],ctx={opaque:true};
 const dispatcher=createDispatcher({scope,session:async(request,s)=>{seen.push(['session',request,s]);return admit?ctx:null},authorize:async(c,i)=>{seen.push(['authorize',c,i]);return authorize()},sharedGet:async(c,r)=>{seen.push(['sharedGet',c,r]);return respond(r)}});
 const dispatch=(route,operation,input,method='GET')=>dispatcher.dispatch(route,originalRequest,{operation,input,method,request:{principal:'untrusted'}});
 return {dispatcher,dispatch,seen};
}
test('protected body reuses reviewed form sections, no legacy/external scripts or fictional records',()=>{
 for(const route of ['orders','receiving']){const body=buildProtectedOrdersBody({route,sourceHtml:html});assert.match(body,new RegExp('data-hc-orders-body="'+route+'"'));assert.match(body,route==='orders'?/id="specialOrderEntry"/:/id="specialOrderReceivingReview"/);assert.doesNotMatch(body,/<(?:script|iframe|link|form)\b|\son[a-z]+\s*=|\b(?:src|href)\s*=/i);assert.doesNotMatch(body,/Fictional customer|Fictional Model Kit|fictionalOrdersDispatch|staff-auth/);}
 assert.throws(()=>buildProtectedOrdersBody({route:'preorders',sourceHtml:html}));
});
test('requires an existing isolated-alpha shared session, scope and transport',()=>{assert.throws(()=>createDispatcher({scope:{...scope,environment:'production'},session:()=>true,authorize:()=>true,sharedGet:()=>true}));assert.throws(()=>createDispatcher({scope}));});
test('original trusted request, exact Core path and canonical ID survive read composition',async()=>{
 const x=setup();const r=await x.dispatch('orders','customerSearch',{q:'Fixture'});assert.equal(r.status,200);assert.deepEqual(r.body.value,customer);assert.equal(x.seen[0][1],originalRequest);assert.equal(x.seen[1][0],'authorize');assert.deepEqual(x.seen[2][2],{method:'GET',path:'/api/hc/v1/customers/search',params:{q:'Fixture',limit:20}});assert.equal(x.seen[3][0],'authorize');
});
test('exact product lookup, selection and detail use current Core reads, no write route',async()=>{
 const x=setup({respond:r=>r.path.endsWith('/lookup')?ok({status:'EXACT_UNIQUE',complete:true,candidates:[target]}):r.path.endsWith('/selection')?ok({status:'VERIFIED_SELECTION',complete:true,candidates:[target]}):ok({...target,sku:'000001'})});
 assert.equal((await x.dispatch('orders','productLookup',{value:'000001'})).body.value.candidates[0].variantId,'0003');
 assert.equal((await x.dispatch('orders','productSelection',{productId:'0002',variantId:'0003'})).status,200);
 assert.equal((await x.dispatch('orders','productDetail',{productId:'0002',variantId:'0003'})).body.value.sku,'000001');
 const gets=x.seen.filter(s=>s[0]==='sharedGet').map(s=>s[2]);assert.equal(gets[0].params.value,'000001');assert.equal(gets[1].params.variantId,'0003');assert.equal(gets[2].path,'/api/hc/v1/products/0002');
});
test('route cross-use, mutations and unmounted routes cannot invoke authority or provider',async()=>{
 const x=setup();for(const [route,op,method] of [['orders','orderCreate','POST'],['orders','poReceipt','GET'],['receiving','customerSearch','GET'],['preorders','customerSearch','GET'],['orders','productDetail','POST']])assert.equal((await x.dispatch(route,op,{},method)).status,404);assert.equal(x.seen.length,0);
});
test('session absent or permission withdrawn stops disclosure',async()=>{
 const x=setup({admit:false});assert.equal((await x.dispatch('orders','customerSearch',{q:'Fixture'})).status,401);assert.equal(x.seen.length,1);
 let calls=0;const y=setup({authorize:()=>++calls===1});assert.equal((await y.dispatch('orders','customerSearch',{q:'Fixture'})).status,403);assert.equal(y.seen.filter(z=>z[0]==='sharedGet').length,1);
});
test('Core revocation or changed source revision clears scope, no retry',async()=>{
 for(const response of [denied(401,'SESSION_REQUIRED'),ok(customer,{revision:'scope-2'})]){
 const x=setup({respond:()=>response});assert.equal((await x.dispatch('orders','customerSearch',{q:'Fixture'})).status,401);assert.equal(x.seen.filter(z=>z[0]==='sharedGet').length,1);}
});
test('mount contract requires host invalidation adapter and rejects missing route body',()=>{assert.throws(()=>mountProtectedOrdersBody({route:'orders',scopeRevision:'r',dispatch:()=>{},root:{querySelector(){},replaceChildren(){}}}));assert.throws(()=>mountProtectedOrdersBody({route:'orders',scopeRevision:'r',dispatch:()=>{},subscribeInvalidation:()=>()=>{},root:{querySelector(){},replaceChildren(){}}}));});
