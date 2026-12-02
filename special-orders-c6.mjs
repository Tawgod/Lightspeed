// Single-line January test-order effect descriptor for the existing Core M10.
// The host must map this typed aggregate to the existing Orders tables and
// lock associated rows. No database, session, route, provider or notifier here.
const type='special-order';
const sources=Object.freeze({'hc-january-test':'OOS','hc-january-test-preorder':'PREORDER'});
const fields=Object.freeze({source:'source',customerId:'customerid',lineId:'lineid',productId:'productid',variantId:'variantid',quantity:'quantity',notes:'notes',status:'status'});
const operations=Object.freeze({'orderCreate':'create','orderEdit':'edit','orderCancel':'cancel'});
const literal=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const keyOk=v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{8,150}$/.test(v);
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const exact=(v,keys)=>plain(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const fail=()=>{throw Error('Special Order effect unavailable');};
const refused=()=>Object.freeze({state:'undisclosed',retryAllowed:false});
const unknown=()=>Object.freeze({state:'unknown',retryAllowed:false});
const validRecord=r=>exact(r,Object.keys(fields))&&typeof r.source==='string'&&Object.hasOwn(sources,r.source)&&[r.customerId,r.lineId,r.productId].every(literal)&&r.variantId===null&&Number.isInteger(r.quantity)&&r.quantity>=1&&r.quantity<=2147483647&&typeof r.notes==='string'&&r.notes.length<=2000&&!r.notes.includes('\0')&&[sources[r.source],'CANCELLED'].includes(r.status);
export function createSpecialOrderC6({environment,enableWrites=false,tenant,location,createLocalDomainAdapterM10,fingerprint,adapters}={}){
 if(environment!=='test'||typeof enableWrites!=='boolean'||!literal(tenant)||!literal(location)||typeof createLocalDomainAdapterM10!=='function'||typeof fingerprint!=='function'||!plain(adapters))fail();
 const same=(a,b)=>fingerprint(a)===fingerprint(b),engines=Object.create(null),scopes=new Set();
 for(const [operation,a] of Object.entries(adapters)){
  if(!Object.hasOwn(operations,operation)||!a||!/^test\.[a-z][a-z0-9_.-]{0,90}$/.test(a.executionScope)||scopes.has(a.executionScope)||typeof a.effectOperation!=='string'||!/^[a-z][a-z0-9_.-]{0,95}$/.test(a.effectOperation)||/(payment|deposit|credit|refund|stock|inventory|notification|sale)/.test(a.effectOperation)||!['resolvePrepared','resolveActor','admitPrepared','verifyLocked','transaction','auditDenied','inspectCommitted','inspectRecord'].every(k=>typeof a[k]==='function')||!a.authorizationOptions)fail();
  const mode=operations[operation],executionScope=a.executionScope,effectOperation=a.effectOperation;
  scopes.add(executionScope);
  const plan=c=>{
   if(c?.version!=='core.execution.v7'||c.tenant!==tenant||c.environment!=='test'||c.scope!==executionScope||!keyOk(c.key)||!exact(c.payload,['before','after'])||c.targets?.length!==1||c.effects?.length!==1||c.expectedRevisions?.length!==1)fail();
   const target=c.targets[0],effect=c.effects[0],expected=c.expectedRevisions[0],{before,after}=c.payload;
   if(!exact(target,['type','id'])||target.type!==type||!literal(target.id)||!exact(effect,['operation','target','location','fields'])||effect.operation!==effectOperation||effect.location!==location||!same(effect.target,target)||!same(expected.target,target)||!Array.isArray(effect.fields)||!validRecord(after))fail();
   if(mode==='create'){
    if(before!==null||expected.revision!==null||after.status!==sources[after.source])fail();
   }else{
    if(!validRecord(before)||before.status!==sources[before.source]||!Number.isSafeInteger(expected.revision)||expected.revision<1||expected.revision===Number.MAX_SAFE_INTEGER)fail();
    if(['source','customerId','lineId','productId','variantId'].some(k=>before[k]!==after[k]))fail();
    if(mode==='edit'&&after.status!==sources[after.source])fail();
    if(mode==='cancel'&&(after.status!=='CANCELLED'||before.quantity!==after.quantity||before.notes!==after.notes))fail();
   }
   const changed=Object.keys(fields).filter(k=>before===null||!same(before[k],after[k])).map(k=>fields[k]).sort();
   if(!changed.length||!same(changed,[...effect.fields].sort()))fail();
   return {target,before,after,revision:expected.revision};
  };
  const locked=(c,evidence)=>{
   const p=plan(c);
   if(!Array.isArray(evidence)||evidence.length!==1||!same(evidence[0].target,p.target))fail();
   const row=evidence[0].row;
   if(p.revision===null?row!==null:row?.revision!==p.revision||!same(row.record,p.before))fail();
   return p;
  };
  if(!enableWrites)continue;
  const engine=createLocalDomainAdapterM10({tenant,resolveActor:a.resolveActor,authorizationOptions:a.authorizationOptions,transaction:a.transaction,auditDenied:a.auditDenied,inspectCommitted:a.inspectCommitted,receiptSchema:{version:'orders.january.single-line',fields:['id','revision']},
   resolvePrepared:async q=>{if(!exact(q.request,['key'])||!keyOk(q.request.key))fail();const b=await a.resolvePrepared(q);const p=plan(b?.execution);if(b.execution.key!==q.request.key||await a.admitPrepared({context:q.context,command:b.execution,plan:p})!==true)fail();return b;},
   verifyExecution:async ({command,evidence})=>{try{const p=locked(command,evidence);return await a.verifyLocked({command,evidence,plan:p})===true}catch{return false}},
   apply:async(tx,c,evidence)=>{const p=locked(c,evidence);const record=structuredClone(p.after);const revision=p.revision===null?await tx.insertDomain({...p.target,record}):await tx.replaceDomain({...p.target,expectedRevision:p.revision,record});if(revision!==(p.revision??0)+1)fail();return {id:p.target.id,revision};},
   projectResult:async(receipt,{command})=>{const p=plan(command);if(receipt?.id!==p.target.id||receipt.revision!==(p.revision??0)+1)fail();const row=await a.inspectRecord({tenant,target:p.target,revision:receipt.revision});if(row?.revision!==receipt.revision||!same(row.record,p.after))fail();return {id:receipt.id,revision:receipt.revision};}
  });
  if(typeof engine?.run!=='function')fail();engines[operation]=engine.run.bind(engine);
 }
 return Object.freeze({enabled:enableWrites,async run(operation,{context,request}={}){if(!enableWrites||!Object.hasOwn(engines,operation)||!exact(request,['key'])||!keyOk(request.key))return refused();try{return await engines[operation]({context,request:Object.freeze({key:request.key})})}catch{return unknown()}}});
}
