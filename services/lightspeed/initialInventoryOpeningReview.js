// Read-only opening-stock rehearsal. Trusted server inputs only; no provider, writer, grant or reservation.
import {fingerprintLightspeedPayload as hash} from './idempotency.js';
export const VERSION='HC-INITIAL-OPENING-REVIEW/0.1';
const exact=(x,ks)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const text=x=>typeof x==='string'&&x.length>0&&x.length<=256&&x.trim()===x&&!/[\u0000-\u001f\u007f]/u.test(x);
const instant=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const need=(v,code)=>{if(!v)throw Object.assign(Error(code),{code});};
const pair=x=>JSON.stringify([x.productId,x.variantId]);
const target=x=>exact(x,['productId','variantId'])&&text(x.productId)&&(x.variantId===null||text(x.variantId));
const decimal=x=>typeof x==='string'&&/^-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,8})?$/.test(x);
const value=x=>{need(decimal(x),'INVALID_STOCK_QUANTITY');const [a,b='']=x.replace(/^-/,'').split('.');return (BigInt(a)*100000000n+BigInt(b.padEnd(8,'0')))*(x.startsWith('-')?-1n:1n);};
const scopeKeys=['tenant','environment','location','sourceRef','revision'];
function admitted(finalized,selected){
 const m=finalized?.manifest;
 need(exact(finalized,['manifest','digest','executable','retryAllowed'])&&finalized.executable===false&&finalized.retryAllowed===false&&digest(finalized.digest)&&m&&text(m.tenant)&&text(m.sessionId)&&text(m.outletId)&&Number.isSafeInteger(m.revision)&&m.revision>0&&m.catalogScope?.tenant===m.tenant&&m.catalogScope.location===m.outletId&&m.catalogScope.environment==='test'&&scopeKeys.every(k=>text(m.catalogScope[k]))&&Array.isArray(m.items),'FINALIZED_MANIFEST_REQUIRED');
 need(Array.isArray(selected)&&selected.length>=1&&selected.length<=3&&selected.every(target)&&new Set(selected.map(pair)).size===selected.length,'REHEARSAL_SELECTION');
 const wanted=new Set(selected.map(pair)),matches=new Map();
 for(const item of m.items){const k=pair(item);if(!wanted.has(k))continue;need(!matches.has(k)&&decimal(item.counted)&&value(item.counted)>0n,'COUNTED_TARGET_REQUIRED');matches.set(k,item.counted);}
 need(matches.size===selected.length,'COUNTED_TARGET_REQUIRED');
 return {m,matches};
}
// Stock evidence is independently admitted by existing Core/Catalog/Inventory authority.
// Never accept a browser response, a guessed provider mapping, or a missing outlet as zero.
function stockFor(m,t,observations,now,maxAgeMs){
 need(Array.isArray(observations),'STOCK_EVIDENCE_REQUIRED');const matches=observations.filter(o=>pair(o?.projection?.data??{})===pair(t));
 need(matches.length===1,'STOCK_EVIDENCE_REQUIRED');const o=matches[0],p=o.projection,d=p.data,s=o.scope;
 need(o.countUnitVerified===true&&o.active===true&&text(o.mappingRef)&&text(o.sourceRevision)&&s&&scopeKeys.every(k=>text(s[k]))&&s.tenant===m.tenant&&s.environment===m.catalogScope.environment&&s.location===m.outletId&&p.verified===true&&p.complete===true&&p.revision===s.revision&&d.outletId===m.outletId&&decimal(d.quantity)&&text(d.unit)&&instant(p.observedAt)&&instant(d.asOf)&&Date.parse(d.asOf)<=Date.parse(p.observedAt)&&Date.parse(p.observedAt)<=now&&now-Date.parse(d.asOf)<=maxAgeMs,'STOCK_EVIDENCE_REQUIRED');
 return {quantity:d.quantity,unit:d.unit,observedAt:p.observedAt,asOf:d.asOf,scope:structuredClone(s),mappingRef:o.mappingRef,sourceRevision:o.sourceRevision};
}
const policy=(now,maxAgeMs)=>need(Number.isSafeInteger(now)&&Number.isSafeInteger(maxAgeMs)&&maxAgeMs>0,'REHEARSAL_POLICY');
// finalized must be the result of existing applicationManifest on independently admitted committed state.
// This module does not authenticate that state or issue a permission. The host must retain the review internally.
export function prepareOpeningStockReview({finalized,selected,observations,now,maxAgeMs}={}){
 policy(now,maxAgeMs);const {m,matches}=admitted(finalized,selected);
 need(Array.isArray(observations)&&observations.length===selected.length,'STOCK_EVIDENCE_REQUIRED');
 const rows=selected.map(t=>{const before=stockFor(m,t,observations,now,maxAgeMs),desired=matches.get(pair(t));return {...t,targetRef:hash([VERSION,m.tenant,m.outletId,m.sessionId,m.revision,finalized.digest,t]),before,desired,changeRequired:value(before.quantity)!==value(desired)};});
 const review={version:VERSION,tenant:m.tenant,outletId:m.outletId,sessionId:m.sessionId,revision:m.revision,manifestDigest:finalized.digest,preparedAt:new Date(now).toISOString(),rows,executable:false,retryAllowed:false};
 return {review,digest:hash(review)};
}
// Compare against a fresh authorized read. A MATCH is quantity agreement, not proof of who wrote it.
// No actual action or automatic restore/retry is ever performed or authorized by this helper.
export function compareOpeningStockReview({artifact,finalized,observations,phase,now,maxAgeMs,recordedAt=null}={}){
 policy(now,maxAgeMs);const r=artifact?.review;
 need(exact(artifact,['review','digest'])&&r?.version===VERSION&&r.executable===false&&r.retryAllowed===false&&digest(artifact.digest)&&hash(r)===artifact.digest&&instant(r.preparedAt)&&Date.parse(r.preparedAt)<=now&&['before','after'].includes(phase),'REVIEW_MISMATCH');
 need(phase==='before'?recordedAt===null:instant(recordedAt)&&Date.parse(recordedAt)>=Date.parse(r.preparedAt)&&Date.parse(recordedAt)<=now,'REVIEW_PHASE');
 const selected=r.rows.map(({productId,variantId})=>({productId,variantId})),{m,matches}=admitted(finalized,selected);
 need(r.tenant===m.tenant&&r.outletId===m.outletId&&r.sessionId===m.sessionId&&r.revision===m.revision&&r.manifestDigest===finalized.digest,'REVIEW_MISMATCH');
 need(Array.isArray(observations)&&observations.length===selected.length,'STOCK_EVIDENCE_REQUIRED');
 const rows=r.rows.map((row,i)=>{const t=selected[i];need(row.targetRef===hash([VERSION,m.tenant,m.outletId,m.sessionId,m.revision,finalized.digest,t])&&row.desired===matches.get(pair(t)),'REVIEW_MISMATCH');const current=stockFor(m,t,observations,now,maxAgeMs),sameMapping=current.mappingRef===row.before.mappingRef&&current.unit===row.before.unit&&['tenant','environment','location','sourceRef'].every(k=>current.scope[k]===row.before.scope[k]);
 const match=phase==='before'?sameMapping&&now-Date.parse(row.before.asOf)<=maxAgeMs&&current.scope.revision===row.before.scope.revision&&current.sourceRevision===row.before.sourceRevision&&value(current.quantity)===value(row.before.quantity):sameMapping&&Date.parse(current.observedAt)>=Date.parse(recordedAt)&&Date.parse(current.asOf)>=Date.parse(recordedAt)&&value(current.quantity)===value(row.desired);
 return {...t,targetRef:row.targetRef,current,desired:row.desired,recordedBefore:row.before.quantity,status:match?'MATCH':'RECONCILE'};});
 return {phase,reviewDigest:artifact.digest,rows,status:rows.every(x=>x.status==='MATCH')?'MATCH':'RECONCILE',executable:false,retryAllowed:false};
}
