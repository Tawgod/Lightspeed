import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {startHostedProductReadWeb} from './hosted-product-read-entry.mjs';
const config={enabled:true,environment:'test',deployment:{projectId:'c9c7d020-6fce-4b53-b308-8e7034c0b046',environmentId:'7efa9be9-b138-4d1b-872e-9ebba461c5fe'},origin:'https://private.example.invalid',basePath:'/HobbyCorner',tenant:'fixture',audience:'fixture',releaseOperations:['product.read'],port:8080};
function setup(){
 const signals=new EventEmitter();let opened=0,closed=0,started=0,ownerArgs,coreArgs;
 const verifyContext=()=>null,verifyHostAdmission=()=>false;
 const ports={admitHost:()=>null,verifyCommissioning:()=>true,openSessionDependencies:async()=>{opened++;return {identity:{},store:{},continuousSession:{},admitLogin:()=>false,readAdmittedProfiles:()=>null,close:async()=>{closed++},verifyContext:()=>true}},buildProtectedReads:()=>null,admitTool:()=>false,renderTool:()=>null};
 const createHcHostedSessionOwner=d=>{ownerArgs=d;return {session:{},browserSession:{},close:d.close}};
 const startCoreHostedProductReads=async d=>{started++;coreArgs=d;const owner=await d.buildSession({verifyContext,verifyHostAdmission});return {address:{port:8080},close:owner.close}};
 return {args:{config,ports,createHcHostedSessionOwner,startCoreHostedProductReads,signals},verifyContext,verifyHostAdmission,metrics:()=>({opened,closed,started,ownerArgs,coreArgs})};
}
test('disabled and invalid deployment, origin, stock/writer and duplicate operations never open owner resources',async()=>{
 const f=setup();assert.equal(await startHostedProductReadWeb({...f.args,config:{enabled:false}}),null);
 for(const change of [{environment:'production'},{deployment:{}},{origin:'http://private.example.invalid'},{releaseOperations:['product.read','inventory.read']},{releaseOperations:['product.read','product.read']},{releaseOperations:['catalog.lookup']},{port:0},{basePath:'/other'}])await assert.rejects(startHostedProductReadWeb({...f.args,config:{...config,...change}}));
 assert.equal(f.metrics().started,0);assert.equal(f.metrics().opened,0);assert.equal(f.args.signals.listenerCount('SIGTERM'),0);
});
test('exact Core callbacks preserved; Security receives host-derived bindings and explicit owner ports; close is idempotent',async()=>{
 const f=setup(),r=await startHostedProductReadWeb(f.args),m=f.metrics();assert.deepEqual(r.operations,['product.read']);assert.equal(m.ownerArgs.verifyContext,f.verifyContext);assert.equal(m.ownerArgs.verifyHostAdmission,f.verifyHostAdmission);assert.equal(m.coreArgs.verifyCommissioning,f.args.ports.verifyCommissioning);assert.equal(m.coreArgs.buildProtectedReads,f.args.ports.buildProtectedReads);assert.equal(m.coreArgs.listenHost,'::1');assert.equal(f.args.signals.listenerCount('SIGTERM'),1);await Promise.all([r.close(),r.close()]);assert.equal(f.metrics().closed,1);assert.equal(f.args.signals.listenerCount('SIGTERM'),0);
});
test('owner construction failure closes opened dependencies and removes signal handlers',async()=>{
 const f=setup();await assert.rejects(startHostedProductReadWeb({...f.args,createHcHostedSessionOwner:()=>{throw Error('denied')}}),/denied/);assert.equal(f.metrics().closed,1);assert.equal(f.args.signals.listenerCount('SIGINT'),0);
});
test('signal during startup closes completed Core runtime once, returns no active runtime',async()=>{
 const f=setup(),start=f.args.startCoreHostedProductReads;const r=await startHostedProductReadWeb({...f.args,startCoreHostedProductReads:async d=>{f.args.signals.emit('SIGTERM');return start(d)}});assert.equal(r,null);assert.equal(f.metrics().closed,1);assert.equal(f.args.signals.listenerCount('SIGINT'),0);
});
