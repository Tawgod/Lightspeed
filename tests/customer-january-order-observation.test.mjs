import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createJanuaryOrderObservation} from '../services/lightspeed/januaryOrderObservation.js';
import {createJanuaryOrderEvidence} from '../services/lightspeed/januaryOrderEvidence.js';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const scope={tenant:'fixture',environment:'test',location:'outlet',sourceRef:'fixture',revision:'r1'}, authority={binding:'fixture',scope};
const now=Date.parse('2026-12-01T12:00:00.000Z'), observedAt=new Date(now-1000).toISOString();
const ids={C1:'0001',C2:'0002',S1:'0009'};
function setup({receiptPatch={},mappingPatch={},linePatch={},allow=true}={}){
 const readObservation=createJanuaryOrderObservation({fingerprint:hash,clock:()=>now,
 readReceipt:async q=>({...q,verified:true,sourceRevision:'vendor-1',observedAt,complete:true,balanceBasis:'balance',...receiptPatch}),
 resolveCanonical:async q=>({...q,verified:true,canonicalId:ids[q.providerId],...mappingPatch}),
 readSaleLines:async q=>({...q,verified:true,complete:true,lines:[{lineId:'L1',productId:'P',variantId:'V1',quantity:'2',unit:'each'},{lineId:'L2',productId:'P',variantId:'V2',quantity:'1',unit:'each'}],...linePatch})});
 const adapters=createJanuaryOrderEvidence({fingerprint:hash,readObservation,readMapping:async q=>({...q,verified:true,providerId:Object.keys(ids).find(k=>ids[k]===q.canonicalId)}),authorizeProjection:async()=>allow});
 return (operation,input,raw)=>adapters.admissions[operation]({operation,input,raw,authority});
}
const customer={data:{id:'C1',name:'Same Name',email:'private@example.invalid'}},sale={data:{id:'S1',customer_id:'C1',status:'OPEN'}},credit={data:{customer_id:'C1',amount:'0.00',currency:'USD'}};
test('derive minimal customer from exact raw row and current reverse mapping',async()=>{const r=await setup()('customer.read',{id:'0001'},customer);assert.deepEqual(r.data,{customerId:'0001',name:'Same Name'});assert.equal(r.complete,true)});
test('same-name candidates, incomplete coverage and zero preserved in IDs',async()=>{const r=await setup({receiptPatch:{complete:false}})('customer.search',{q:'Same',limit:2},[customer.data,{id:'C2',name:'Same Name'}]);assert.equal(r.complete,false);assert.deepEqual(r.data.map(x=>x.customerId),['0001','0002'])});
test('receipt must match raw digest, query, source, scope and freshness',async()=>{for(const receiptPatch of [{rawDigest:'bad'},{input:{id:'0002'}},{sourceRevision:null},{scope:{...scope,revision:'r0'}},{observedAt:new Date(now+1000).toISOString()},{observedAt:new Date(now-300001).toISOString()},{verified:false}])await assert.rejects(setup({receiptPatch})('customer.read',{id:'0001'},customer))});
test('no guessed mapping, wrong target, duplicate candidates or missing name',async()=>{for(const mappingPatch of [{verified:false},{providerId:'C2'},{canonicalId:'0002'},{scope:{...scope,location:'other'}}])await assert.rejects(setup({mappingPatch})('customer.read',{id:'0001'},customer));await assert.rejects(setup()('customer.search',{q:'Same',limit:2},[customer.data,customer.data]));await assert.rejects(setup()('customer.read',{id:'0001'},{data:{id:'C1',first_name:'Same'}}))});
test('verified zero requires source-backed balance basis and currency',async()=>{const r=await setup()('customer.credit',{id:'0001'},credit);assert.deepEqual(r.data.balance,{amount:'0.00',currency:'USD',basis:'balance'});for(const patch of [{balanceBasis:null},{complete:false}]){const a=await setup({receiptPatch:patch})('customer.credit',{id:'0001'},credit);assert.equal(a.complete,false);assert.equal(a.data.balance,null)}const a=await setup()('customer.credit',{id:'0001'},{data:{customer_id:'C1',amount:'0.00'}});assert.equal(a.data.balanceStatus,'UNKNOWN')});
test('credit conflicts and missing association denied',async()=>{for(const row of [{customer_id:'C1',amount:'0.00',balance:'1.00',currency:'USD'},{amount:'0.00',currency:'USD'},{customer_id:'C1',customer:{id:'C2'},amount:'0.00',currency:'USD'}])await assert.rejects(setup()('customer.credit',{id:'0001'},{data:row}))});
test('sale search checks raw exact invoice, customer and state',async()=>{const raw=[{...sale.data,invoice_number:'00007',state:'OPEN'}];const r=await setup()('sale.search',{customerId:'0001',invoiceNumber:'00007',state:'OPEN',limit:5},raw);assert.equal(r.data[0].invoiceNumber,'00007');await assert.rejects(setup()('sale.search',{invoiceNumber:'7',limit:5},raw));await assert.rejects(setup()('sale.search',{customerId:'0002',limit:5},raw))});
test('sale lines require independent exact receipt proof and retain variants',async()=>{const r=await setup()('sale.read',{id:'0009'},sale);assert.deepEqual(r.data.lines.map(x=>x.variantId),['V1','V2']);for(const linePatch of [{rawDigest:'wrong'},{sourceRevision:'wrong'},{providerSaleId:'wrong'},{verified:false}])await assert.rejects(setup({linePatch})('sale.read',{id:'0009'},sale));const a=await setup({linePatch:{complete:false}})('sale.read',{id:'0009'},sale);assert.equal(a.complete,false)});
test('fulfillment single page remains incomplete, no inferred pickup',async()=>{const raw=[{id:'F1',saleId:'S1',state:'COMPLETE',raw:{id:'F1',sale_id:'S1',status:'COMPLETE',picked_up:'3'}}];const r=await setup()('fulfillment.read',{id:'0009'},raw);assert.equal(r.complete,false);assert.equal(r.data[0].pickedUpQuantity,null);await assert.rejects(setup()('fulfillment.read',{id:'0009'},[{...raw[0],raw:{id:'F1',status:'COMPLETE'}}]))});
test('whole projection authority still required',async()=>{await assert.rejects(setup({allow:false})('customer.read',{id:'0001'},customer))});

// C5: independently populated synthetic source/retrieval records. Never use
// real customer information or a query echo as the fixture's proof issuer.
const {classifyJanuaryCustomerQuery,createJanuaryCustomerSearchDomain}=await import('../services/lightspeed/januaryOrderEvidence.js');
const c5Rows=[
 {id:'C1',first_name:'Sam',last_name:'Example',email:'one@example.invalid',mobile:'(319) 555-0101',notes:'private'},
 {id:'C2',first_name:'Sam',last_name:'Example',email:'two@example.invalid',phone:'319-555-0102'}
];
function c5Setup({query='Sam Ex',limit=20,field='name',rows=c5Rows,complete=true,detail=null,patch={},receiptPatch={},allow=true}={}){
 const auth={binding:'c5-request',scope},operation=detail?'customer.read':'customer.search',input=detail?{id:detail}:{q:query,limit},raw=detail?{data:rows[0]}:rows;
 const canonical={C1:'0001',C2:'0002'},provider={ '0001':'C1','0002':'C2' };
 const retrieval={operation,input,providerInput:detail?{id:provider[detail]}:input,scope,binding:auth.binding,rawDigest:hash(raw),attemptedPathDigests:['fictional-path-digest'],retrievedAt:observedAt,...receiptPatch};
 let proof={verified:true,operation,input,scope,binding:auth.binding,searchField:detail?null:field,rawDigest:hash(raw),retrievalDigest:hash(retrieval),sourceRevision:'fixture-source-v1',observedAt,complete,...patch};
 let mapping={...provider},time=now,calls=0;
 const domain=createJanuaryCustomerSearchDomain({fingerprint:hash,clock:()=>time,
 readRetrievalReceipt:async()=>retrieval,
 readSourceProof:async()=>proof,
 readMapping:async q=>({verified:true,scope,canonicalId:q.canonicalId,providerId:mapping[q.canonicalId]}),
 resolveCanonical:async q=>({verified:true,scope,type:'customer',providerId:q.providerId,canonicalId:canonical[q.providerId]}),
 authorizeProjection:async q=>{calls++;assert.equal(q.operation,operation);assert.equal(q.verified,true);return allow}});
 const run=()=>domain.admissions[operation]({operation,input,authority:auth,raw});
 const fence=r=>{const {verified,...projection}=r;return domain.confirmDisclosure({operation,input,authority:auth,projection})};
 return {domain,run,fence,proof:p=>{proof=p===null?null:{...proof,...p}},mapping:(id,v)=>{mapping[id]=v},advance:()=>{time+=300001},calls:()=>calls,auth,input,operation};
}
test('C5 routing matches legacy name phone email classification',()=>{assert.equal(classifyJanuaryCustomerQuery('Sam Ex'),'name');assert.equal(classifyJanuaryCustomerQuery('(319) 555-0101'),'phone');assert.equal(classifyJanuaryCustomerQuery('one@example.invalid'),'email');assert.throws(()=>classifyJanuaryCustomerQuery('a@'));assert.throws(()=>classifyJanuaryCustomerQuery('-------'))});
test('C5 same-name candidates retain distinct canonical IDs and no private fields',async()=>{const f=c5Setup(),r=await f.run();assert.deepEqual(r.data,[{customerId:'0001',name:'Sam Example'},{customerId:'0002',name:'Sam Example'}]);assert.equal(await f.fence(r),true);assert.equal(f.calls(),1);assert.equal(await f.fence(r),false)});
test('C5 phone match literal digits with formatting only, no PII disclosure',async()=>{const f=c5Setup({query:'319-555-0101',field:'phone',rows:[c5Rows[0]]}),r=await f.run();assert.deepEqual(r.data,[{customerId:'0001',name:'Sam Example'}]);assert.equal(await f.fence(r),true);await assert.rejects(c5Setup({query:'319-555-0101',field:'phone',rows:[c5Rows[1]]}).run())});
test('C5 email search exact folded value, never raw email',async()=>{const f=c5Setup({query:'TWO@example.invalid',field:'email',rows:[c5Rows[1]]}),r=await f.run();assert.deepEqual(r.data,[{customerId:'0002',name:'Sam Example'}]);assert.equal(await f.fence(r),true);await assert.rejects(c5Setup({query:'two@example.invalid',field:'email',rows:[c5Rows[0]]}).run())});
test('C5 wrong name and conflicting display name fail closed',async()=>{await assert.rejects(c5Setup({query:'Other'}).run());await assert.rejects(c5Setup({rows:[{...c5Rows[0],name:'Different Person'}]}).run())});
test('C5 no-match only complete on independent coverage, limit truncation incomplete',async()=>{for(const complete of [true,false]){const f=c5Setup({rows:[],complete}),r=await f.run();assert.deepEqual(r.data,[]);assert.equal(r.complete,complete);assert.equal(await f.fence(r),true)}const f=c5Setup({limit:1}),r=await f.run();assert.equal(r.complete,false);assert.equal(r.data.length,1);assert.equal(await f.fence(r),true)});
test('C5 independent evidence bound to query, field, binding, retrieval and current scope',async()=>{for(const patch of [{verified:false},{searchField:'phone'},{binding:'other'},{input:{q:'Different',limit:20}},{rawDigest:'wrong'},{retrievalDigest:'wrong'},{scope:{...scope,revision:'old'}},{observedAt:new Date(now-300001).toISOString()},{sourceRevision:null}])await assert.rejects(c5Setup({patch}).run());for(const receiptPatch of [{binding:'other'},{providerInput:{q:'Different',limit:20}},{attemptedPathDigests:[]}])await assert.rejects(c5Setup({receiptPatch}).run())});
test('C5 duplicate rows or changed mapping cannot disclose',async()=>{await assert.rejects(c5Setup({rows:[c5Rows[0],c5Rows[0]]}).run());const f=c5Setup();f.mapping('0001','C2');await assert.rejects(f.run())});
test('C5 current independent proof withdrawal/revision change/expiry rejects final disclosure',async()=>{for(const change of [f=>f.proof(null),f=>f.proof({sourceRevision:'v2'}),f=>f.mapping('0001','C2'),f=>f.advance()]){const f=c5Setup(),r=await f.run();change(f);assert.equal(await f.fence(r),false);assert.equal(f.calls(),1)}});
test('C5 exact customer detail is explicit selection, separate grant and mapping',async()=>{const f=c5Setup({detail:'0002',rows:[c5Rows[1]]}),m=await f.domain.mappings['customer.read']({operation:'customer.read',canonicalId:'0002',authority:f.auth});assert.equal(m.providerId,'C2');const r=await f.run();assert.deepEqual(r.data,{customerId:'0002',name:'Sam Example'});assert.equal(await f.fence(r),true);await assert.rejects(c5Setup({detail:'0002',rows:[c5Rows[0]]}).run());await assert.rejects(c5Setup({detail:'0002',rows:[c5Rows[1]],allow:false}).run())});
test('C5 whole projection authorization refusal and final altered candidate denied',async()=>{const d=c5Setup({allow:false});await assert.rejects(d.run());assert.equal(d.calls(),1);const f=c5Setup(),r=await f.run();assert.equal(await f.fence({...r,data:[{customerId:'0002',name:'Other'}]}),false);assert.equal(f.calls(),1)});
test('C5 closed domain cannot be reused across requests',async()=>{const f=c5Setup();f.domain.close();await assert.rejects(f.run());const g=c5Setup(),r=await g.run();assert.equal(await g.fence(r),true);await assert.rejects(g.run())});

const {createJanuaryCustomerSourceProof}=await import('../services/lightspeed/januaryOrderEvidence.js');
test('C5 reviewed source proof joins independent record to actual retrieval only',async()=>{
 const input={q:'Sam Ex',limit:20},operation='customer.search',searchField='name',binding='c5-independent',rawDigest=hash(c5Rows);
 const retrieval={operation,input,scope,binding,rawDigest,providerInput:input,attemptedPathDigests:['path-fixture'],retrievedAt:observedAt};
 const source={verified:true,operation,input,scope,searchField,rawDigest,providerInput:input,sourceRevision:'source-v1',observedAt,complete:true};
 let current=source,reads=[];
 const read=createJanuaryCustomerSourceProof({fingerprint:hash,readCurrent:async q=>{reads.push(q);return current},readRetrievalReceipt:async()=>retrieval});
 const q={operation,input,scope,binding,searchField,rawDigest,retrievalDigest:hash(retrieval)};
 const proof=await read(q);assert.equal(proof.verified,true);assert.equal(proof.sourceRevision,'source-v1');
 assert.deepEqual(reads,[{operation,input,scope,searchField}]);
 for(const patch of [{rawDigest:'wrong'},{providerInput:{q:'other',limit:20}},{scope:{...scope,revision:'old'}},{verified:false},{input:{q:'other',limit:20}},{searchField:'phone'}]){current={...source,...patch};assert.equal(await read(q),null)}
 current=null;assert.equal(await read(q),null);current=source;assert.equal(await read({...q,binding:'other'}),null);assert.equal(await read({...q,retrievalDigest:'wrong'}),null);
});
test('C5 final guard rechecks reviewed source reader and closes after withdrawal',async()=>{
 const input={q:'Sam Ex',limit:20},operation='customer.search',searchField='name',binding='c5-reviewed',authority={binding,scope},raw=c5Rows,rawDigest=hash(raw);
 const retrieval={operation,input,scope,binding,rawDigest,providerInput:input,attemptedPathDigests:['fixture-path'],retrievedAt:observedAt};
 let current={verified:true,operation,input,scope,searchField,rawDigest,providerInput:input,sourceRevision:'source-v1',observedAt,complete:true},reads=0,authCalls=0;
 const readRetrievalReceipt=async()=>retrieval;
 const readSourceProof=createJanuaryCustomerSourceProof({fingerprint:hash,readRetrievalReceipt,readCurrent:async()=>{reads++;return current}});
 const domain=createJanuaryCustomerSearchDomain({fingerprint:hash,readRetrievalReceipt,readSourceProof,clock:()=>now,readMapping:async q=>({verified:true,scope,canonicalId:q.canonicalId,providerId:q.canonicalId==='0001'?'C1':'C2'}),resolveCanonical:async q=>({verified:true,scope,type:'customer',providerId:q.providerId,canonicalId:q.providerId==='C1'?'0001':'0002'}),authorizeProjection:async()=>{authCalls++;return true}});
 const {verified,...projection}=await domain.admissions[operation]({operation,input,authority,raw});assert.equal(verified,true);current=null;
 assert.equal(await domain.confirmDisclosure({operation,input,authority,projection}),false);assert.equal(reads,2);assert.equal(authCalls,1);
 assert.equal(await domain.confirmDisclosure({operation,input,authority,projection}),false);
});
