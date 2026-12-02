// Catalog domain proof for Core's existing sharedWriter.restore. No writer,
// reservation release, approval issuance, client input or automatic compensation.
import {fingerprintLightspeedPayload as hash} from './idempotency.js';
const id=x=>typeof x==='string'&&x.length>0&&x.length<=256&&x.trim()===x&&!/[\x00-\x1f\x7f]/u.test(x);
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const same=(a,b)=>hash(a)===hash(b);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const allowed=new Set(['name','sku','retail']);
const valid=(k,v)=>k==='retail'?typeof v==='string'&&/^(0|[1-9]\d{0,9})(\.\d{1,6})?$/.test(v):id(v);
function inspect(d){
 const c=d?.execution,p=d?.proposal?.plan,r=d?.request;
 if(c?.version!=='core.remote.v7'||c.environment!=='test'||!id(c.tenant)||!id(c.key)||!id(c.predecessor)||!id(c.target?.productId)||c.target.variantId!==null||!exact(c.target,['productId','variantId'])||c.actor?.tenant!==c.tenant||c.actor?.realm!=='employee'||!id(c.actor?.id)||d?.proposal?.state!=='review_required'||d.proposal.executable!==false||!p||p.effect!=='update'||d.proposal.fingerprint!==hash(p)||!digest(d.sourceDigest)||p.requestId!==c.key||p.version!==c.predecessor||!same(p.target,c.target)||!same(p.after,c.values)||r?.requestId!==c.key||r.expectedVersion!==p.version||!same(r.target,c.target)||!same(r.desired,p.after))return null;
 const fields=Object.keys(p.after).sort();
 if(!fields.length||!fields.every(k=>allowed.has(k)&&valid(k,p.after[k])&&valid(k,p.before?.[k])&&p.before[k]!==p.after[k])||!exact(p.before,fields)||!same([...p.changedFields].sort(),fields)||!Array.isArray(c.effects)||!c.effects.length)return null;
 const locations=[...new Set(c.effects.map(e=>e.location))];if(locations.length!==1||!id(locations[0]))return null;
 let currency=null;
 if(fields.includes('retail')){
  const currencies=[...new Set(d.facts.executionEffects.filter(e=>e.field==='retail').map(e=>e.currency))];
  if(currencies.length!==1||typeof currencies[0]!=='string'||!/^[A-Z]{3}$/.test(currencies[0]))return null;currency=currencies[0];
 }
 return {c,p,fields,location:locations[0],currency,digest:hash(c)};
}
function approvalOK(a,c){return exact(a,['reference','executionDigest','reviewerId','expiresAt'])&&id(a.reference)&&a.executionDigest===c.digest&&id(a.reviewerId)&&a.reviewerId!==c.c.actor.id&&Number.isSafeInteger(a.expiresAt);}
// All arguments are server-owned: existing deriveCatalogIntentM12 results from
// immutable original/new staged records and an independent fresh derivation;
// committed is the exact durable original M7 store row (not a public response).
// A valid proof is only a staging/relationship check; existing M12 still checks
// new current approval/authority and the store must support safe succession.
export function deriveCatalogRestorationProofM12({original,originalApproval,committed,restoration,restorationApproval,fresh}={}){
 try{
  const a=inspect(original),b=inspect(restoration),f=inspect(fresh);if(!a||!b||!f||!approvalOK(originalApproval,a)||!approvalOK(restorationApproval,b))return null;
  const receipt=committed?.receipt;
  if(committed?.state!=='verified'||committed.tenant!==a.c.tenant||committed.key!==a.c.key||committed.digest!==a.digest||committed.approvalDigest!==hash(originalApproval)||!exact(receipt,['eventId','revision'])||!id(receipt.eventId)||committed.eventId!==receipt.eventId||!id(receipt.revision)||receipt.revision===a.c.predecessor)return null;
  if(b.c.tenant!==a.c.tenant||b.c.key===a.c.key||!same(b.c.target,a.c.target)||b.c.predecessor!==receipt.revision||b.location!==a.location||b.currency!==a.currency||!same(b.fields,a.fields)||!same(b.p.before,a.p.after)||!same(b.p.after,a.p.before))return null;
  if(f.digest!==b.digest||fresh.sourceDigest!==restoration.sourceDigest||!same(fresh.facts,restoration.facts)||!same(f.p,b.p))return null;
  return Object.freeze({verified:true,domain:'catalog',requestId:b.c.key,originalRequestId:a.c.key,originalDigest:a.digest,restorationDigest:b.digest});
 }catch{return null}
}

// Bridge the existing compact M7 lookup result to the Catalog relationship proof.
// Trusted host supplies the same M12 derivation/original/fresh readers used by
// the writer. No new persistence, policy, approval, reservation or effect.
export function createCatalogRestorationReaderM12({tenant,resolveActor,readOriginal,readFresh,deriveIntent,store,clock=Date.now}={}){
 if(!id(tenant)||![resolveActor,readOriginal,readFresh,deriveIntent,store?.lookup,clock].every(f=>typeof f==='function'))throw TypeError('Existing trusted M12 readers required');
 const copy=x=>{hash(x);return structuredClone(x)};
 const key=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{8,150}$/.test(x);
 return async function readRestoration({context,domain,requestId,originalRequestId}={}){
  try{
   if(domain!=='catalog'||!key(requestId)||!key(originalRequestId)||requestId===originalRequestId)return null;
   const actor=copy(await resolveActor(context));
   if(!exact(actor,['id','realm','tenant'])||!id(actor.id)||actor.realm!=='employee'||actor.tenant!==tenant)return null;
   const load=async key=>{
    const r=copy(await readOriginal({tenant,key,actor:copy(actor)}));
    if(!exact(r,['request','evidence','approval','actor'])||!same(r.actor,actor)||r.request?.requestId!==key)throw Error('Original intent mismatch');
    return {r,d:copy(await deriveIntent({tenant,actor:copy(actor),request:copy(r.request),evidence:copy(r.evidence)}))};
   };
   const a=await load(originalRequestId),b=await load(requestId);
   const ai=inspect(a.d),bi=inspect(b.d),now=clock();
   if(!ai||!bi||!Number.isSafeInteger(now)||!approvalOK(a.r.approval,ai)||!approvalOK(b.r.approval,bi)||b.r.approval.expiresAt<=now)return null;
   const meta={tenant,key:originalRequestId,digest:hash(a.d.execution),approvalDigest:hash(a.r.approval)};
   const receipt=async()=>{
    const row=copy(await store.lookup(copy(meta)));
    if(!exact(row,['state','digest','approvalDigest','eventId','receipt'])||row.state!=='verified'||row.digest!==meta.digest||row.approvalDigest!==meta.approvalDigest)return null;
    return {...row,tenant:meta.tenant,key:meta.key};
   };
   const committed=await receipt();if(!committed)return null;
   const fresh=copy(await deriveIntent({tenant,actor:copy(actor),request:copy(b.r.request),evidence:copy(await readFresh({tenant,key:requestId,target:copy(b.d.execution.target),actor:copy(actor)}))}));
   const proof=deriveCatalogRestorationProofM12({original:a.d,originalApproval:a.r.approval,committed,restoration:b.d,restorationApproval:b.r.approval,fresh});
   if(!proof||!same(a,await load(originalRequestId))||!same(b,await load(requestId))||!same(committed,await receipt())||!same(actor,await resolveActor(context)) )return null;
   const after=clock();if(!Number.isSafeInteger(after)||after<now||b.r.approval.expiresAt<=after)return null;
   return proof;
  }catch{return null}
 };
}
