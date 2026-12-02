import test from 'node:test';
import assert from 'node:assert/strict';
import {createHcInstoreSession} from '../services/security/hcInstoreSession.mjs';
import {bindHcTransactionSessionGuard} from './fixtures/hcTransactionSessionGuard.mjs';
const tenant='hc-development-fixture',actor={realm:'employee',id:'91001',tenant,environment:'test',jobId:null,jobRevision:null,delegationId:null,audience:null};
const scope={tenant,environment:'test',site:'store',device:'desk',audience:'hc-dev-fixture',generation:'g1'};
const e=(operation,field='retail',extra={})=>({operation,tenant,environment:'test',location:'O',resourceType:'product',resourceId:'P',field,revision:'r1',relationships:[{type:'variant',id:'V'}],quantity:null,amount:null,currency:null,purpose:null,audience:null,...extra});
function intent(kind='update',field='retail'){
 const base='catalog.product.'+(kind==='create'?'create':'update'),special={retail:'catalog.product.price.modify',cost:'catalog.product.cost.modify',sku:'catalog.product.identity.modify',upc:'catalog.product.identity.modify'}[field];
 const ops=[base,base+'.approve',base+'.execute',...(special?[special]:[])];
 return {kind,batch:kind==='bulk'?{batchId:'batch1',digest:'c'.repeat(64)}:null,restoreReference:kind==='restore'?'verified-original':null,evidenceRef:'ev1',executionDigest:'a'.repeat(64),approvalId:'approval1',executionEffects:ops.map(op=>e(op,field,kind==='create'?{revision:null,relationships:[]}:{})),readEffects:[e('catalog.product.read','revision')],inspectEffects:[e('fixture.reconcile','receipt')]};
}
function countIntent(kind){const op=kind==='countClose'?'inventory.count.session.close':'inventory.count.finalize',t=intent();return {...t,kind,executionEffects:kind==='countClose'?[e(op,'state',{resourceType:'count-head',resourceId:'H',relationships:[]}),e(op,'state',{resourceType:'count-event',resourceId:'E',relationships:[]})]:[e(op,'quantity',{quantity:'4'})]};}
const clone=structuredClone;
async function fixture(reviewed,{tool='products',remove=[],verify=()=>true,alter}={}){
 let state={employeeId:actor.id,status:'ACTIVE',employmentGeneration:'e1',permissionRevision:'p1'},now=2000000,selectedTool=tool,host=true,delegate=0,pin=0,loads=0;const rows=new Map();
 const ops=[...new Set([...reviewed.executionEffects,...reviewed.readEffects,...reviewed.inspectEffects].map(e=>e.operation).concat(reviewed.kind==='bulk'?['catalog.product.bulk.edit']:[]))].filter(op=>!remove.includes(op));
 const policy={revision:'p1',tools:[tool],operations:ops,policy:{toolPolicies:{[tool]:{operations:ops,policy:{intent:'independent-fixture'}}}}};
 const session=createHcInstoreSession({enabled:true,identity:{verifyPin:()=>{pin++;return {status:'VERIFIED',employee:{id:actor.id,active:true,employeeNumber:null}}},checkActive:()=>{throw Error('unexpected status check')}},store:{insert:r=>{rows.set(r.key,clone(r));return true},get:k=>clone(rows.get(k)??null),revoke:k=>{rows.get(k).revoked=true;return true},touch:()=>false},verifyContext:()=>host?scope:null,admitLogin:()=>true,now:()=>now,requestMaxMs:5000,continuousSession:{readState:()=>clone(state),loadPermissions:()=>{loads++;return policy}}});
 const request={},login=await session.login(request,{employeeId:actor.id,pin:'1234'});assert.equal(login.status,'AUTHENTICATED');
 const guard=await bindHcTransactionSessionGuard({enabled:true,environment:'test',session,request,token:login.token,resolveTool:()=>selectedTool,readReviewedIntent:()=>reviewed,verifyIntent:verify,decide:async(q,p)=>{delegate++;assert.equal(p.tools[0],tool);if(alter)alter({withdraw:()=>host=false});return {allowed:true,delegated:true};}});
 const query=(stage='dispatch')=>({version:'HC-AUTHZ/0.1.0',requestId:'request1',correlationId:'corr1',stage,actor:clone(actor),evidenceRef:reviewed.evidenceRef,executionDigest:reviewed.executionDigest,executionEffects:clone(reviewed.executionEffects),accessEffects:clone(stage==='projection'?reviewed.readEffects:stage==='inspection'?reviewed.inspectEffects:[]),approvalId:reviewed.approvalId,policyVersion:'p1'});
 return {guard,query,counts:()=>({delegate,pin,loads}),withdraw:()=>host=false,changePolicy:()=>state={...state,permissionRevision:'p2'},switchTool:()=>selectedTool='scanner',expire:()=>now+=5000};
}
test('individual/create require exact base and field-specific rich effects; separate bulk rights',async()=>{
 for(const kind of ['create','update','bulk','restore']){const i=intent(kind),f=await fixture(i);assert.ok(f.guard);for(const s of ['admission','claim','dispatch','readback','projection','inspection'])assert.deepEqual(await f.guard.decide(f.query(s)),{allowed:true,delegated:true});assert.deepEqual(f.counts(),{delegate:6,pin:1,loads:1});}
 for(const [i,op] of [[intent('update'),'catalog.product.price.modify'],[intent('update','cost'),'catalog.product.cost.modify'],[intent('update','sku'),'catalog.product.identity.modify'],[intent('bulk'),'catalog.product.bulk.edit'],[intent('create'),'catalog.product.create.execute']]){const f=await fixture(i,{remove:[op]});assert.equal(f.guard,null);assert.equal(f.counts().delegate,0);const missing={...i,executionEffects:i.executionEffects.filter(e=>e.operation!==op)};if(op!=='catalog.product.bulk.edit')assert.equal((await fixture(missing)).guard,null);}
});
test('bulk uses separately admitted whole-batch proof and constituent fields',async()=>{const i=intent('bulk');assert.equal((await fixture({...i,batch:null})).guard,null);const f=await fixture(i,{verify:({intent})=>intent.batch.digest==='d'.repeat(64)});assert.equal((await f.guard.decide(f.query())).allowed,false);assert.equal(f.counts().delegate,0);});
test('restore requires reviewed original and independent fresh inverse verification; exact digest/effects bind',async()=>{
 const i=intent('restore');assert.equal((await fixture({...i,restoreReference:null})).guard,null);const f=await fixture(i,{verify:()=>false});assert.equal((await f.guard.decide(f.query())).allowed,false);assert.equal(f.counts().delegate,0);
 const g=await fixture(i);for(const q of [{...g.query(),executionDigest:'b'.repeat(64)},{...g.query(),actor:{...actor,id:'91002'}},{...g.query(),executionEffects:g.query().executionEffects.map(x=>({...x,location:'OTHER'}))},{...g.query(),executionEffects:g.query().executionEffects.map(x=>({...x,relationships:[]}))},{...g.query('projection'),accessEffects:[]},{...g.query(),approvalId:'other'}])assert.equal((await g.guard.decide(q)).allowed,false);assert.equal(g.counts().delegate,0);
});
test('participant freeze distinct from absolute stock effect; no generic or service fallback',async()=>{
 const close=countIntent('countClose'),apply=countIntent('stockApply');const f=await fixture(close,{tool:'count'});assert.ok(f.guard);assert.equal((await f.guard.decide(f.query('precommit'))).allowed,true);assert.equal((await f.guard.decide({...f.query(),executionEffects:apply.executionEffects})).allowed,false);
 const g=await fixture(apply,{tool:'count'});assert.ok(g.guard);assert.equal((await g.guard.decide(g.query())).allowed,true);assert.equal((await fixture(apply,{tool:'count',remove:['inventory.count.finalize']})).guard,null);assert.equal((await fixture({...apply,executionEffects:[e('inventory.adjustment.execute','quantity',{quantity:'4'})]},{tool:'count'})).guard,null);assert.equal((await fixture({...apply,executionEffects:[e('inventory.count.finalize','quantity',{quantity:null})]},{tool:'count'})).guard,null);assert.equal((await fixture(apply,{tool:'products'})).guard,null);assert.equal((await g.guard.decide({...g.query(),actor:{...actor,realm:'service'}})).allowed,false);
});
test('current host, tool, employment/policy and deadline fences suppress decisions',async()=>{
 for(const change of ['withdraw','changePolicy','switchTool','expire']){const f=await fixture(intent());assert.equal((await f.guard.decide(f.query('admission'))).allowed,true);f[change]();assert.equal((await f.guard.decide(f.query())).allowed,false);assert.equal(f.counts().delegate,1);}
 const f=await fixture(intent(),{alter:({withdraw})=>withdraw()});assert.equal((await f.guard.decide(f.query())).allowed,false);assert.equal(f.counts().delegate,1);
});
test('receipt/inspection rights distinct, correlation bound, no production activation',async()=>{
 const i=intent();assert.equal((await fixture(i,{remove:['fixture.reconcile']})).guard,null);assert.equal((await fixture(i,{remove:['catalog.product.read']})).guard,null);const f=await fixture(i);assert.equal((await f.guard.decide(f.query('admission'))).allowed,true);assert.equal((await f.guard.decide({...f.query(),correlationId:'another'})).allowed,false);assert.equal((await f.guard.decide({...f.query('inspection'),accessEffects:i.readEffects})).allowed,false);assert.equal(await bindHcTransactionSessionGuard({enabled:true,environment:'production'}),null);
});
