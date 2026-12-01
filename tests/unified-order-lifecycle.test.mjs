import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import {orderSnoozeUntil,orderReviewState} from '../special-orders-review.mjs';

// Evaluate only the exact pure guard/planner block, without loading DB or provider modules.
const source=readFileSync(new URL('../special-orders.js',import.meta.url),'utf8');
const start=source.indexOf('const VALID_STATUSES =');
const end=source.indexOf('let pool = null;',start);
assert.ok(start>=0 && end>start);
const block=source.slice(start,end).replace(/^export function /gm,'function ');
const {orderStatusTransition:status,preorderPickupTransition:pickup,verifiedReceivedQuantity:quantity,planPreorderAllocation:plan,missedPickupPenalty:penalty,pickupDeadlinePassed:deadlinePassed,createUnifiedOrdersReadRehearsal:rehearse,verifiedPreorderMissSql:missSql,createUnifiedOrdersAlphaConsumer:alpha,orderSnoozeUntil:snooze,orderReviewState:review,resolveOrderDiscordDestination:destination,createUnifiedOrdersCoreReadServices:coreServices}=vm.compileFunction(block+'\nreturn {orderStatusTransition,preorderPickupTransition,verifiedReceivedQuantity,planPreorderAllocation,missedPickupPenalty,pickupDeadlinePassed,createUnifiedOrdersReadRehearsal,verifiedPreorderMissSql,createUnifiedOrdersAlphaConsumer,orderSnoozeUntil,orderReviewState,resolveOrderDiscordDestination,createUnifiedOrdersCoreReadServices};',['orderSnoozeUntil','orderReviewState'])(orderSnoozeUntil,orderReviewState);
const rows=[{id:'1',requested_quantity:5,already_allocated:2},{id:'2',requested_quantity:4,already_allocated:0}];
const amounts=result=>Array.from(result.need,r=>r.give);

test('partial allocations use only outstanding quantity',()=>{
  const p=plan(rows,4,'QUEUE');
  assert.deepEqual(amounts(p),[3,1]);
  assert.equal(p.remaining,0);
  assert.equal(rows[0].already_allocated,2);
});
test('fair share respects remaining quantities and capacity',()=>{
  assert.deepEqual(amounts(plan(rows,5,'FAIR_SHARE')),[3,2]);
});
test('manual rejects duplicates, unknown requests and excessive quantities',()=>{
  for(const m of [[{request_id:'1',quantity:4}],[{request_id:'1',quantity:1},{request_id:'1',quantity:1}],[{request_id:'9',quantity:1}],[{request_id:'2',quantity:5}],[{request_id:'1',quantity:1.5}]]) assert.throws(()=>plan(rows,4,'MANUAL',m));
  assert.deepEqual(amounts(plan(rows,2,'MANUAL',[{request_id:'1',quantity:2}])),[2,0]);
});
test('zero capacity, invalid quantities and methods',()=>{
  assert.deepEqual(amounts(plan(rows,0,'QUEUE')),[0,0]);
  assert.throws(()=>plan(rows,-1,'QUEUE'));
  assert.throws(()=>plan(rows,1,'BAD'));
  assert.throws(()=>plan([{requested_quantity:1,already_allocated:2}],1,'QUEUE'));
});
test('terminal orders cannot be resurrected; repeated statuses are noops',()=>{
  for(const from of ['CANCELLED','COMPLETED']) {
    for(const to of ['RECEIVED','ORDERED','OOS','HELD']) assert.equal(status(from,to),'deny');
    assert.equal(status(from,from),'noop');
  }
  assert.equal(status('ORDERED','RECEIVED'),'allow');
  assert.equal(status('OOS','COMPLETED'),'deny');
  assert.equal(status('RECEIVED','CANCELLED'),'deny');
  assert.equal(status('UNKNOWN','ORDERED'),'deny');
});
test('pickup replay is a noop and invalid transitions deny',()=>{
  assert.equal(pickup('ALLOCATED','READY'),'allow');
  assert.equal(pickup('READY','READY'),'noop');
  assert.equal(pickup('READY','PICKED_UP'),'allow');
  assert.equal(pickup('PICKED_UP','PICKED_UP'),'noop');
  assert.equal(pickup('RELEASED','NO_PICKUP','NO_PICKUP'),'noop');
  assert.equal(pickup('PICKED_UP','NO_PICKUP'),'deny');
  assert.equal(pickup('ALLOCATED','PICKED_UP'),'deny');
  assert.equal(pickup('RELEASED','READY'),'deny');
});
test('zero receipt differs from unavailable, malformed and fractional evidence',()=>{
  assert.equal(quantity({received_quantity:0}),0);
  assert.equal(quantity({quantity_received:'12'}),12);
  for(const x of [undefined,null,'',true,-1,1.2,'1.2','-1',' 2',Infinity,Number.MAX_SAFE_INTEGER+1]) assert.equal(quantity({received_quantity:x}),null);
});

test('cancellations are distinct from missed pickups and do not penalize allocation',()=>{
  const now=Date.parse('2026-11-27T15:00:00Z');
  assert.equal(penalty({cancelled_orders:9,no_pickups:0},now),0);
  assert.equal(penalty({cancelled_orders:9,no_pickups:1,last_no_pickup:'2026-11-26T15:00:00Z'},now),34);
  assert.equal(penalty({no_pickups:1,last_no_pickup:'2026-11-26T15:00:00Z'},now),34);
  assert.equal(pickup('ALLOCATED','CANCEL'),'allow');
  assert.equal(pickup('READY','CANCEL'),'allow');
  assert.equal(pickup('RELEASED','CANCEL','CANCELLED'),'noop');
  assert.equal(pickup('RELEASED','NO_PICKUP','CANCELLED'),'deny');
  assert.equal(pickup('RELEASED','CANCEL','NO_PICKUP'),'deny');
  assert.equal(pickup('RELEASED','NO_PICKUP',null),'deny');
  assert.equal(pickup('PICKED_UP','CANCEL'),'deny');
  assert.equal(deadlinePassed('2026-11-27T14:59:00Z',now),true);
  assert.equal(deadlinePassed('2026-11-27T15:01:00Z',now),false);
  assert.equal(deadlinePassed(null,now),false);
  assert.equal(deadlinePassed('invalid',now),false);
});

const scope={tenant:'fixture-tenant',environment:'isolated',outletId:'001'};
const envelope=(data,extra={})=>({mode:'fixture',status:'COMPLETE',scope,sourceRef:'fixture-source',sourceRevision:'r1',observedAt:'2026-11-30T12:00:00Z',data,...extra});
const reader=(reads,extra={})=>rehearse({mode:'fixture',scope,reads,authorizeRead:async()=>true,admitSource:async()=>true,...extra});
test('shared read consumer exact identity, minimized customer and supplier',async()=>{
  const x=reader({customer:async()=>envelope({id:'001',name:'Fictional customer',secret:'omit'}),supplier:async()=>envelope({id:'002',name:'Fictional supplier'})});
  const a=await x.read('customer','001');
  assert.equal(a.status,'COMPLETE');assert.equal(a.data.id,'001');assert.equal(a.data.secret,undefined);
  assert.equal((await x.read('customer','1')).reason,'IDENTITY_MISMATCH');
  assert.equal((await x.read('supplier','002')).data.name,'Fictional supplier');
  assert.equal((await x.read('createOrder','001')).reason,'INVALID_TARGET');
  assert.equal(x.write,undefined);
});
test('actual mode never accepts fixture or missing shared read adapter',async()=>{
  const a=reader({customer:async()=>envelope({id:'001',name:'Fake'})},{mode:'actual'});
  assert.equal((await a.read('customer','001')).reason,'SOURCE_NOT_ADMITTED');
  assert.equal((await a.read('credit','001')).reason,'SHARED_INTERFACE_NOT_AVAILABLE');
  const b=reader({customer:async()=>envelope({id:'001',name:'Fake'})},{admitSource:async()=>false});
  assert.equal((await b.read('customer','001')).reason,'SOURCE_NOT_ADMITTED');
});
test('authorization before adapter and after projection; errors redacted',async()=>{
  let calls=0;
  const a=reader({customer:async()=>{calls++;return envelope({id:'001',name:'Fake'})}},{authorizeRead:async()=>false});
  assert.equal((await a.read('customer','001')).reason,'DENIED');assert.equal(calls,0);
  let checks=0;const b=reader({customer:async()=>envelope({id:'001',name:'Fake'})},{authorizeRead:async()=>++checks===1});
  assert.equal((await b.read('customer','001')).data,null);
  const c=reader({customer:async()=>{throw Error('secret')}});
  assert.equal((await c.read('customer','001')).reason,'SHARED_READ_UNAVAILABLE');
});
test('credit verified zero differs from unknown; exact decimal and currency',async()=>{
  let amount='0.00',currency='USD',customerId='001';
  const a=reader({credit:async()=>envelope({id:'001',customerId,amount,currency})});
  assert.equal((await a.read('credit','001')).data.amount,'0.00');
  amount=null;assert.equal((await a.read('credit','001')).reason,'CREDIT_UNKNOWN');
  amount='12.34';currency=null;assert.equal((await a.read('credit','001')).reason,'CREDIT_UNKNOWN');
  currency='USD';customerId='1';assert.equal((await a.read('credit','001')).reason,'CREDIT_UNKNOWN');
});
test('order line preserves exact IDs and separate outstanding and unallocated',async()=>{
  let data={id:'L01',orderId:'O01',customerId:'001',productId:'P01',variantId:'V01',variantVerified:true,status:'OPEN',ordered:5,allocated:2,pickedUp:1,cancelled:1};
  const a=reader({orderLine:async()=>envelope(data)});
  const p=await a.read('orderLine','L01');assert.equal(p.data.outstanding,3);assert.equal(p.data.unallocated,1);assert.equal(p.data.variantId,'V01');
  data={...data,allocated:4};assert.equal((await a.read('orderLine','L01')).reason,'ORDER_QUANTITY_UNKNOWN');
  data={...data,allocated:0,status:'CANCELLED'};assert.equal((await a.read('orderLine','L01')).reason,'ORDER_STATE_CONFLICT');
});
test('closed PO, zero vs unknown, duplicate line and revision admission',async()=>{
  let lines=[{id:'L01',productId:'P01',variantId:null,variantVerified:true,unit:'EACH',ordered:4,received:0},{id:'L02',productId:'P01',variantId:null,variantVerified:true,unit:'EACH',ordered:4,received:3}];
  let meta={};const a=reader({poReceipt:async()=>envelope({id:'PO01',supplierId:'S01',outletId:'001',status:'CLOSED',lines},meta)});
  const p=await a.read('poReceipt','PO01');assert.equal(p.data.lines[0].receiptStatus,'VERIFIED_ZERO');assert.equal(p.data.lines[1].received,3);
  lines[1].received=null;assert.equal((await a.read('poReceipt','PO01')).reason,'PO_LINE_UNKNOWN_OR_AMBIGUOUS');
  lines[1].received=3;lines[1].id='L01';assert.equal((await a.read('poReceipt','PO01')).reason,'PO_LINE_UNKNOWN_OR_AMBIGUOUS');
  lines[1].id='L02';meta={status:'INCOMPLETE'};assert.equal((await a.read('poReceipt','PO01')).reason,'SOURCE_NOT_ADMITTED');
  meta={sourceRevision:null};assert.equal((await a.read('poReceipt','PO01')).reason,'SOURCE_NOT_ADMITTED');
});
test('receipt aliases conflict safely and historical SQL is provenance-bound',()=>{
  assert.equal(quantity({received_quantity:0,received:1}),null);
  assert.equal(quantity({received_quantity:0,received:false}),null);
  assert.equal(quantity({received_quantity:2,received:'2'}),2);
  for(const clause of ["e.special_order_item_id IS NULL","hpr.customer_id=e.customer_id","hpc.campaign_type IN ('GENERAL','GW_WEEKLY')","hpa.quantity>0","hpa.release_reason='NO_PICKUP'","hpa.picked_up_at IS NULL","e.occurred_at=hpa.released_at"]) assert.ok(missSql.includes(clause));
  assert.ok(source.includes('count(DISTINCT e.preorder_request_id) FILTER'));
  assert.ok(source.includes('req.body?.confirm_uncollected!==true'));
  assert.ok(source.includes('const missedPenalty = 0;'));
});

test('Alpha dispatch requires current shared session and operation authorization',async()=>{
  let calls=0;const svc={customerSearch:async()=>{calls++;return {status:'COMPLETE',data:[]}}};
  const opts={scope:{environment:'isolated-alpha'},session:async()=>({opaque:true}),authorize:async()=>true,services:svc};
  const req={operation:'customerSearch',method:'GET',request:{},input:{q:'Fixture'}};
  assert.equal((await alpha().dispatch(req)).status,503);
  assert.equal((await alpha({...opts,scope:{environment:'production'}}).dispatch(req)).status,503);
  assert.equal((await alpha({...opts,session:async()=>null}).dispatch(req)).status,401);
  assert.equal((await alpha({...opts,authorize:async()=>false}).dispatch(req)).status,403);
  assert.equal(calls,0);
  assert.equal((await alpha(opts).dispatch(req)).status,200);
  assert.equal(calls,1);
  assert.equal((await alpha(opts).dispatch({...req,method:'POST'})).status,404);
  assert.equal((await alpha(opts).dispatch({...req,operation:'toString'})).status,404);
});
test('Alpha fails closed on missing service, read revocation and unknown mutation outcome',async()=>{
  const opts={scope:{environment:'isolated-alpha'},session:async()=>({opaque:true}),authorize:async()=>true};
  opts.allowOrderWrites=true;
  const read={operation:'customerCredit',method:'GET',request:{},input:{id:'001'}};
  assert.equal((await alpha(opts).dispatch(read)).status,503);
  let checks=0;
  assert.equal((await alpha({...opts,authorize:async()=>++checks===1,services:{customerCredit:async()=>({status:'COMPLETE',data:{amount:'0.00'}})}}).dispatch(read)).status,403);
  let effects=0;
  const write={operation:'orderCreate',method:'POST',request:{},input:{id:'001'}};
  assert.equal((await alpha(opts).dispatch(write)).status,503);
  assert.equal((await alpha({...opts,services:{orderCreate:async()=>{effects++;throw Error('unknown')}}}).dispatch(write)).status,409);
  assert.equal(effects,1);
  assert.equal((await alpha({...opts,services:{orderCreate:async()=>({status:'VERIFIED'})}}).dispatch(write)).status,409);
  const p=await alpha({...opts,services:{orderCreate:async()=>({status:'VERIFIED',receiptId:'R01'})}}).dispatch(write);
  assert.equal(p.status,200);assert.equal(p.body.receiptId,'R01');
  assert.equal((await alpha(opts).dispatch({...write,operation:'payment'})).status,404);
});

test('Alpha mutation enablement is explicit and authorized intent is immutable',async()=>{
  let calls=0;
  const opts={scope:{environment:'isolated-alpha'},session:async()=>({opaque:true}),authorize:async()=>true,services:{orderCreate:async()=>{calls++;return {status:'VERIFIED',receiptId:'R01'}}}};
  const write={operation:'orderCreate',method:'POST',request:{},input:{id:'001'}};
  assert.equal((await alpha(opts).dispatch(write)).status,423);
  assert.equal(calls,0);
  const input={id:'001',items:[{quantity:2}]};
  const a=alpha({...opts,allowOrderWrites:true,authorize:async(context,intent)=>{input.items[0].quantity=9;return true},services:{orderCreate:async(context,intent)=>{
    assert.equal(intent.input.items[0].quantity,2);
    assert.ok(Object.isFrozen(intent.input.items[0]));
    return {status:'VERIFIED',receiptId:'R02'};
  }}});
  assert.equal((await a.dispatch({...write,input})).status,200);
  assert.equal((await a.dispatch({...write,input:{quantity:Infinity}})).status,400);
  const read=alpha({...opts,services:{customerSearch:async()=>({status:'COMPLETE'})}});
  assert.equal((await read.dispatch({operation:'customerSearch',method:'GET',request:{}})).status,503);
});

test('snooze supports days, weeks and clamped calendar months',()=>{
 const now=Date.parse('2026-01-31T15:00:00Z');
 assert.equal(snooze({now,amount:6,unit:'weeks'}),'2026-03-14T15:00:00.000Z');
 assert.equal(snooze({now,amount:1,unit:'months'}),'2026-02-28T15:00:00.000Z');
 assert.equal(snooze({now,amount:2,unit:'days'}),'2026-02-02T15:00:00.000Z');
 assert.throws(()=>snooze({now,amount:0,unit:'days'}));
 assert.throws(()=>snooze({now,amount:1.5,unit:'weeks'}));
 assert.throws(()=>snooze({now,amount:25,unit:'months'}));
});
test('supplier thresholds, snooze expiry and terminal states preserve order age',()=>{
 const now=Date.parse('2026-12-01T12:00:00Z');
 const settings={defaults:{OOS:{reviewDays:7,overdueDays:30}},suppliers:{S01:{OOS:{reviewDays:45,overdueDays:60}}}};
 const row={status:'OOS',createdAt:'2026-10-24T12:00:00Z',settings,now};
 assert.equal(review(row).state,'OVERDUE');
 assert.equal(review({...row,supplierId:'S01'}).state,'NORMAL');
 const s=review({...row,snoozeUntil:'2026-12-02T12:00:00Z'});
 assert.equal(s.state,'SNOOZED');assert.equal(s.ageDays,38);
 assert.equal(review({...row,snoozeUntil:'2026-12-01T12:00:00Z'}).state,'OVERDUE');
 assert.equal(review({...row,status:'CANCELLED'}).state,'NOT_APPLICABLE');
 assert.equal(review({...row,status:'RECEIVED'}).state,'NOT_APPLICABLE');
 assert.equal(review({...row,snoozeUntil:'invalid'}).state,'UNKNOWN');
 assert.equal(review({...row,settings:{}}).state,'UNKNOWN');
});
test('Discord preview isolates test channel and refuses invalid destinations',()=>{
 const guildId='100000000000000001',testChannelId='100000000000000002',pokemon='100000000000000003';
 const settings={guildId,testChannelId,categoryChannels:{Pokemon:pokemon}};
 const verifiedChannels=[{id:testChannelId,guildId,canPost:true,type:'TEXT'},{id:pokemon,guildId,canPost:true,type:'TEXT'}];
 const args={mode:'test',settings,category:'Pokemon',verifiedChannels};
 assert.equal(destination(args).channelId,testChannelId);
 assert.equal(destination(args).status,'PREVIEW_ONLY');
 assert.equal(destination({...args,mode:'production'}).channelId,pokemon);
 assert.equal(destination({...args,settings:{...settings,testChannelId:null}}).reason,'CHANNEL_NOT_CONFIGURED');
 assert.equal(destination({...args,verifiedChannels:[]}).reason,'CHANNEL_NOT_VERIFIED');
 assert.equal(destination({...args,verifiedChannels:[{...verifiedChannels[0],guildId:'100000000000000004'}]}).reason,'CHANNEL_NOT_VERIFIED');
 assert.equal(destination({...args,verifiedChannels:[{...verifiedChannels[0],canPost:false}]}).reason,'CHANNEL_NOT_VERIFIED');
 assert.equal(destination({...args,verifiedChannels:[verifiedChannels[0],verifiedChannels[0]]}).reason,'CHANNEL_NOT_VERIFIED');
 assert.equal(destination({...args,mode:'production',category:'Other'}).reason,'CATEGORY_NOT_CONFIGURED');
 assert.equal(destination({...args,settings:{...settings,testChannelId:Number(testChannelId)}}).reason,'CHANNEL_NOT_CONFIGURED');
});

test('Orders consumes pinned Core routes without vendor or order-effect fallback',async()=>{
 const seen=[];const stamp='2026-12-01T12:00:00.000Z';
 let data=[{customerId:'001',name:'Fixture'}],complete=true,revision='r1',status=200;
 const services=coreServices({scopeRevision:'r1',sharedGet:async(ctx,request)=>{seen.push(request);return {status,body:{version:'hc.alpha.read/1',readOnly:true,revision,complete,observedAt:stamp,data}}}});
 const dispatch=alpha({scope:{environment:'isolated-alpha'},session:async()=>({opaque:true}),authorize:async()=>true,services});
 const read=(operation,input)=>dispatch.dispatch({operation,method:'GET',request:{},input});
 let result=await read('customerSearch',{q:'Fixture'});
 assert.equal(result.status,200);assert.equal(result.body.value[0].customerId,'001');
 assert.equal(seen[0].path,'/api/hc/v1/customers/search');assert.equal(seen[0].params.limit,20);
 complete=false;data=[];result=await read('customerSearch',{q:'Fixture'});assert.equal(result.body.coverage,'INCOMPLETE');
 revision='r2';assert.equal((await read('customerSearch',{q:'Fixture'})).status,502);revision='r1';
 status=403;assert.equal((await read('customerSearch',{q:'Fixture'})).status,502);status=200; // malformed denial envelope; typed denial covered by focused suite
 complete=true;data={customerId:'001',balanceStatus:'VERIFIED',balance:{amount:'0.00',currency:'USD',basis:'credit'},sourceRevision:'s1',observedAt:stamp};
 result=await read('customerCredit',{id:'001'});assert.equal(result.body.value.balance.amount,'0.00');
 assert.equal(seen.at(-1).path,'/api/hc/v1/customers/001/credit');
 complete=false;data={...data,balanceStatus:'UNKNOWN',balance:null};result=await read('customerCredit',{id:'001'});assert.equal(result.body.value.balance,null);assert.equal(result.body.coverage,'INCOMPLETE');
 complete=true;assert.equal((await read('customerCredit',{id:'001'})).status,502);
 assert.equal((await read('customerCredit',{id:'../001'})).status,503);
 data={poId:'PO1',supplierId:'S1',outletId:'O1',status:'OPEN',sourceRevision:'s1',observedAt:stamp,lines:[{lineId:'L1',productId:'P1',variantId:null,ordered:'1',received:'0',receivedState:'VERIFIED_ZERO',unit:'each'}]};result=await read('poReceipt',{id:'PO1'});assert.equal(result.body.value.allocationEligible,false);
 assert.equal((await read('orderDetail',{id:'001'})).status,503);
 assert.equal((await dispatch.dispatch({operation:'orderCreate',method:'POST',request:{},input:{}})).status,423);
});
