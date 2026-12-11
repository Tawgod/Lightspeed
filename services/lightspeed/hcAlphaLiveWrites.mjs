// Shared live test domain adapter. Uses the existing durable M7/M8 ledger,
// shared writer dispatcher and modern vendor plan. No browser-supplied actor,
// vendor endpoint, financial effect, or in-memory persistence fallback.
import {randomUUID} from 'node:crypto';
import {fingerprintLightspeedPayload as hash} from './idempotency.js';
import {createLightspeedTransport} from './client.js';
import {createLightspeedProductsRead} from './products.js';
import {createSharedWriter} from './sharedWriter.mjs';
import {createPostgresRemoteWriterStore} from './postgresRemoteWriterStore.mjs';
import {planModernCatalogVendorWrite} from './modernCatalogWritePlan.mjs';
import {catalogEvidence,createLiveCatalogReferences,equalCollection,canonicalMoney} from './hcLiveCatalogEvidence.mjs';
import {createLightspeedCustomersRead} from './customers.js';
import {planCustomerVendorWrite} from './customerVendorWriter.mjs';
import {decodeAlphaWrite,alphaWriteOperations as ops} from '../security/hcAlphaWriteContract.mjs';
export {decodeAlphaWrite} from '../security/hcAlphaWriteContract.mjs';
const tenant='hobby-corner';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const employee=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x);
const text=(x,n=256)=>typeof x==='string'&&x.length>0&&x.length<=n&&x.trim()===x&&!/[\x00-\x1f\x7f]/.test(x);
const money=x=>typeof x==='string'&&/^(0|[1-9]\d{0,9})(\.\d{1,6})?$/.test(x);
const canon=x=>money(x)?x.includes('.')?x.replace(/0+$/,'').replace(/\.$/,''):x:null;
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const obj=x=>x&&Object.getPrototypeOf(x)===Object.prototype;
const row=x=>obj(x?.data)?x.data:obj(x)?x:null;
const outcome=state=>({state,retryAllowed:false});
const same=(a,b)=>hash(a)===hash(b);
const keyOf=id=>'alpha2:'+id;
const fail=()=>Error('ALPHA_WRITE_UNAVAILABLE');
const requireThat=x=>{if(!x)throw fail()};
export function createAlphaLiveWrites({pool,domain,token,fetchImpl=globalThis.fetch,now=Date.now,isEnabled=()=>false}={}){
 if(typeof pool?.connect!=='function'||typeof pool?.query!=='function'||typeof now!=='function'||typeof isEnabled!=='function')throw fail();
 const store=createPostgresRemoteWriterStore({pool});
 const read=createLightspeedTransport({domain,token,fetchImpl,timeoutMs:3000,readRetries:0,mutationsAllowed:false});
 const write=createLightspeedTransport({domain,token,fetchImpl,timeoutMs:4000,readRetries:0,mutationsAllowed:true});
 const products=createLightspeedProductsRead({transport:read,apiVersion:'2026-10'});
 const customers=createLightspeedCustomersRead({transport:read,apiVersion:'2026-10'});
 const refs=createLiveCatalogReferences({transport:read});
 // Only scoped scalar evidence; no raw customer/vendor records retained.
 async function observeMember(id,variant){
  const p=row(await products.get(id));requireThat(p?.id===id&&uuid(p.family_id));
  const f=row(await products.family(id));requireThat(f?.id===p.family_id&&['STANDARD','VARIANT','COMPOSITE'].includes(f.classification)&&Array.isArray(f.products)&&f.products.length<=200&&f.products.filter(m=>m?.id===id).length===1);
  requireThat((f.classification==='VARIANT'?id:null)===variant&&(f.classification==='VARIANT'||f.products.length===1));
  const legacy={productId:id,variantId:variant,familyId:f.id,classification:f.classification,name:f.name??null,retail:canon(p.prices?.price_excluding_tax),codes:Array.isArray(p.codes)?p.codes:null};
  const snapshot=catalogEvidence(p,f,legacy);
  return {p,f,snapshot,legacy,revision:'alpha2-'+hash(snapshot),legacyRevision:'alpha2-'+hash(legacy)};
 }
 async function observeCustomer(customerId,fields=[]){
  const raw=row(await customers.get(customerId));
  requireThat(raw?.id===customerId&&uuid(raw.id)&&obj(raw));
  const observed={};
  for(const field of fields){
   requireThat(Object.hasOwn(raw,field)&&(raw[field]===null||typeof raw[field]==='string'&&raw[field].length<=512&&!/[\x00-\x1f\x7f]/.test(raw[field])));
   observed[field]=raw[field];
  }
  requireThat(typeof raw.first_name==='string'&&typeof raw.last_name==='string');
  const revision='alpha2-'+hash({customerId,fields:Object.fromEntries(fields.map(k=>[k,raw[k]])),version:String(raw.version??'')});
  return {raw,observed,revision};
 }
 async function findOriginal(key,actor){
  const r=(await pool.query('SELECT actor_id,execution_digest,original_digest,original FROM hc_shared_writer.catalog_originals WHERE tenant=$1 AND key=$2',[tenant,key])).rows[0];
  if(!r)return null;
  requireThat(r.actor_id===actor&&r.original?.profile==='hc.alpha.live.write/1'&&r.original?.actor===actor&&hash(r.original)===r.original_digest&&hash(r.original.command)===r.execution_digest);
  return r.original;
 }
 function binding(original){
  return {tenant,key:original.command.key,digest:hash(original.command),approvalDigest:hash({profile:original.profile,actor:original.actor,tool:original.tool,operation:original.operation,requestDigest:original.requestDigest})};
 }
 // A legacy receipt may become a verified predecessor once, without
 // rewriting old immutable originals or weakening subsequent checks.
 async function predecessorOf(seen){
  const t=JSON.stringify(['target',seen.snapshot.productId,seen.snapshot.variantId]);
  const r=(await pool.query("SELECT c.state,c.receipt FROM hc_shared_writer.reservations r JOIN hc_shared_writer.commands c ON c.tenant=r.tenant AND c.key=r.key WHERE r.tenant=$1 AND r.identity=$2",[tenant,t])).rows[0];
  return r?.state==='verified'&&r.receipt?.revision===seen.legacyRevision?seen.legacyRevision:seen.revision;
 }
 const supplied=(s,k)=>Object.hasOwn(s.metadata,k);
 const cleanSupplier=s=>({supplierId:s.supplierId,code:s.code,price:canonicalMoney(s.price)});
 const cleanPair=s=>s===null?null:{code:s.code,price:canonicalMoney(s.price)};
 const codeSet=v=>v.codes??[{kind:'CUSTOM',value:v.sku}];
 async function validateRefs(v){
  for(const [kind,id] of [['brands',v.brandId],['categories',v.categoryId]])if(id!=null)requireThat(await refs.verify(kind,id));
  for(const id of new Set((v.suppliers??[]).map(x=>x.supplierId)))requireThat(await refs.verify('suppliers',id));
 }
 async function noCodeCollision(codes,productId=null){
  const values=[...new Set(codes.map(x=>x.value))];
  // Positive collisions are sufficient to deny. Do not assert completeness
  // from the SKU filter; ledger reservations protect our own concurrent work.
  for(let i=0;i<values.length;i+=4){
   const matches=await Promise.all(values.slice(i,i+4).map(value=>products.lookupSkuCandidates(value,{allowPartialCandidates:true})));
   requireThat(matches.every(m=>m.rows.every(p=>p.id===productId)));
  }
 }
 function editValues(q,seen){
  const v=q.input,s=seen.snapshot,md=s.metadata,op=q.operation;
  if(op==='product.retail'){requireThat(canon(v.before)===s.retail);return {retail:v.value}}
  if(op==='product.name'){requireThat(seen.f.classification==='STANDARD'&&v.before===s.name);return {name:v.value}}
  if(op==='product.sku'){
   requireThat(supplied(s,'identifiers')&&md.identifiers.length<=16&&md.identifiers.filter(c=>c.kind==='CUSTOM'&&c.value===v.before).length===1&&!md.identifiers.some(c=>c.kind==='CUSTOM'&&c.value===v.value));
   return {codes:md.identifiers.map(c=>c.kind==='CUSTOM'&&c.value===v.before?{kind:'CUSTOM',value:v.value}:c)};
  }
  if(op==='product.codes'){requireThat(supplied(s,'identifiers')&&equalCollection(md.identifiers,v.before));return {codes:v.value}}
  if(op==='product.supplier'){
   requireThat(supplied(s,'suppliers')&&md.suppliers.length<=8);
   const old=md.suppliers.find(c=>c.supplierId===v.supplierId);
   requireThat(same(old?{code:old.code,price:old.price}:null,cleanPair(v.before)));
   const next={supplierId:v.supplierId,...cleanPair(v.value)};
   requireThat(!old||!same(old,next));
   const suppliers=old?md.suppliers.map(c=>c.supplierId===v.supplierId?next:c):[...md.suppliers,next];
   requireThat(suppliers.length<=8);return {suppliers};
  }
  const key={'product.description':'description','product.brand':'brandId','product.category':'categoryId'}[op];
  requireThat(key&&seen.f.classification==='STANDARD'&&supplied(s,key)&&same(md[key],v.before));return {[key]:v.value};
 }
 function newCodes(values,before){
  if(!Object.hasOwn(values,'codes')&&!Object.hasOwn(values,'sku'))return [];
  const codes=codeSet(values),old=before?.metadata?.identifiers??[];
  return codes.filter(c=>!old.some(x=>x.value===c.value));
 }
 function desiredMatches(seen,values){
  const s=seen.snapshot,m=s.metadata;
  for(const k of ['name','retail'])if(Object.hasOwn(values,k)&&s[k]!== (k==='retail'?canon(values[k]):values[k]))return false;
  if(Object.hasOwn(values,'sku')&&!seen.p.codes?.some(c=>c.type==='CUSTOM'&&c.code===values.sku))return false;
  for(const k of ['description','brandId','categoryId','trackInventory'])if(Object.hasOwn(values,k)&&(!Object.hasOwn(m,k)||!same(m[k],values[k])))return false;
  if(Object.hasOwn(values,'codes')&&!equalCollection(m.identifiers,values.codes))return false;
  if(Object.hasOwn(values,'suppliers')&&!equalCollection(m.suppliers,values.suppliers.map(cleanSupplier)))return false;
  return true;
 }
 async function stage(q){
  const key=keyOf(q.requestId),requestDigest=hash(q);
  const prior=await findOriginal(key,q.actor);
  if(prior)return prior.requestDigest===requestDigest?prior:null;
  const v=q.input,create=q.operation==='product.create'||q.operation==='customer.create';
  let before=null,values,target,predecessor=null,providerId=null,familyId=null,standalone=true;
  if(q.operation==='customer.create'){
   // Retain only hashes of contact fields in the durable command. Exact
   // values are used in the current authenticated request and readback.
   values={customerInputDigest:hash(v)};
   target={productId:'customer-'+q.requestId,variantId:null};
  }else if(q.operation==='customer.update'){
   const fields=Object.keys(v.value),seen=await observeCustomer(v.customerId,fields);
   requireThat(same(seen.observed,v.before));
   before={fieldDigests:Object.fromEntries(fields.map(k=>[k,hash(seen.observed[k])]))};
   predecessor=seen.revision;providerId=v.customerId;familyId=null;standalone=false;
   values={customerUpdateDigest:hash({customerId:v.customerId,before:v.before,value:v.value}),fieldDigests:Object.fromEntries(fields.map(k=>[k,hash(v.value[k])]))};
   target={productId:'customer-'+v.customerId,variantId:null};
  }else if(q.operation==='product.create'){
   values=structuredClone(v);target={productId:'new-'+q.requestId,variantId:null};
   try{await noCodeCollision(codeSet(values));await validateRefs(values)}catch{return null}
  }else{
   const seen=await observeMember(v.productId,v.variantId);
   before=seen.snapshot;predecessor=await predecessorOf(seen);providerId=v.productId;familyId=seen.f.id;standalone=seen.f.classification==='STANDARD';
   try{values=editValues(q,seen);await noCodeCollision(newCodes(values,before),v.productId);await validateRefs(values)}catch{return null}
   target={productId:v.productId,variantId:v.variantId};
  }
  const command={version:'core.remote.v7',tenant,environment:'test',key,actor:{id:q.actor,realm:'employee',tenant},target,predecessor,values};
  const original={profile:'hc.alpha.live.write/1',actor:q.actor,tool:q.tool,operation:q.operation,requestDigest,command,before,providerId,familyId,standalone,observationVersion:2};
  const digest=hash(command),c=await pool.connect();
  try{
   await c.query('BEGIN');
   const i=await c.query('INSERT INTO hc_shared_writer.catalog_originals(tenant,key,actor_id,execution_digest,original_digest,original) VALUES($1,$2,$3,$4,$5,$6::jsonb) ON CONFLICT DO NOTHING RETURNING key',[tenant,key,q.actor,digest,hash(original),JSON.stringify(original)]);
   if(i.rowCount===1)await c.query('INSERT INTO hc_shared_writer.audit(record) VALUES($1::jsonb)',[JSON.stringify({tenant,key,digest,stage:'alpha-original-staged',actorId:q.actor,operation:q.operation})]);
   await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}finally{c.release()}
  const committed=await findOriginal(key,q.actor);
  return committed?.requestDigest===requestDigest?committed:null;
 }
 async function run(q){
  if(!await isEnabled())return outcome('undisclosed');
  const original=await stage(q);if(!original)return outcome('conflict');
  const m=binding(original),command=original.command;
  const replay=async prior=>{
   if(prior?.state==='blocked')return outcome('conflict');
   if(prior?.state!=='verified'||!uuid(prior.eventId)||prior.receipt?.eventId!==prior.eventId)return outcome('unknown');
   const ack=await store.readAcknowledgement({command,digest:m.digest,eventId:prior.eventId});
   if(!ack||!uuid(ack.providerId))return outcome('unknown');
   return {...outcome('verified'),result:{requestId:q.requestId,providerId:ack.providerId,revision:prior.receipt.revision}};
  };
  const existing=await store.lookup(m);if(existing)return replay(existing);
  const contacts=q.operation==='customer.create'?[['email',q.input.email],['phone',q.input.phone]].filter(([,value])=>value!==null).map(([kind,value])=>['customerContact',kind,hash(kind==='email'?value.toLowerCase():value.replace(/[ ()+.-]/g,''))]):q.operation==='customer.update'?[['email',q.input.value.email],['phone',q.input.value.phone]].filter(([kind,value])=>value!==null&&value!==undefined&&q.input.before[kind]!==value).map(([kind,value])=>['customerContact',kind,hash(kind==='email'?value.toLowerCase():value.replace(/[ ()+.-]/g,''))]):[];
  const keys=[['target',command.target.productId,command.target.variantId],...contacts,...(command.predecessor?[['revision',command.target.productId,command.target.variantId,command.predecessor]]:[]),...([...new Set(newCodes(command.values,original.before).map(c=>c.value))].map(value=>['sku',value]))];
  const reservation=await store.reserve({...m,keys});
  if(reservation?.state!=='claimed')return reservation?.state==='conflict'?outcome('conflict'):replay(reservation);
  let plan,started=false,eventId=randomUUID();
  try{
   if(!await isEnabled())throw fail();
   if(q.operation==='customer.create'){
    requireThat(hash(q.input)===command.values.customerInputDigest);
    // No automatic promotional subscription or financial/account changes.
    // Caller explicitly supplies contact details; omit absent values.
    const {first_name,last_name,email,phone}=q.input;
    for(const [param,value] of [['email',email],['phone',phone]])if(value!==null){
     const result=await read.request('/api/2026-10/search?'+new URLSearchParams({type:'customers',[param]:value,include_related:'false',page_size:'1'}));
     requireThat(Array.isArray(result?.data)&&result.data.length===0&&(result.total_count===undefined||result.total_count===0));}
    plan={method:'POST',path:'/api/2026-10/customers',body:{first_name,last_name,...(email===null?{}:{email}),...(phone===null?{}:{phone}),do_not_email:true,enable_promotional_sms:false}};
   }else if(q.operation==='customer.update'){
    const fields=Object.keys(q.input.value);
    requireThat(hash({customerId:q.input.customerId,before:q.input.before,value:q.input.value})===command.values.customerUpdateDigest);
    const current=await observeCustomer(original.providerId,fields);
    requireThat(current.revision===command.predecessor&&same(current.observed,q.input.before)&&same(Object.fromEntries(fields.map(k=>[k,hash(current.observed[k])])),original.before.fieldDigests));
    for(const [field,param] of [['email','email'],['phone','phone']]){
     const value=q.input.value[field];if(value===null||value===undefined||q.input.before[field]===value)continue;
     const matches=await read.request('/api/2026-10/search?'+new URLSearchParams({type:'customers',[param]:value,include_related:'false',page_size:'10'}));
     requireThat(Array.isArray(matches?.data)&&matches.data.length<=10&&matches.data.every(row=>row?.id===original.providerId)&&(matches.total_count===undefined||matches.total_count<=matches.data.length));
    }
    const customerCommand={tenant,requestId:q.requestId,customerId:original.providerId,providerId:original.providerId,predecessor:command.predecessor,values:q.input.value};
    plan=planCustomerVendorWrite({command:customerCommand,digest:hash(customerCommand),before:current.raw});
   }else{
    if(command.predecessor!==null){
     const current=await observeMember(original.providerId,command.target.variantId);
     requireThat(original.observationVersion===2?same(current.snapshot,original.before)&&(current.revision===command.predecessor||current.legacyRevision===command.predecessor):current.legacyRevision===command.predecessor&&same(current.legacy,original.before));
    }
    await noCodeCollision(newCodes(command.values,original.before),original.providerId);
    await validateRefs(command.values);
    const target={verified:true,digest:m.digest,tenant,target:command.target,predecessor:command.predecessor,providerId:original.providerId,familyId:original.familyId,standalone:original.standalone,priceBasis:'excluding_tax'};
    plan=planModernCatalogVendorWrite({command,digest:m.digest,target});
   }
   if(!await isEnabled())throw fail();
   started=true;await store.beginDispatch({...m,eventId});
   // Durable dispatch marker precedes vendor I/O. Never retry POST/PATCH.
   const response=await write.request(plan.path,{method:plan.method,body:plan.body,correlationId:eventId});
   let providerId,returnedFamily=null;
   if(q.operation==='product.create'){
    const a=response?.data;requireThat(uuid(a?.product_family_id)&&Array.isArray(a.product_ids)&&a.product_ids.length===1&&uuid(a.product_ids[0]));
    providerId=a.product_ids[0];returnedFamily=a.product_family_id;
   }else if(q.operation==='customer.create'){
    providerId=response?.data?.id??response?.id;requireThat(uuid(providerId));
   }else if(q.operation==='customer.update'){
    providerId=original.providerId;const ack=response?.data?.id??response?.id;requireThat(ack===undefined||ack===null||ack===providerId);
   }else{
    providerId=original.providerId;
    const ack=response?.data?.id??response?.id;
    requireThat(ack===undefined||ack===null||ack===plan.ackId);
   }
   requireThat(await store.recordBoundAcknowledgement({command,digest:m.digest,eventId,providerId,planDigest:hash(plan),persistenceDigest:m.digest,approvalDigest:m.approvalDigest})===true);
   let revision;
   if(q.operation==='customer.create'){
    const actual=row(await read.request('/api/2026-10/customers/'+providerId,{correlationId:eventId}));requireThat(actual?.id===providerId);
    requireThat(actual.first_name===q.input.first_name&&actual.last_name===q.input.last_name&&(q.input.email===null||actual.email===q.input.email)&&(q.input.phone===null||actual.phone===q.input.phone));
    revision='alpha2-'+hash({providerId,inputDigest:hash(q.input),version:String(actual.version??'')});
   }else if(q.operation==='customer.update'){
    const fields=Object.keys(q.input.value),actual=await observeCustomer(providerId,fields);
    requireThat(same(actual.observed,q.input.value)&&actual.revision!==command.predecessor);
    requireThat(same(Object.fromEntries(fields.map(k=>[k,hash(actual.observed[k])])),command.values.fieldDigests));
    revision=actual.revision;
   }else{
    const a=await observeMember(providerId,command.target.variantId);
    if(q.operation==='product.create')requireThat(a.f.id===returnedFamily&&a.f.classification==='STANDARD');
    requireThat(desiredMatches(a,command.values));
    revision=original.observationVersion===2?a.revision:a.legacyRevision;
   }
   requireThat(revision!==command.predecessor);
   await store.mark({...m,state:'verified',receipt:{eventId,revision}});
   const final=await store.lookup(m);return replay(final);
  }catch{
   try{if(started)await store.mark({...m,state:'unknown'});else if(!await store.cancelUndispatched(m))await store.mark({...m,state:'blocked'})}catch{}
   return outcome(started?'unknown':'conflict');
  }
 }
 // Existing shared orchestration provides domain admission and disclosure
 // checks. The trusted Core service authenticates the current Secure caller.
 const execute=async input=>{
  const q=decodeAlphaWrite(input);if(!q||!await isEnabled())return outcome('undisclosed');
  const ctx=Object.freeze({q});
  const domain=q.operation.startsWith('customer.')?'customerSales':'catalog';
  const adapter={run:({context,request})=>context===ctx&&request.requestId===q.requestId?run(q):outcome('undisclosed')};
  const engine=createSharedWriter({enabled:true,adapters:{[domain]:adapter},authorize:({context,domain:d,requestId})=>context===ctx&&d===domain&&requestId===q.requestId&&isEnabled()});
  return engine.execute({context:ctx,domain,requestId:q.requestId});
 };
 // Inspection-only recovery. An independently stored vendor acknowledgement
 // is necessary; never issue a second write or treat a search match as proof.
 async function reconcileAcknowledged(original,m,r){
  if(r.state!=='unknown'||!uuid(r.eventId)||!await isEnabled())return false;
  const command=original.command,a=await store.readBoundAcknowledgement({command,digest:m.digest,eventId:r.eventId,persistenceDigest:m.digest,approvalDigest:m.approvalDigest});
  if(a?.state!=='acknowledged'||!uuid(a.acknowledgement.providerId))return false;
  const id=a.acknowledgement.providerId;
  let revision;
  if(original.operation==='customer.create'){
   const d=row(await read.request('/api/2026-10/customers/'+id));
   requireThat(d?.id===id&&text(d.first_name,128)&&text(d.last_name,128));
   const v={first_name:d.first_name,last_name:d.last_name,email:d.email===''||d.email===undefined?null:d.email,phone:d.phone===''||d.phone===undefined?null:d.phone};
   requireThat(hash(v)===command.values.customerInputDigest);
   revision='alpha2-'+hash({providerId:id,inputDigest:hash(v),version:String(d.version??'')});
  }else if(original.operation==='customer.update'){
   requireThat(original.providerId===id);
   const fields=Object.keys(command.values.fieldDigests),seen=await observeCustomer(id,fields);
   requireThat(same(Object.fromEntries(fields.map(k=>[k,hash(seen.observed[k])])),command.values.fieldDigests));
   revision=seen.revision;
  }else{
   requireThat(original.providerId===null||original.providerId===id);
   const seen=await observeMember(id,command.target.variantId);
   requireThat(original.operation==='product.create'?seen.f.classification==='STANDARD':seen.f.id===original.familyId);
   requireThat(desiredMatches(seen,command.values));
   revision=original.observationVersion===2?seen.revision:seen.legacyRevision;
  }
  requireThat(revision!==command.predecessor&&await isEnabled());
  await store.mark({...m,state:'verified',receipt:{eventId:r.eventId,revision}});
  return true;
 }
 async function status({actor,tool,requestId}={}){
  if(!employee(actor)||!uuid(requestId)||!Object.values(ops).some(x=>x.includes(tool))||!await isEnabled())return outcome('undisclosed');
  try{const o=await findOriginal(keyOf(requestId),actor);if(!o||o.tool!==tool)return outcome('undisclosed');const m=binding(o);let r=await store.lookup(m);
   if(!r)return outcome('undisclosed');
   if(r.state==='blocked')return outcome('conflict');
   if(r.state==='unknown'&&await reconcileAcknowledged(o,m,r))r=await store.lookup(m);
   if(r?.state!=='verified')return outcome('unknown');
   const a=await store.readAcknowledgement({command:o.command,digest:m.digest,eventId:r.eventId});
   if(!uuid(a?.providerId)||r.receipt?.eventId!==r.eventId)return outcome('unknown');
   return await isEnabled()?{...outcome('verified'),result:{requestId,providerId:a.providerId,revision:r.receipt.revision}}:outcome('undisclosed');
  }catch{return outcome('unknown')}
 }
 return Object.freeze({execute,status});
}
