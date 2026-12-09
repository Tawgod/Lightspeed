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
const ops=Object.freeze({'product.create':['products','scanner'],'product.retail':['products'],'product.name':['products'],'customer.create':['orders']});
export function decodeAlphaWrite(q){
 if(!exact(q,['actor','tool','operation','requestId','input'])||!employee(q.actor)||!uuid(q.requestId)||!ops[q.operation]?.includes(q.tool))return null;
 const v=q.input;
 if(q.operation==='product.create'){
  if(!exact(v,['name','sku','retail'])||!text(v.name)||!text(v.sku)||!money(v.retail))return null;
 }else if(q.operation==='product.retail'||q.operation==='product.name'){
  if(!exact(v,['productId','variantId','before','value'])||!uuid(v.productId)||!(v.variantId===null||v.variantId===v.productId))return null;
  if(q.operation==='product.retail'?!(money(v.before)&&money(v.value)&&canon(v.before)!==canon(v.value)):!(v.variantId===null&&text(v.before)&&text(v.value)&&v.before!==v.value))return null;
 }else if(q.operation==='customer.create'){
  if(!exact(v,['first_name','last_name','email','phone'])||!text(v.first_name,128)||!text(v.last_name,128)||!(v.email===null||text(v.email,256)&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email))||!(v.phone===null||text(v.phone,64)))return null;
 }
 return structuredClone(q);
}
export function createAlphaLiveWrites({pool,domain,token,fetchImpl=globalThis.fetch,now=Date.now,isEnabled=()=>false}={}){
 if(typeof pool?.connect!=='function'||typeof pool?.query!=='function'||typeof now!=='function'||typeof isEnabled!=='function')throw fail();
 const store=createPostgresRemoteWriterStore({pool});
 const read=createLightspeedTransport({domain,token,fetchImpl,timeoutMs:3000,readRetries:0,mutationsAllowed:false});
 const write=createLightspeedTransport({domain,token,fetchImpl,timeoutMs:4000,readRetries:0,mutationsAllowed:true});
 const products=createLightspeedProductsRead({transport:read,apiVersion:'2026-10'});
 // Only scoped scalar evidence; no raw customer/vendor records retained.
 async function observeMember(id,variant){
  const p=row(await products.get(id));requireThat(p?.id===id&&uuid(p.family_id));
  const f=row(await products.family(id));requireThat(f?.id===p.family_id&&['STANDARD','VARIANT','COMPOSITE'].includes(f.classification)&&Array.isArray(f.products)&&f.products.length<=200&&f.products.filter(m=>m?.id===id).length===1);
  requireThat((f.classification==='VARIANT'?id:null)===variant&&(f.classification==='VARIANT'||f.products.length===1));
  const snapshot={productId:id,variantId:variant,familyId:f.id,classification:f.classification,name:f.name??null,retail:canon(p.prices?.price_excluding_tax),codes:Array.isArray(p.codes)?p.codes:null};
  return {p,f,snapshot,revision:'alpha2-'+hash(snapshot)};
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
  }else if(q.operation==='product.create'){
   values={name:v.name,sku:v.sku,retail:v.retail};
   target={productId:'new-'+q.requestId,variantId:null};
   const result=await products.lookupSkuCandidates(v.sku,{allowPartialCandidates:true});
   // Positive collision denies creation. Vendor SKU-filter absence is not
   // claimed as global uniqueness; the ledger also reserves the requested SKU.
   if(result.rows.length)return null;
  }else{
   const seen=await observeMember(v.productId,v.variantId);
   before=seen.snapshot;predecessor=seen.revision;providerId=v.productId;familyId=seen.f.id;standalone=seen.f.classification==='STANDARD';
   const k=q.operation==='product.retail'?'retail':'name';
   if((k==='retail'?canon(v.before):v.before)!==before[k]||k==='name'&&!standalone)return null;
   values={[k]:v.value};target={productId:v.productId,variantId:v.variantId};
  }
  const command={version:'core.remote.v7',tenant,environment:'test',key,actor:{id:q.actor,realm:'employee',tenant},target,predecessor,values};
  const original={profile:'hc.alpha.live.write/1',actor:q.actor,tool:q.tool,operation:q.operation,requestDigest,command,before,providerId,familyId,standalone};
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
   if(prior?.state!=='verified'||!uuid(prior.eventId)||prior.receipt?.eventId!==prior.eventId)return outcome('unknown');
   const ack=await store.readAcknowledgement({command,digest:m.digest,eventId:prior.eventId});
   if(!ack||!uuid(ack.providerId))return outcome('unknown');
   return {...outcome('verified'),result:{requestId:q.requestId,providerId:ack.providerId,revision:prior.receipt.revision}};
  };
  const existing=await store.lookup(m);if(existing)return replay(existing);
  const keys=[['target',command.target.productId,command.target.variantId],...(command.predecessor?[['revision',command.target.productId,command.target.variantId,command.predecessor]]:[]),...(q.operation==='product.create'?[['sku',q.input.sku]]:[])];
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
    if(email!==null||phone!==null){const param=email!==null?'email':'phone',value=email??phone;
     const result=await read.request('/api/2026-10/search?'+new URLSearchParams({type:'customers',[param]:value,include_related:'false',page_size:'1'}));
     requireThat(Array.isArray(result?.data)&&result.data.length===0);}
    plan={method:'POST',path:'/api/2026-10/customers',body:{first_name,last_name,...(email===null?{}:{email}),...(phone===null?{}:{phone}),do_not_email:true,enable_promotional_sms:false}};
   }else{
    if(command.predecessor!==null){const current=await observeMember(original.providerId,command.target.variantId);requireThat(current.revision===command.predecessor&&same(current.snapshot,original.before))}
    else{const c=await products.lookupSkuCandidates(q.input.sku,{allowPartialCandidates:true});requireThat(c.rows.length===0)}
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
   }else{
    const a=await observeMember(providerId,command.target.variantId);
    if(q.operation==='product.create')requireThat(a.f.id===returnedFamily&&a.f.classification==='STANDARD'&&a.f.name===q.input.name&&a.snapshot.retail===canon(q.input.retail)&&Array.isArray(a.p.codes)&&a.p.codes.some(c=>c.type==='CUSTOM'&&c.code===q.input.sku));
    if(q.operation==='product.retail')requireThat(a.snapshot.retail===canon(q.input.value));
    if(q.operation==='product.name')requireThat(a.f.name===q.input.value);
    revision=a.revision;
   }
   requireThat(revision!==command.predecessor);
   await store.mark({...m,state:'verified',receipt:{eventId,revision}});
   const final=await store.lookup(m);return replay(final);
  }catch{
   try{await store.mark({...m,state:started?'unknown':'blocked'})}catch{}
   return outcome(started?'unknown':'conflict');
  }
 }
 // Existing shared orchestration provides domain admission and disclosure
 // checks. The trusted Core service authenticates the current Secure caller.
 const execute=async input=>{
  const q=decodeAlphaWrite(input);if(!q||!await isEnabled())return outcome('undisclosed');
  const ctx=Object.freeze({q});
  const domain=q.operation==='customer.create'?'customerSales':'catalog';
  const adapter={run:({context,request})=>context===ctx&&request.requestId===q.requestId?run(q):outcome('undisclosed')};
  const engine=createSharedWriter({enabled:true,adapters:{[domain]:adapter},authorize:({context,domain:d,requestId})=>context===ctx&&d===domain&&requestId===q.requestId&&isEnabled()});
  return engine.execute({context:ctx,domain,requestId:q.requestId});
 };
 async function status({actor,tool,requestId}={}){
  if(!employee(actor)||!uuid(requestId)||!Object.values(ops).some(x=>x.includes(tool))||!await isEnabled())return outcome('undisclosed');
  try{const o=await findOriginal(keyOf(requestId),actor);if(!o||o.tool!==tool)return outcome('undisclosed');const m=binding(o),r=await store.lookup(m);
   if(!r)return outcome('undisclosed');
   if(r.state==='blocked')return outcome('conflict');
   if(r.state!=='verified')return outcome('unknown');
   const a=await store.readAcknowledgement({command:o.command,digest:m.digest,eventId:r.eventId});
   if(!uuid(a?.providerId)||r.receipt?.eventId!==r.eventId)return outcome('unknown');
   return await isEnabled()?{...outcome('verified'),result:{requestId,providerId:a.providerId,revision:r.receipt.revision}}:outcome('undisclosed');
  }catch{return outcome('unknown')}
 }
 return Object.freeze({execute,status});
}
