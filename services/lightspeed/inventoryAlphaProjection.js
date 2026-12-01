// Inventory-owned test-only admission for Core inventory.read; no provider client or grant issuer.
import {isDeepStrictEqual as equal} from 'node:util';
const keys=['tenant','environment','location','sourceRef','revision'];
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const literal=x=>typeof x==='string'&&x.length<=256&&x.trim().length>0&&!/[\u0000-\u001f\u007f]/u.test(x);
const utc=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const decimal=x=>typeof x==='string'&&/^-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,8})?$/.test(x);
const same=(a,b,ks=keys)=>ks.every(k=>literal(a?.[k])&&a[k]===b?.[k]);
const need=x=>{if(!x)throw Error('INCOMPLETE_INVENTORY_EVIDENCE')};
const copy=structuredClone;
// Pure evidence validation; not an authorization decision. Also used by request-local evidence reader.
export function inventoryObservationFresh(e,original,{clock,maxObservationAgeMs,maxEffectiveAgeMs}){
 const now=clock();return Number.isSafeInteger(now)&&utc(e.expiresAt)&&Date.parse(e.expiresAt)>now&&original.observedAt<=now&&now-original.observedAt<=maxObservationAgeMs&&(e.asOf===null||utc(e.asOf)&&Date.parse(e.asOf)<=original.observedAt&&now-Date.parse(e.asOf)<=maxEffectiveAgeMs);
}
export function projectInventoryObservation({scope,productId,variantId,original,e,clock,maxObservationAgeMs,maxEffectiveAgeMs}){
 const outletId=scope?.location;
 need(same(scope,scope)&&scope.environment==='test'&&id(outletId)&&id(productId)&&(variantId===null||id(variantId)));
 need(original?.status==='OBSERVED'&&original.kind==='inventory'&&same(scope,original.scope,keys.slice(0,-1))&&id(original.providerId)&&Number.isSafeInteger(original.observedAt));
 const observedAt=new Date(original.observedAt).toISOString();
 need(e?.verified===true&&literal(e.evidenceId)&&literal(e.sourceRevision)&&same(scope,e.scope)&&e.productId===productId&&e.variantId===variantId&&e.outletId===outletId&&e.providerId===original.providerId&&id(e.providerOutletId)&&e.observedAt===observedAt&&equal(e.raw,original)&&inventoryObservationFresh(e,original,{clock,maxObservationAgeMs,maxEffectiveAgeMs}));
 // Only the exact Core fixture row shape is supported until actual tenant format is admitted.
 need(e.format==='outlets-v1'&&original.data?.product_id===original.providerId&&Array.isArray(original.data.outlets)&&original.data.outlets.length<=500&&original.data.outlets.every(r=>id(r?.id))&&new Set(original.data.outlets.map(r=>r.id)).size===original.data.outlets.length);
 const row=original.data.outlets.find(r=>r.id===e.providerOutletId);
 let quantity=null,unit=null,asOf=null,complete=false;
 if(e.quantityState==='VERIFIED'){
  need(e.outletCoverage===true&&row&&decimal(e.quantity)&&row.current_inventory_level===e.quantity&&literal(e.unit)&&utc(e.asOf));
  quantity=e.quantity;unit=e.unit;asOf=e.asOf;complete=true;
}else need(e.quantityState==='UNKNOWN'&&e.quantity===null&&e.unit===null&&e.asOf===null&&typeof e.outletCoverage==='boolean');
// No value/cost claims until independently admitted valuation and basis are coordinated.
return {verified:true,revision:scope.revision,complete,observedAt,data:{productId,variantId,outletId,quantity,unit,asOf}};
}
// A current independent evidence reader receives only scope/target/observation identity, not raw rows.
// Explicit max ages are host policy; retrieval time is not the effective inventory timestamp.
export function createInventoryAlphaProjection({mapTarget,readObservation,authorizeProjection,clock=Date.now,maxObservationAgeMs,maxEffectiveAgeMs}={}){
 if([mapTarget,readObservation,authorizeProjection,clock].some(f=>typeof f!=='function')||![maxObservationAgeMs,maxEffectiveAgeMs].every(v=>Number.isSafeInteger(v)&&v>0))throw TypeError('Trusted Inventory callbacks and freshness policy required');
 return async function admit({operation,input,raw,authority}={}){
  try{
   need(operation==='inventory.read'&&id(input?.id)&&(input.variantId===null||id(input.variantId))&&literal(authority?.binding)&&authority.scope?.environment==='test'&&same(authority.scope,authority.scope)&&id(authority.scope.location));
   const scope=Object.fromEntries(keys.map(k=>[k,authority.scope[k]])),bound={binding:authority.binding,scope};
   const original=copy(raw),productId=input.id,variantId=input.variantId,outletId=scope.location;
   need(original?.status==='OBSERVED'&&original.kind==='inventory'&&same(scope,original.scope,keys.slice(0,-1))&&id(original.providerId)&&Number.isSafeInteger(original.observedAt));
   const observedAt=new Date(original.observedAt).toISOString();
   const q={operation,canonicalId:productId,variantId,authority:bound};
   const mapped=async()=>{const m=await mapTarget(copy(q));return m?.verified===true&&m.canonicalId===productId&&m.variantId===variantId&&m.providerId===original.providerId&&m.revision===scope.revision};
   const read=async()=>copy(await readObservation({scope:copy(scope),productId,variantId,outletId,providerId:original.providerId,observedAt}));
   if(!await mapped())return null;
   const e=await read();
   const result=projectInventoryObservation({scope,productId,variantId,original,e,clock,maxObservationAgeMs,maxEffectiveAgeMs});
   if(await authorizeProjection(copy({operation,input:{id:productId,variantId},authority:bound,...result}))!==true)return null;
   if(!await mapped())return null;
   const current=await read();
   if(!equal(e,current)||!inventoryObservationFresh(current,original,{clock,maxObservationAgeMs,maxEffectiveAgeMs}))return null;
   return result;
  }catch{return null}
 };
}
