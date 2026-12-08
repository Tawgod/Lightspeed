import {createOrderEntryPgEffects,validatePreparedOrderEntry} from './orders-entry-pg-effects.mjs';
const targetType='special-order-entry';
const fields=Object.freeze(['createdby','customerid','importkey','notes','productid','quantity','requestedname','requestedsku','requestedupc','source','status','variantid'].sort());
const key=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{8,100}$/.test(x);
const exact=(o,ks)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const fail=()=>{throw Error('Shared order entry unavailable')};
const denied=()=>({state:'undisclosed',retryAllowed:false});
// The Core-owned transaction MUST expose query() on the exact same client
// used for its durable claim/audit/receipt. No independent transactions.
export function bindOrderEntryTransaction(transaction){
 if(typeof transaction!=='function')throw TypeError('Canonical shared transaction required');
 return (work,options)=>transaction(async tx=>{
  if(!['query','claim','appendAudit','complete'].every(k=>typeof tx?.[k]==='function'))fail();
  const query=tx.query.bind(tx),effect=createOrderEntryPgEffects({query});
  return work(Object.freeze({
   claim:tx.claim.bind(tx),appendAudit:tx.appendAudit.bind(tx),complete:tx.complete.bind(tx),
   async lockDomain(target){
    if(!exact(target,['type','id'])||target.type!==targetType||!key(target.id))fail();
    const r=await query('SELECT id FROM special_order_items WHERE import_key=$1 FOR UPDATE',['hc-order-entry:'+target.id+':1']);
    if(!Array.isArray(r?.rows)||r.rows.length>1)fail();
    // Existing line is collision evidence, not an inferred replay receipt.
    return r.rows.length?{revision:1,record:null}:null;
   },
   async insertDomain({type,id,record}={}){
    if(type!==targetType||id!==record?.requestId)fail();
    const r=await effect.insert(record);
    // Only this aggregate-specific adapter returns an actual order ID as
    // well as revision; other shared M10 domain insert ports stay unchanged.
    return {orderId:r.orderId,revision:r.revision};
   },
   replaceDomain:fail,enqueueCanonical:fail
  }));
 },options);
}
// Existing shared M10/M8 transaction/authorization engine, not a new writer.
// Logical environment and exact effect names require Core/Security adoption.
export function createOrderEntryAggregateAdapter({tenant,location,executionScope,effectOperation,createLocalDomainAdapterM10,fingerprint,ports}={}){
 if(typeof tenant!=='string'||!tenant||typeof location!=='string'||!location||typeof executionScope!=='string'||!/^test\.[a-z][a-z0-9_.-]{0,90}$/.test(executionScope)||typeof effectOperation!=='string'||!/^[a-z][a-z0-9_.-]{0,95}$/.test(effectOperation)||/(payment|deposit|credit|refund|stock|inventory|notification|sale)/.test(effectOperation)||typeof createLocalDomainAdapterM10!=='function'||typeof fingerprint!=='function'||!ports||!['resolvePrepared','resolveActor','admitPrepared','verifyLocked','transaction','auditDenied','inspectCommitted','inspectOrder'].every(k=>typeof ports[k]==='function')||!ports.authorizationOptions)fail();
 const same=(a,b)=>fingerprint(a)===fingerprint(b);
 function plan(c){
  if(c?.version!=='core.execution.v7'||c.environment!=='test'||c.tenant!==tenant||c.scope!==executionScope||!key(c.key)||!exact(c.payload,['before','after'])||c.payload.before!==null||c.targets?.length!==1||c.effects?.length!==1||c.expectedRevisions?.length!==1)fail();
  const target=c.targets[0],effect=c.effects[0],revision=c.expectedRevisions[0];
  if(!exact(target,['type','id'])||target.type!==targetType||target.id!==c.key||!exact(effect,['operation','target','location','fields'])||effect.operation!==effectOperation||effect.location!==location||!same(effect.target,target)||!Array.isArray(effect.fields)||!same([...effect.fields].sort(),fields)||!exact(revision,['target','revision'])||!same(revision.target,target)||revision.revision!==null)fail();
  const p=validatePreparedOrderEntry(c.payload.after);
  if(p.requestId!==c.key||p.actor!==c.actor?.id)fail();
  return {target,p};
 }
 function locked(c,evidence){
  const a=plan(c);
  if(!Array.isArray(evidence)||evidence.length!==1||!same(evidence[0].target,a.target)||evidence[0].row!==null)fail();
  return a;
 }
 const engine=createLocalDomainAdapterM10({tenant,resolveActor:ports.resolveActor,authorizationOptions:ports.authorizationOptions,transaction:bindOrderEntryTransaction(ports.transaction),auditDenied:ports.auditDenied,inspectCommitted:ports.inspectCommitted,
  receiptSchema:{version:'orders.entry.v1',fields:['id','orderId','revision']},
  async resolvePrepared(q){
   if(!exact(q.request,['requestId'])||!key(q.request.requestId))fail();
   const b=await ports.resolvePrepared(q),a=plan(b?.execution);
   if(a.p.requestId!==q.request.requestId||await ports.admitPrepared({context:q.context,command:b.execution,plan:a.p})!==true)fail();
   return b;
  },
  async verifyExecution({command,evidence}){
   try{const a=locked(command,evidence);return await ports.verifyLocked({command,evidence,plan:a.p})===true}catch{return false}
  },
  async apply(tx,c,evidence){
   const a=locked(c,evidence),r=await tx.insertDomain({...a.target,record:a.p});
   if(r?.revision!==1||typeof r.orderId!=='string'||!/^[1-9][0-9]{0,18}$/.test(r.orderId))fail();
   return {id:a.p.requestId,orderId:r.orderId,revision:1};
  },
  async projectResult(receipt,{command}){
   const a=plan(command);
   // The canonical inspection port runs the exact existing-row readback
   // under independent disclosure authority; no raw row or customer detail.
   const r=await ports.inspectOrder({plan:a.p,receipt});
   if(receipt.id!==a.p.requestId||receipt.revision!==1||r?.requestId!==receipt.id||r?.orderId!==receipt.orderId||r.revision!==1)fail();
   return {id:receipt.id,orderId:receipt.orderId,revision:1};
  }
 });
 if(typeof engine?.run!=='function')fail();
 return Object.freeze({run:async input=>{if(!exact(input?.request,['requestId'])||!key(input.request.requestId))return denied();return engine.run(input)}});
}
export const orderEntryEffectFields=fields;
export const orderEntryTargetType=targetType;
