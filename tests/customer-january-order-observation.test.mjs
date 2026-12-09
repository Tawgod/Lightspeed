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
function c5Setup({query='Sam Ex',limit=20,field='name',rows=c5Rows,complete=true,detail=null,patch={},receiptPatch={},allow=true,clockOnResolve,clockOnAuthorize}={}){
 const auth={binding:'c5-request',scope},operation=detail?'customer.read':'customer.search',input=detail?{id:detail}:{q:query,limit},raw=detail?{data:rows[0]}:rows;
 const canonical={C1:'0001',C2:'0002'},provider={ '0001':'C1','0002':'C2' };
 const retrieval={operation,input,providerInput:detail?{id:provider[detail]}:input,scope,binding:auth.binding,rawDigest:hash(raw),attemptedPathDigests:['fictional-path-digest'],retrievedAt:observedAt,...receiptPatch};
 let proof={verified:true,operation,input,scope,binding:auth.binding,searchField:detail?null:field,rawDigest:hash(raw),retrievalDigest:hash(retrieval),sourceRevision:'fixture-source-v1',observedAt,complete,...patch};
 let mapping={...provider},time=now,calls=0,resolves=0;
 const domain=createJanuaryCustomerSearchDomain({fingerprint:hash,clock:()=>time,
 readRetrievalReceipt:async()=>retrieval,
 readSourceProof:async()=>proof,
 readMapping:async q=>({verified:true,scope,canonicalId:q.canonicalId,providerId:mapping[q.canonicalId]}),
 resolveCanonical:async q=>{resolves++;if(clockOnResolve)time=clockOnResolve(time,resolves);return {verified:true,scope,type:'customer',providerId:q.providerId,canonicalId:canonical[q.providerId]}},
 authorizeProjection:async q=>{calls++;assert.equal(q.operation,operation);assert.equal(q.verified,true);if(clockOnAuthorize)time=clockOnAuthorize(time);return allow}});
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

// C5 freshness is checked at completion, not only at the start of a read.
test('C5 expiry during mapping or projection authorization denies admission',async()=>{
 const expired=()=>Date.parse(observedAt)+300001;
 const mapping=c5Setup({clockOnResolve:expired});await assert.rejects(mapping.run());assert.equal(mapping.calls(),0);
 const authorization=c5Setup({clockOnAuthorize:expired});await assert.rejects(authorization.run());assert.equal(authorization.calls(),1);
 const empty=c5Setup({rows:[],clockOnAuthorize:expired});await assert.rejects(empty.run());assert.equal(empty.calls(),1);
});
test('C5 expiry during final mapping denies disclosure and closes domain',async()=>{
 const f=c5Setup({detail:'0001',clockOnResolve:(time,calls)=>calls===2?Date.parse(observedAt)+300001:time});
 const r=await f.run();assert.equal(r.verified,true);assert.equal(await f.fence(r),false);assert.equal(await f.fence(r),false);assert.equal(f.calls(),1);
});
test('C5 exact freshness boundary is allowed and clock before retrieval is denied',async()=>{
 const f=c5Setup({clockOnResolve:()=>Date.parse(observedAt)+300000}),r=await f.run();assert.equal(r.verified,true);assert.equal(await f.fence(r),true);
 const rollback=c5Setup({clockOnResolve:()=>Date.parse(observedAt)-1});await assert.rejects(rollback.run());assert.equal(rollback.calls(),0);
});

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

// Targeted Master Customer List linkage fixtures: synthetic records only.
// No sheet, guild, database, message transport, or credentials.
const {planJanuaryDiscordReconciliation,planJanuaryDiscordMemberScan,createJanuaryDiscordLinkProposal,createJanuaryDiscordRecipientResolver}=await import('../services/lightspeed/januaryOrderEvidence.js');
const d1='100000000000000001',d2='100000000000000002',d3='100000000000000003',d4='100000000000000004',guild='100000000000000010';
const fixtureCohort={kind:'fixture',migrationState:'complete',evidenceId:'fixture-cohort'};
const baseDiscordSnapshot=()=>({verified:true,complete:true,scope,cohort:fixtureCohort,sourceRevision:'discord-v1',observedAt,
 customers:[{customerId:'0001',verified:true,origin:'fixture',name:'Sam Example',email:'one@example.invalid',phone:'3195550101'},{customerId:'0002',verified:true,origin:'fixture',name:'Sam Example',email:'two@example.invalid',phone:'3195550102'},{customerId:'0003',verified:true,origin:'fixture',name:'Other Example',email:'three@example.invalid',phone:'3195550103'}],
 rmsMappings:[{rmsCustomerId:'R001',customerId:'0001',verified:true},{rmsCustomerId:'R003',customerId:'0003',verified:true}],
 staging:[{sourceRef:'MASTER_CUSTOMER:2',active:true,discordUserId:d1,email:'one@example.invalid',phone:'3195550101'},{sourceRef:'MASTER_CUSTOMER:3',active:true,discordUserId:d2,email:'two@example.invalid',phone:'3195550102'},{sourceRef:'MASTER_CUSTOMER:4',active:true,discordUserId:d3,reviewedRmsCustomerId:'R003',associationVerified:true,associationEvidenceId:'review-3'},{sourceRef:'MASTER_CUSTOMER:5',active:true,discordUserId:null},{sourceRef:'MASTER_CUSTOMER:6',active:false,discordUserId:d4}],
 links:[{customerId:'0001',discordUserId:d1,status:'verified',evidenceId:'link-1'}],
 consents:['order-ready','order-confirmation','preorder-confirmation'].map(purpose=>({customerId:'0001',channel:'discord',purpose,status:'opt-in',evidenceId:'consent-'+purpose}))});
const discordPlan=snapshot=>planJanuaryDiscordReconciliation({snapshot,scope,now});
test('Discord existing links preserved, exact dual contacts review, independently reviewed RMS link proposal, inactive and missing rows',()=>{
 const r=discordPlan(baseDiscordSnapshot());assert.deepEqual(r.rows.map(x=>[x.state,x.customerId]),[['preserve','0001'],['contact-review','0002'],['verified-proposal','0003'],['missing-discord',null]]);assert.equal(r.applyAllowed,false);assert.ok(!JSON.stringify(r).includes('@'));
});
test('Discord duplicate IDs, competing customer proposals and divergent contact candidates held',()=>{
 let s=baseDiscordSnapshot();s.staging.push({...s.staging[1],sourceRef:'MASTER_CUSTOMER:7'});assert.equal(discordPlan(s).rows.filter(x=>x.state==='duplicate-discord').length,2);
 s=baseDiscordSnapshot();s.staging.push({...s.staging[1],discordUserId:d4,sourceRef:'MASTER_CUSTOMER:7'});assert.equal(discordPlan(s).rows.filter(x=>x.state==='link-conflict').length,2);
 s=baseDiscordSnapshot();s.staging[1].phone='3195550103';assert.equal(discordPlan(s).rows[1].state,'ambiguous-contact');
});
test('Discord invalid numeric snowflake, stale or incomplete evidence and nonunique RMS map rejected',()=>{
 for(const change of [s=>s.staging[0].discordUserId=Number(d1),s=>s.complete=false,s=>s.scope={...scope,revision:'old'},s=>s.observedAt=new Date(now-300001).toISOString(),s=>s.rmsMappings.push({rmsCustomerId:'R004',customerId:'0001',verified:true})]){const s=baseDiscordSnapshot();change(s);assert.throws(()=>discordPlan(s))}
});
test('Discord changed or revoked associations never overwrite existing link or silently relink',()=>{
 let s=baseDiscordSnapshot();s.staging[0].reviewedCustomerId='0002';assert.equal(discordPlan(s).rows[0].state,'link-conflict');s=baseDiscordSnapshot();s.links[0].status='revoked';assert.equal(discordPlan(s).rows[0].state,'link-conflict');
 s=baseDiscordSnapshot();s.staging[2].associationVerified=false;assert.equal(discordPlan(s).rows[2].state,'link-conflict');
});
test('Discord guild member inventory preserves exact IDs, names suggest only, bots excluded',()=>{
 const memberSnapshot={verified:true,complete:true,scope,cohort:fixtureCohort,guildId:guild,sourceRevision:'members-v1',observedAt,members:[{discordUserId:d1,bot:false,displayName:'Changed Name'},{discordUserId:d2,bot:false,displayName:'Sam Example'},{discordUserId:d3,bot:false,displayName:'Unlisted'},{discordUserId:d4,bot:true,displayName:'Other Example'}]};
 const run=m=>planJanuaryDiscordMemberScan({snapshot:baseDiscordSnapshot(),memberSnapshot:m,scope,guildId:guild,now});
 const r=run(memberSnapshot);assert.deepEqual(r.rows.map(x=>[x.state,x.customerIds]),[['preserve',['0001']],['name-review',['0001','0002']],['unmatched',[]]]);assert.equal(r.applyAllowed,false);
 assert.throws(()=>run({...memberSnapshot,guildId:d4}));assert.throws(()=>run({...memberSnapshot,complete:false}));assert.throws(()=>run({...memberSnapshot,members:[...memberSnapshot.members,memberSnapshot.members[0]]}));
});
function linkProposalFixture({method='self',proofPatch={},denied=false,snapshot=baseDiscordSnapshot(),withdraw=false,changedOrder=false,changeSource=false,authorityCohort=fixtureCohort}={}){
 const a={verified:true,binding:'link-binding',scope,cohort:authorityCohort},request={proofRef:'proof-2'},proof={verified:true,proofRef:request.proofRef,binding:a.binding,scope,cohort:fixtureCohort,method,orderId:method==='staff-order'?'order-2':null,customerId:'0002',discordUserId:d2,expiresAt:new Date(now+10000).toISOString(),evidenceId:'verified-2',...proofPatch};
 let reads=0,checks=0;
 const run=createJanuaryDiscordLinkProposal({fingerprint:hash,clock:()=>now,authorize:async q=>{checks++;return denied?null:q.phase==='before'?a:true},readCurrent:async()=>changeSource&&reads>1?{...snapshot,sourceRevision:'v2'}:snapshot,readVerification:async()=>{reads++;return reads>1&&withdraw?null:reads>1&&changedOrder?{...proof,orderId:'order-other'}:proof}});
 return {request,run:q=>run({context:{},request:q??request}),counts:()=>({reads,checks})};
}
test('Discord self and staff-order verification prepare exact immutable link proposals only',async()=>{
 for(const method of ['self','staff-order']){const f=linkProposalFixture({method}),r=await f.run();assert.equal(r.state,'proposed');assert.equal(r.method,method);assert.equal(r.orderId,method==='staff-order'?'order-2':null);assert.equal(r.discordUserId,d2);assert.equal(r.customerId,'0002');assert.equal(r.applyAllowed,false);assert.ok(Object.isFrozen(r));assert.deepEqual(f.counts(),{reads:2,checks:2})}
});
test('Discord raw form/contact claims, expired proof, wrong binding and conflicting links refused',async()=>{
 const no=linkProposalFixture();assert.equal((await no.run({...no.request,discordUserId:d2,customerId:'0002'})).state,'review');assert.deepEqual(no.counts(),{reads:0,checks:0});
 for(const proofPatch of [{verified:false},{expiresAt:observedAt},{binding:'other'},{discordUserId:d1},{customerId:'0001'},{method:'form'},{proofRef:'other'}])assert.equal((await linkProposalFixture({proofPatch}).run()).state,'review');
 const denied=linkProposalFixture({denied:true});assert.equal((await denied.run()).state,'review');assert.equal(denied.counts().reads,0);
});
function recipientFixture({snapshot=baseDiscordSnapshot(),deny=false,audience='notification-service',change=null,disclose=true,authorityCohort=fixtureCohort}={}){
 const request={customerId:'0001',orderId:'order-1',eventId:'event-1',purpose:'order-ready'},a={verified:true,binding:'recipient-binding',scope,cohort:authorityCohort,audience};
 let reads=0,checks=0,current=snapshot;
 const resolver=createJanuaryDiscordRecipientResolver({fingerprint:hash,clock:()=>now,readCurrent:async()=>{reads++;return current},authorize:async q=>{checks++;if(q.phase==='before')return deny?null:a;if(change)current=change(current);return disclose}});
 return {request,run:q=>resolver({context:{},request:q??request}),counts:()=>({reads,checks})};
}
test('Discord ready and confirmation recipient previews reuse exact verified link and purpose consent, never send',async()=>{
 for(const purpose of ['order-ready','order-confirmation','preorder-confirmation']){const f=recipientFixture(),r=await f.run({...f.request,purpose});assert.equal(r.state,'verified-preview');assert.equal(r.recipient,d1);assert.equal(r.purpose,purpose);assert.equal(r.sendAllowed,false);assert.deepEqual(f.counts(),{reads:2,checks:2})}
});
test('Discord recipient scope denial or nonservice audience cannot read source',async()=>{
 for(const opts of [{deny:true},{audience:'employee'}]){const f=recipientFixture(opts);assert.deepEqual(await f.run(),{state:'unavailable',sendAllowed:false});assert.equal(f.counts().reads,0)}
 const f=recipientFixture();assert.equal((await f.run({...f.request,recipient:d2})).state,'unavailable');assert.equal(f.counts().reads,0);
});
test('Discord notification preference, cross-customer link, missing and revoked link suppress recipient',async()=>{
 for(const change of [s=>s.consents=[],s=>s.consents.push({...s.consents[0],status:'opt-out'}),s=>s.consents[0].status='unknown',s=>s.links=[],s=>s.links[0].status='revoked',s=>s.links.push({customerId:'0002',discordUserId:d1,status:'verified',evidenceId:'link-2'})]){
 const s=baseDiscordSnapshot();change(s);assert.deepEqual(await recipientFixture({snapshot:s}).run(),{state:'unavailable',sendAllowed:false})}
});
test('Discord final recipient currentness detects changed source or consent and final denial',async()=>{
 for(const change of [s=>({...s,sourceRevision:'v2'}),s=>({...s,consents:[]}),s=>({...s,links:[]})])assert.deepEqual(await recipientFixture({change}).run(),{state:'unavailable',sendAllowed:false});
 assert.deepEqual(await recipientFixture({disclose:false}).run(),{state:'unavailable',sendAllowed:false});
});

test('Discord link proposal checks staff order binding, proof withdrawal and final source revision',async()=>{
 for(const opts of [{method:'staff-order',proofPatch:{orderId:null}},{proofPatch:{orderId:'order-2'}},{method:'staff-order',changedOrder:true},{withdraw:true},{changeSource:true}])assert.deepEqual(await linkProposalFixture(opts).run(),{state:'review',applyAllowed:false});
});

const {normalizeJanuaryDiscordSources}=await import('../services/lightspeed/januaryOrderEvidence.js');
function rawDiscordSource(){
 const s=baseDiscordSnapshot(),customers=s.customers.map((c,i)=>({...c,lightspeedCustomerId:'LS'+(i+1)}));
 const stagingRows=s.staging.map(r=>({source_ref:r.sourceRef,discord_user_id:r.discordUserId,customer_name:r.name??null,phone:r.phone??null,email:r.email??null,active:r.active,synced_at:observedAt}));
 const rmsMapRows=[{rms_customer_id:'R001',lightspeed_customer_id:'LS1'},{rms_customer_id:'R003',lightspeed_customer_id:'LS3'},{rms_customer_id:'R004',lightspeed_customer_id:'LS2'}];
 const rmsProofs=s.rmsMappings.map((m,i)=>({verified:true,scope,sourceRevision:s.sourceRevision,evidenceId:'rms-'+i,rmsCustomerId:m.rmsCustomerId,customerId:m.customerId,lightspeedCustomerId:i===0?'LS1':'LS3'}));
 const reviewedAssociations=[{verified:true,scope,sourceRevision:s.sourceRevision,sourceRef:stagingRows[2].source_ref,rowDigest:hash(stagingRows[2]),discordUserId:d3,evidenceId:'review-3',customerId:null,rmsCustomerId:'R003'}];
 return {verified:true,complete:true,scope,cohort:s.cohort,sourceRevision:s.sourceRevision,observedAt,customers,rmsMapRows,rmsProofs,stagingRows,reviewedAssociations,links:s.links,consents:s.consents};
}
const normalizeDiscord=source=>normalizeJanuaryDiscordSources({source,scope,fingerprint:hash,now});
test('Discord existing Rewards staging and RMS mapping adapter keeps exact text IDs and requires independent reviewed maps',()=>{
 const r=normalizeDiscord(rawDiscordSource());assert.equal(r.unreviewedRmsMappings,1);assert.equal(r.snapshot.staging[0].discordUserId,d1);assert.equal(r.snapshot.rmsMappings[1].customerId,'0003');assert.deepEqual(discordPlan(r.snapshot).rows.map(x=>x.state),['preserve','contact-review','verified-proposal','missing-discord']);
});
test('Discord source row movement, reused row or changed reviewed contact cannot reuse old proof',()=>{
 for(const edit of [s=>s.stagingRows[2].source_ref='MASTER_CUSTOMER:88',s=>s.stagingRows[2].email='different@example.invalid',s=>s.stagingRows[2].discord_user_id=d4,s=>s.reviewedAssociations[0].sourceRevision='old',s=>s.rmsMapRows[1].lightspeed_customer_id='LS2',s=>s.rmsProofs[1].verified=false]){const s=rawDiscordSource();edit(s);assert.throws(()=>normalizeDiscord(s))}
});
test('Discord missing reviewed RMS mapping is not inferred from legacy row, incomplete source refused',()=>{
 const s=rawDiscordSource();s.rmsProofs=[];s.reviewedAssociations=[];const r=normalizeDiscord(s);assert.equal(r.unreviewedRmsMappings,3);assert.equal(discordPlan(r.snapshot).rows[2].state,'unmatched');assert.throws(()=>normalizeDiscord({...s,complete:false}));
});

const {createJanuaryDiscordOrderCustomerLookup}=await import('../services/lightspeed/januaryOrderEvidence.js');
function migratedSnapshot(){
 const s=baseDiscordSnapshot();s.cohort={kind:'store',migrationState:'complete',evidenceId:'migration-fixture-review'};
 s.customers=s.customers.map(c=>({...c,origin:c.customerId==='0002'?'store-created':'rms-migrated'}));return s;
}
test('Discord cohort prevents real matching before migration and rejects test or unknown identities in migrated cohort',()=>{
 const s=migratedSnapshot();assert.equal(discordPlan(s).cohort.kind,'store');
 for(const edit of [x=>x.cohort.migrationState='pending',x=>x.customers[0].origin='migration-test',x=>x.customers[0].origin='fixture',x=>delete x.customers[0].origin,x=>x.rmsMappings=[],x=>x.rmsMappings.push({rmsCustomerId:'R002',customerId:'0002',verified:true})]){const x=migratedSnapshot();edit(x);assert.throws(()=>discordPlan(x))}
 const f=baseDiscordSnapshot();f.customers[0].origin='rms-migrated';assert.throws(()=>discordPlan(f));
 const raw=rawDiscordSource();raw.cohort={kind:'store',migrationState:'pending',evidenceId:'not-migrated'};assert.throws(()=>normalizeDiscord(raw));
});
test('Discord cohort mismatch cannot produce link or notification preview',async()=>{
 assert.equal((await linkProposalFixture({snapshot:migratedSnapshot()}).run()).state,'review');
 assert.equal((await linkProposalFixture({proofPatch:{cohort:{...fixtureCohort,evidenceId:'other'}}}).run()).state,'review');
 assert.equal((await recipientFixture({snapshot:migratedSnapshot()}).run()).state,'unavailable');
});
function orderLookupFixture({snapshot=baseDiscordSnapshot(),discordUserId=d1,proofPatch={},audience='order-intake-service',deny=false,change=null,withdraw=false,disclose=true,authorityCohort=fixtureCohort}={}){
 const request={interactionRef:'interaction-1',orderRef:'order-1'},a={verified:true,binding:'order-binding',scope,cohort:authorityCohort,audience,guildId:guild};
 const proof={verified:true,interactionRef:request.interactionRef,orderRef:request.orderRef,binding:a.binding,scope,cohort:a.cohort,guildId:guild,discordUserId,bot:false,expiresAt:new Date(now+10000).toISOString(),evidenceId:'interaction-evidence',...proofPatch};
 let interactions=0,reads=0,checks=0,current=snapshot;
 const lookup=createJanuaryDiscordOrderCustomerLookup({fingerprint:hash,clock:()=>now,readInteraction:async()=>{interactions++;return withdraw&&interactions>1?null:proof},readCurrent:async()=>{reads++;return current},authorize:async q=>{checks++;if(q.phase==='before')return deny?null:a;if(change)current=change(current);return disclose}});
 return {request,run:q=>lookup({context:{},request:q??request}),counts:()=>({interactions,reads,checks})};
}
test('Discord order intake exact trusted interaction finds linked customer without exposing member or contacts',async()=>{
 const f=orderLookupFixture(),r=await f.run();assert.deepEqual(r,{state:'linked',customerId:'0001',cohort:fixtureCohort,sourceRevision:'discord-v1',observedAt,createAllowed:false,sendAllowed:false});assert.deepEqual(f.counts(),{interactions:2,reads:2,checks:2});assert.ok(!JSON.stringify(r).includes(d1));assert.ok(!JSON.stringify(r).includes('@'));
});
test('Discord order intake distinguishes staged unresolved, verified absent, conflicting and unavailable',async()=>{
 assert.equal((await orderLookupFixture({discordUserId:d2}).run()).state,'review');
 assert.equal((await orderLookupFixture({discordUserId:d4}).run()).state,'unlinked');
 const s=baseDiscordSnapshot();s.links.push({customerId:'0002',discordUserId:d1,status:'verified',evidenceId:'conflict'});assert.equal((await orderLookupFixture({snapshot:s}).run()).state,'review');
 const f=baseDiscordSnapshot();f.complete=false;assert.equal((await orderLookupFixture({snapshot:f}).run()).state,'unavailable');
 const pending=baseDiscordSnapshot();pending.cohort={...fixtureCohort,migrationState:'pending'};assert.equal((await orderLookupFixture({snapshot:pending}).run()).state,'unavailable');
});
test('Discord order intake refuses typed ID, wrong audience and denied scope before reading',async()=>{
 const f=orderLookupFixture();assert.equal((await f.run({...f.request,discordUserId:d1})).state,'unavailable');assert.deepEqual(f.counts(),{interactions:0,reads:0,checks:0});
 for(const opts of [{audience:'employee'},{deny:true}]){const g=orderLookupFixture(opts);assert.equal((await g.run()).state,'unavailable');assert.equal(g.counts().interactions,0);assert.equal(g.counts().reads,0)}
});
test('Discord order intake wrong guild/order, expired or bot interaction rejected before source',async()=>{
 for(const proofPatch of [{guildId:d4},{orderRef:'other'},{interactionRef:'other'},{binding:'other'},{expiresAt:observedAt},{bot:true},{discordUserId:Number(d1)},{cohort:{...fixtureCohort,evidenceId:'wrong'}}]){const f=orderLookupFixture({proofPatch});assert.equal((await f.run()).state,'unavailable');assert.equal(f.counts().reads,0)}
});
test('Discord order intake final proof withdrawal, source change and projection denial suppress identity',async()=>{
 for(const opts of [{withdraw:true},{change:s=>({...s,sourceRevision:'v2'})},{change:s=>({...s,links:[]})},{disclose:false},{snapshot:migratedSnapshot()}])assert.deepEqual(await orderLookupFixture(opts).run(),{state:'unavailable',customerId:null,createAllowed:false,sendAllowed:false});
});

test('Discord pending migration authority prevents proof, interaction and customer source reads',async()=>{
 const authorityCohort={kind:'store',migrationState:'pending',evidenceId:'migration-not-ready'};
 const l=linkProposalFixture({authorityCohort});assert.equal((await l.run()).state,'review');assert.equal(l.counts().reads,0);
 const n=recipientFixture({authorityCohort});assert.equal((await n.run()).state,'unavailable');assert.equal(n.counts().reads,0);
 const o=orderLookupFixture({authorityCohort});assert.equal((await o.run()).state,'unavailable');assert.equal(o.counts().interactions,0);assert.equal(o.counts().reads,0);
});

test('Discord unsigned 64-bit maximum remains exact, overflow and leading zero fail in source and member scan',()=>{
 const max='18446744073709551615',overflow='18446744073709551616';
 const s=baseDiscordSnapshot();s.links[0].discordUserId=max;s.staging[0].discordUserId=max;
 const m={verified:true,complete:true,scope,cohort:fixtureCohort,guildId:guild,sourceRevision:'members-max',observedAt,members:[{discordUserId:max,bot:false,displayName:'Example'}]};
 assert.equal(discordPlan(s).rows[0].state,'preserve');
 const scan=(snapshot,memberSnapshot,guildId=guild)=>planJanuaryDiscordMemberScan({snapshot,memberSnapshot,scope,guildId,now});
 assert.deepEqual(scan(s,m).rows,[{discordUserId:max,state:'preserve',customerIds:['0001']}]);
 for(const bad of [overflow,'000000000000000001','99999999999999999999',Number(max)]){
  const x=baseDiscordSnapshot();x.links[0].discordUserId=bad;assert.throws(()=>discordPlan(x));
  const y=baseDiscordSnapshot();y.staging[0].discordUserId=bad;assert.throws(()=>discordPlan(y));
  const raw=rawDiscordSource();raw.stagingRows[0].discord_user_id=bad;assert.throws(()=>normalizeDiscord(raw));
  assert.throws(()=>scan(s,{...m,members:[{...m.members[0],discordUserId:bad}]}));
  assert.throws(()=>scan(s,{...m,guildId:bad},bad));
 }
});
test('Discord unsigned 64-bit boundary applies to proof, interaction and recipient without numeric conversion',async()=>{
 const max='18446744073709551615',overflow='18446744073709551616';
 const s=baseDiscordSnapshot();s.links[0].discordUserId=max;s.staging[0].discordUserId=max;
 assert.equal((await recipientFixture({snapshot:s}).run()).recipient,max);
 assert.equal((await orderLookupFixture({snapshot:s,discordUserId:max}).run()).state,'linked');
 const p=await linkProposalFixture({proofPatch:{discordUserId:max}}).run();assert.equal(p.discordUserId,max);assert.equal(p.applyAllowed,false);
 for(const bad of [overflow,'000000000000000001',Number(max)]){
  const l=linkProposalFixture({proofPatch:{discordUserId:bad}});assert.equal((await l.run()).state,'review');
  const o=orderLookupFixture({discordUserId:bad});assert.equal((await o.run()).state,'unavailable');assert.equal(o.counts().reads,0);
  const x=baseDiscordSnapshot();x.links[0].discordUserId=bad;assert.equal((await recipientFixture({snapshot:x}).run()).state,'unavailable');
 }
});
