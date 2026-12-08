// First supported product vendor dispatch adapter for the shared M12 engine.
// Actual access requires independently commissioned source/authority and durable
// acknowledgement/inspection callbacks. No public mount or credentials discovery.
import {createLightspeedTransport} from './client.js';
import {fingerprintLightspeedPayload as hash} from './idempotency.js';
import {deriveCatalogIntentM12,createCatalogDomainAdapterM12} from './productCatalogAdapterM12.js';
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const text=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=256&&!/[\x00-\x1f\x7f]/.test(x);
const canonical=x=>x.includes('.')?x.replace(/0+$/,'').replace(/\.$/,''):x;
const money=x=>typeof x==='string'&&/^(0|[1-9]\d{0,9})(\.\d{1,6})?$/.test(x)&&Number.isFinite(Number(x))&&String(Number(x))===canonical(x);
const exact=(o,k)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
const same=(a,b)=>hash(a)===hash(b);
function copy(x){hash(x);return structuredClone(x)}
// Only supported master fields for the pinned 2026-07 contract. Do not replace
// any code collection, implicitly mutate a variant family, or infer tax basis.
export function planCatalogVendorWrite({command,digest,target}={}){
 if(command?.version!=='core.remote.v7'||command.environment!=='test'||hash(command)!==digest||!exact(target,['verified','digest','tenant','target','predecessor','providerId','standalone','priceBasis'])||target.verified!==true||target.digest!==digest||target.tenant!==command.tenant||!same(target.target,command.target)||target.predecessor!==command.predecessor||target.standalone!==true||command.target.variantId!==null||!id(command.target.productId))throw Error('Target not admitted');
 const create=command.predecessor===null;
 if(create?target.providerId!==null:!uuid(target.providerId))throw Error('Provider identity not admitted');
 const v=command.values;if(!v||Object.getPrototypeOf(v)!==Object.prototype||!Object.keys(v).length||Object.keys(v).some(k=>!['name','sku','retail'].includes(k)))throw Error('Unsupported product effect');
 const common={},details={};
 if(Object.hasOwn(v,'name')){if(!text(v.name))throw Error('Name invalid');common.name=v.name}
 if(Object.hasOwn(v,'sku')){if(!text(v.sku))throw Error('SKU invalid');details.sku=v.sku}
 if(Object.hasOwn(v,'retail')){
  if(!money(v.retail)||!['excluding_tax','including_tax'].includes(target.priceBasis))throw Error('Price basis invalid');
  details['price_'+target.priceBasis]=Number(v.retail);
 }
 if(create&&(!Object.hasOwn(v,'name')||!Object.hasOwn(v,'sku')))throw Error('Create fields absent');
 return create?{method:'POST',path:'/api/2026-07/products',body:{...common,...details}}:{method:'PUT',path:'/api/2026-07/products/'+target.providerId,body:{...(Object.keys(common).length?{common}:{}),...(Object.keys(details).length?{details}:{})}};
}
// October member and family updates are distinct effects. Never silently
// dispatch two vendor writes under one remote-engine event.
export function planModernCatalogVendorWrite({command,digest,target}={}){
 if(command?.version!=='core.remote.v7'||command.environment!=='test'||hash(command)!==digest||!(exact(target,['verified','digest','tenant','target','predecessor','providerId','familyId','standalone','priceBasis'])||exact(target,['verified','digest','tenant','target','predecessor','providerId','familyId','standalone','priceBasis','codeBinding']))||target.verified!==true||target.digest!==digest||target.tenant!==command.tenant||!same(target.target,command.target)||target.predecessor!==command.predecessor||typeof target.standalone!=='boolean'||!id(command.target.productId))throw Error('Target not admitted');
 const v=command.values;if(!v||Object.getPrototypeOf(v)!==Object.prototype||!Object.keys(v).length||Object.keys(v).some(k=>!['name','sku','retail'].includes(k)))throw Error('Unsupported modern product effect');
 if(command.predecessor===null){
  if(target.providerId!==null||target.familyId!==null||target.standalone!==true||command.target.variantId!==null||!text(v.name)||!text(v.sku)||!money(v.retail)||!['excluding_tax','including_tax'].includes(target.priceBasis))throw Error('Complete standard product create required');
  return {method:'POST',path:'/api/2026-10/product_families',body:{classification:'STANDARD',name:v.name,products:[{codes:[{type:'CUSTOM',code:v.sku}],prices:{['price_'+target.priceBasis]:v.retail}}]}};
 }
 if(!uuid(target.providerId)||!uuid(target.familyId))throw Error('Existing product mapping required');
 if(Object.hasOwn(v,'name')){
  if(!target.standalone||command.target.variantId!==null||Object.keys(v).length!==1||!text(v.name))throw Error('Separate family effect required');
  return {method:'PATCH',path:'/api/2026-10/product_families/'+target.familyId,body:{name:v.name},ackId:target.familyId};
 }
 const body={};
 if(Object.hasOwn(v,'retail')){
  if(!money(v.retail)||!['excluding_tax','including_tax'].includes(target.priceBasis))throw Error('Price basis invalid');
  body.prices={['price_'+target.priceBasis]:v.retail};
 }
 if(Object.hasOwn(v,'sku')){
  // October codes replaces the whole array. Change only the independently
  // identified prior CUSTOM code; never discard unrelated UPC/EAN/etc.
  const b=target.codeBinding;
  if(!text(v.sku)||!exact(b,['complete','oldSku','codes'])||b.complete!==true||!text(b.oldSku)||!Array.isArray(b.codes)||!b.codes.length||b.codes.length>1000||b.codes.some(x=>!exact(x,['type','code'])||!['CUSTOM','EAN','ISBN','ITF','JAN','UPC'].includes(x.type)||!text(x.code)))throw Error('Complete current code collection required');
  if(new Set(b.codes.map(x=>JSON.stringify([x.type,x.code]))).size!==b.codes.length||b.codes.filter(x=>x.type==='CUSTOM'&&x.code===b.oldSku).length!==1||b.codes.some(x=>x.type==='CUSTOM'&&x.code===v.sku&&x.code!==b.oldSku))throw Error('Ambiguous SKU replacement');
  body.codes=b.codes.map(x=>x.type==='CUSTOM'&&x.code===b.oldSku?{type:'CUSTOM',code:v.sku}:{...x});
 }
 return {method:'PATCH',path:'/api/2026-10/products/'+target.providerId,body,ackId:target.providerId};
}
export function createCatalogVendorCallbacks({enabled=false,environment='test',apiVersion='2026-07',connection,readDispatchTarget,confirmDispatch,recordAcknowledgement,readInspectionTarget,confirmInspection,verifyObservation}={}){
 if(environment!=='test'||enabled!==true)throw TypeError('Explicit isolated writer enablement required');
 if(!['2026-07','2026-10'].includes(apiVersion))throw TypeError('Reviewed writer API version required');
 if(!connection||typeof connection.fetchImpl!=='function'||![readDispatchTarget,confirmDispatch,recordAcknowledgement,readInspectionTarget,confirmInspection,verifyObservation].every(f=>typeof f==='function'))throw TypeError('Trusted vendor and independent evidence callbacks required');
 // One shared connection configuration; separate read-only and write-capable
 // transport objects enforce the existing client's mutation boundary.
 const transport=createLightspeedTransport({...connection,mutationsAllowed:true,readRetries:0});
 const readTransport=createLightspeedTransport({...connection,mutationsAllowed:false,readRetries:0});
 return Object.freeze({
  async dispatch({command,digest,eventId}){
   const q={command:copy(command),digest,eventId};if(!uuid(eventId))throw Error('Invalid event');
   const target=copy(await readDispatchTarget(q)),plan=(apiVersion==='2026-10'?planModernCatalogVendorWrite:planCatalogVendorWrite)({...q,target});
   if(await confirmDispatch({...q,target:copy(target),planDigest:hash(plan)})!==true)throw Error('Dispatch unavailable');
   const response=await transport.request(plan.path,{method:plan.method,body:plan.body,correlationId:eventId});
   // Acknowledgement is NOT readback or causal proof. Store only exact ID and
   // command correlation through the reviewed durable receipt writer.
   let providerId=response?.data?.id??response?.id;
   if(apiVersion==='2026-10'&&plan.method==='POST'){
    const data=response?.data;
    if(!uuid(data?.product_family_id)||!Array.isArray(data.product_ids)||data.product_ids.length!==1||!uuid(data.product_ids[0]))throw Error('Uncertain family creation acknowledgement');
    providerId=data.product_ids[0];
   }
   if(!uuid(providerId)||plan.method==='PUT'&&providerId!==target.providerId||plan.method==='PATCH'&&providerId!==plan.ackId)throw Error('Uncertain acknowledgement');
   if(await recordAcknowledgement({...q,providerId:apiVersion==='2026-10'&&plan.method==='PATCH'?target.providerId:providerId,planDigest:hash(plan)})!==true)throw Error('Acknowledgement not durably recorded');
  },
  async observe({command,digest,eventId}){
   try{
    const q={command:copy(command),digest,eventId};
    const target=copy(await readInspectionTarget(q));
    if(!exact(target,['verified','digest','eventId','tenant','target','providerId'])||target.verified!==true||target.digest!==digest||target.eventId!==eventId||target.tenant!==command.tenant||!same(target.target,command.target)||!uuid(target.providerId)||!uuid(eventId)||hash(command)!==digest)return null;
    if(await confirmInspection({...q,target:copy(target)})!==true)return null;
    const raw=await readTransport.request('/api/'+(apiVersion==='2026-10'?'2026-10':'2.0')+'/products/'+target.providerId,{correlationId:eventId});
    const row=raw?.data??raw;if(row?.id!==target.providerId)return null;
    // Independently verified observation must establish cause, original predecessor,
    // new revision and exact values, not merely echo expected values or HTTP 200.
    let family;
    if(apiVersion==='2026-10'&&Object.hasOwn(command.values,'name')){
     if(!uuid(row.family_id))return null;
     family=await readTransport.request('/api/2026-10/products/'+target.providerId+'/family',{correlationId:eventId});
     if((family?.data??family)?.id!==row.family_id||(family?.data??family)?.name!==command.values.name)return null;
    }
    const proof=await verifyObservation({...q,target:copy(target),raw:copy(raw),...(family===undefined?{}:{family:copy(family)})});
    if(!proof||proof.complete!==true||proof.eventId!==eventId||proof.digest!==digest||proof.predecessor!==command.predecessor||!text(proof.revision)||proof.revision===command.predecessor||!same(proof.target,command.target)||!same(proof.values,command.values))return null;
    if(!same(target,await readInspectionTarget(q))||await confirmInspection({...q,target:copy(target)})!==true)return null;
    return copy(proof);
   }catch{return null}
  }
 });
}
// Compose the existing catalog-owned M12 adapter, not another mutation engine.
// No automatic actual mode, and no supplied dispatch/observe override.
export function createSharedCatalogWriter({vendor,m12}={}){
 if(!m12||Object.hasOwn(m12,'dispatch')||Object.hasOwn(m12,'observe'))throw TypeError('Existing M12 dependencies required');
 return createCatalogDomainAdapterM12({...m12,...createCatalogVendorCallbacks(vendor)});
}

// Pure staging helper over already admitted immutable original intent + independently
// verified receipt and current Catalog snapshot. It never issues approval or writes.
// A creation is not reversible by deleting; use a separately approved cleanup effect.
function deriveRestoration({tenant,actor,original,receipt,currentEvidence,requestId}={},deriveIntent,operational){
 if(!exact(original,['request','evidence','approval','actor'])||!same(original.actor,actor)||!exact(receipt,['eventId','revision'])||!uuid(receipt.eventId)||!text(receipt.revision)||!text(requestId)||requestId===original.request.requestId)throw Error('Original restoration evidence absent');
 const prior=deriveIntent({tenant,actor,request:original.request,evidence:original.evidence});
 const admitted=d=>!operational||typeof d?.sourceDigest==='string'&&/^[a-f0-9]{64}$/.test(d.sourceDigest)&&Array.isArray(d.facts?.inspectEffects)&&d.facts.inspectEffects.length===1&&d.facts.inspectEffects[0].operation==='catalog.product.result.inspect';
 if(!admitted(prior))throw Error('Operational derivation required');
 const p=prior.proposal.plan;
 if(p.effect!=='update'||original.approval?.executionDigest!==hash(prior.execution)||receipt.revision===p.version||currentEvidence?.snapshot?.version!==receipt.revision||currentEvidence.location!==original.evidence.location||currentEvidence.currency!==original.evidence.currency)throw Error('Restoration not current');
 const now=currentEvidence.snapshot.products?.find(r=>same({productId:r.productId,variantId:r.variantId},p.target));
 if(!now||now.active!==true||Object.entries(p.after).some(([k,v])=>now.values?.[k]!==v)||Object.values(p.before).some(v=>v===null))throw Error('Exact verified post-state required');
 const request={target:copy(p.target),desired:copy(p.before),requestId,expectedVersion:receipt.revision};
 const restored=deriveIntent({tenant,actor,request,evidence:currentEvidence});
 if(!admitted(restored))throw Error('Operational derivation required');
 return {request,executionDigest:hash(restored.execution),originalExecutionDigest:hash(prior.execution),originalReceipt:copy(receipt),approvalRequired:true};
}

// Legacy staging remains byte-compatible. Operational callers must retrieve
// their immutable original from the operational original store before using
// the paired owner derivation; this helper does not admit or issue approvals.
export function deriveCatalogRestoration(input={}){return deriveRestoration(input,deriveCatalogIntentM12,false)}
export function deriveOperationalCatalogRestoration({deriveIntent,...input}={}){
 if(typeof deriveIntent!=='function')throw TypeError('Explicit operational Catalog derivation required');
 return deriveRestoration(input,deriveIntent,true);
}
