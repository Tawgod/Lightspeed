// Unmounted test-only controlled-write composition. Reuses Core M10; the
// feature owner supplies existing persistent transaction/apply/readback and
// approved immutable intent storage. Does not create a second writer or DB.
const operations=Object.freeze({
 'customer.create':'customer','customer.update':'customer',
 'sale.create':'sale','sale.update':'sale',
 'fulfillment.create':'fulfillment','fulfillment.update':'fulfillment'
});
const literal=v=>typeof v==='string'&&v.length>0&&v.length<=150&&/^[A-Za-z0-9_.:-]+$/.test(v);
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const refusal=()=>Object.freeze({state:'undisclosed',retryAllowed:false});
const unknown=()=>Object.freeze({state:'unknown',retryAllowed:false});
const fail=()=>{throw Error('Controlled write unavailable');};
// Candidate action keys, NOT Security permission IDs. Effects are supplied by
// the owner in the trusted descriptor and must be separately mapped to Security.
export function createJanuaryOrderWrites({environment='test',enableWrites=false,tenant,createLocalDomainAdapterM10,adapters={}}={}){
 if(environment!=='test'||typeof enableWrites!=='boolean'||!literal(tenant)||typeof createLocalDomainAdapterM10!=='function'||!adapters||![Object.prototype,null].includes(Object.getPrototypeOf(adapters)))throw TypeError('Isolated Core composition required');
 const engines=Object.create(null), scopes=new Set(), registered=[];
 for(const operation of Reflect.ownKeys(adapters)){
   const desc=Object.getOwnPropertyDescriptor(adapters,operation);if(!Object.hasOwn(operations,operation)||!Object.hasOwn(desc,'value'))fail();
   const a=desc.value;
   if(!a||typeof a.executionScope!=='string'||!/^test\.[a-z][a-z0-9_.-]{0,90}$/.test(a.executionScope)||scopes.has(a.executionScope))fail();
   const executionScope=a.executionScope;scopes.add(executionScope);registered.push(operation);
   if(!a||!Array.isArray(a.effectOperations)||!a.effectOperations.length||new Set(a.effectOperations).size!==a.effectOperations.length||!a.effectOperations.every(x=>literal(x)&&!/(payment|deposit|credit|refund|return|stock|inventory|settlement|ledger)/i.test(x))||!['resolvePrepared','resolveActor','verifyExecution','apply','transaction','auditDenied','inspectCommitted','projectResult'].every(k=>typeof a[k]==='function')||!a.authorizationOptions||!a.receiptSchema)fail();
   // Restrict both operation and field surface; a descriptor is not a grant.
   if(!a.effectFields||!a.effectOperations.every(op=>Object.hasOwn(a.effectFields,op)&&Array.isArray(a.effectFields[op])&&a.effectFields[op].length&&a.effectFields[op].every(x=>literal(x)&&!/(payment|deposit|credit|refund|return|stock|inventory|settlement|ledger|balance|paid)/i.test(x))))fail();
   const allowed=new Map(a.effectOperations.map(op=>[op,new Set(a.effectFields[op])])),resolvePrepared=a.resolvePrepared,verifyExecution=a.verifyExecution,apply=a.apply;
   // This gate is an extra safeguard, not authority. Core still owns immutable
   // command/approval binding, CAS, deduplication, transaction/audit/readback.
   const check=(c,key)=>{
     if(c?.tenant!==tenant||c?.environment!=='test'||c?.version!=='core.execution.v7'||c?.scope!==executionScope||c?.key!==key||!Array.isArray(c.targets)||!c.targets.length||!Array.isArray(c.effects)||!c.effects.length||!Array.isArray(c.expectedRevisions)||c.expectedRevisions.length!==c.targets.length||!c.targets.every(t=>t?.type===operations[operation]&&literal(t.id))||!c.effects.every(e=>allowed.has(e.operation)&&Array.isArray(e.fields)&&e.fields.length>0&&e.fields.every(f=>allowed.get(e.operation).has(f))&&e.target?.type===operations[operation]&&c.targets.some(t=>t.id===e.target.id)))fail();
     const ids=c.targets.map(t=>t.id);
     if(!c.targets.every(t=>c.effects.some(e=>e.target?.id===t.id&&e.target?.type===t.type))||new Set(ids).size!==ids.length||new Set(c.expectedRevisions.map(r=>r.target?.id)).size!==ids.length||!c.expectedRevisions.every(r=>r.target?.type===operations[operation]&&ids.includes(r.target.id)))fail();
     // Explicit create vs update revision semantics, not an upsert.
     if(operation.endsWith('.create')?!c.expectedRevisions.every(r=>r.revision===null):!c.expectedRevisions.every(r=>Number.isSafeInteger(r.revision)&&r.revision>0))fail();
   };
   if(!enableWrites)continue;
   const engine=createLocalDomainAdapterM10({tenant,resolveActor:a.resolveActor,authorizationOptions:a.authorizationOptions,transaction:a.transaction,auditDenied:a.auditDenied,inspectCommitted:a.inspectCommitted,receiptSchema:a.receiptSchema,projectResult:a.projectResult,
     resolvePrepared:async q=>{if(!enableWrites||!exact(q.request,['key'])||!literal(q.request.key)||q.request.key.length<8)fail();const b=await resolvePrepared(q);check(b?.execution,q.request.key);return b;},
     verifyExecution:async q=>{try{if(!enableWrites)return false;check(q.command,q.command.key);return await verifyExecution(q)===true}catch{return false}},
     apply:async(tx,c,evidence)=>{if(!enableWrites)fail();check(c,c.key);return apply(tx,c,evidence)}
   });
   if(typeof engine?.run!=='function')fail();engines[operation]=engine.run.bind(engine);
 }
 const run=async(operation,{context,request}={})=>{
   if(!enableWrites||!Object.hasOwn(engines,operation)||!exact(request,['key'])||!literal(request.key)||request.key.length<8)return refusal();
   try{return await engines[operation]({context,request:Object.freeze({key:request.key})})}catch{return unknown()}
 };
 return Object.freeze({enabled:enableWrites,run,operations:Object.freeze(registered)});
}

// Reuse the frozen M12 evidence writer for independently observed fulfillment
// events. This is not a vendor pickup command or a physical stock writer.
export function createJanuaryFulfillmentEvidenceWriter({environment='test',enableWrites=false,createCustomerAdapterM12,m12}={}){
 if(environment!=='test'||typeof enableWrites!=='boolean'||typeof createCustomerAdapterM12!=='function'||typeof m12?.loadOriginal!=='function')throw TypeError('Isolated M12 composition required');
 if(!enableWrites)return Object.freeze({enabled:false,async run(){return refusal()}});
 const loadOriginal=m12.loadOriginal;
 const engine=createCustomerAdapterM12({...m12,loadOriginal:async q=>{
   if(!enableWrites)fail();
   const original=await loadOriginal(q),event=original?.intent?.event;
   if(!event||!['fulfillment','pickup','pickup-reversal'].includes(event.kind)||event.amount!==null||event.currency!==null||original.intent.allocation!==null)fail();
   return original;
 }});
 if(typeof engine?.run!=='function')fail();
 return Object.freeze({enabled:enableWrites,async run({context,request}={}){
   if(!enableWrites||!exact(request,['key'])||!literal(request.key)||request.key.length<8)return refusal();
   try{return await engine.run({context,request:Object.freeze({key:request.key})})}catch{return unknown()}
 }});
}

// Single-record local persistence descriptor for an existing Core typed store.
// Prepared command and original approval come from the feature owner. This
// adapter never rebuilds an intent on retry, creates storage, or calls a vendor.
export function createJanuaryLocalRecordDescriptor({operation,fingerprint,validateRecord,inspectRecord,resolvePrepared,effectOperation,fields,executionScope,...core}={}){
  const type=operations[operation];
  if(!Object.hasOwn(operations,operation)||![fingerprint,validateRecord,inspectRecord,resolvePrepared].every(f=>typeof f==='function')||!literal(effectOperation)||!Array.isArray(fields)||!fields.length||!fields.every(literal)||new Set(fields).size!==fields.length)fail();
  const allowed=new Set(fields),copy=x=>structuredClone(x),same=(a,b)=>fingerprint(a)===fingerprint(b);
  const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
  function plan(c){
    if(c?.scope!==executionScope||!Array.isArray(c.targets)||c.targets.length!==1||!Array.isArray(c.effects)||c.effects.length!==1||!Array.isArray(c.expectedRevisions)||c.expectedRevisions.length!==1||!exact(c.payload,['before','after']))fail();
    const target=c.targets[0],effect=c.effects[0],expected=c.expectedRevisions[0],{before,after}=c.payload;
    if(!exact(target,['type','id'])||target.type!==type||!literal(target.id)||!same(effect.target,target)||!same(expected.target,target)||effect.operation!==effectOperation||!Array.isArray(effect.fields)||!effect.fields.length||new Set(effect.fields).size!==effect.fields.length||!effect.fields.every(f=>allowed.has(f))||!record(after))fail();
    if(operation.endsWith('.create')?before!==null||expected.revision!==null:!record(before)||!Number.isSafeInteger(expected.revision)||expected.revision<1)fail();
    fingerprint(c.payload); // same strict JSON boundary as Core
    const keys=new Set([...Object.keys(before??{}),...Object.keys(after)]);
    const changed=[...keys].filter(k=>!before||!Object.hasOwn(before,k)||!Object.hasOwn(after,k)||!same(before[k],after[k])).sort();
    if(!changed.length||!same(changed,[...effect.fields].sort())||!changed.every(k=>allowed.has(k)))fail();
    if(validateRecord(copy({operation,target,before,after,actor:c.actor,tenant:c.tenant,location:effect.location}))!==true)fail();
    return {target,before,after,revision:expected.revision};
  }
  function locked(c,evidence){
    const p=plan(c);
    if(!Array.isArray(evidence)||evidence.length!==1||!same(evidence[0].target,p.target))fail();
    const row=evidence[0].row;
    if(p.revision===null?row!==null:row?.revision!==p.revision||!same(row.record,p.before))fail();
    return p;
  }
  return Object.freeze({...core,executionScope,effectOperations:Object.freeze([effectOperation]),effectFields:Object.freeze({[effectOperation]:Object.freeze([...fields])}),receiptSchema:{version:'customer.january.record',fields:['id','revision']},
    resolvePrepared:async q=>{const b=await resolvePrepared(q);plan(b?.execution);return b},
    verifyExecution:({command,evidence})=>{try{locked(command,evidence);return true}catch{return false}},
    apply:async(tx,c,evidence)=>{const p=locked(c,evidence);const revision=p.revision===null?await tx.insertDomain({...p.target,record:copy(p.after)}):await tx.replaceDomain({...p.target,expectedRevision:p.revision,record:copy(p.after)});if(!Number.isSafeInteger(revision)||revision!==(p.revision??0)+1)fail();return {id:p.target.id,revision}},
    projectResult:async(receipt,{command})=>{const p=plan(command);if(receipt?.id!==p.target.id||receipt.revision!==(p.revision??0)+1)fail();const row=await inspectRecord({tenant:command.tenant,target:copy(p.target),revision:receipt.revision});if(row?.revision!==receipt.revision||!same(row.record,p.after))fail();return {id:receipt.id,revision:receipt.revision}}
  });
}
