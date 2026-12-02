// Inventory-owned stage-key bridge. Existing Core writer and journal retain all authority and persistence.
import {fingerprintLightspeedPayload as hash} from './idempotency.js';
const exact=(v,keys)=>v&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const key=v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{8,150}$/.test(v);
const id=v=>typeof v==='string'&&v.length>0&&v.length<=512&&v.trim()===v&&!/[\u0000-\u001f\u007f]/u.test(v);
const outcome=state=>Object.freeze({state,retryAllowed:false});
// readStagedCount is an authorized, immutable server-owned lookup, not a staging API.
// The journal must independently resolve the actor, original, exact effects and current scope.
export function createInitialInventoryWriterRegistration({enabled=false,environment='test',tenant,readStagedCount,journal}={}){
 if(environment!=='test'||typeof enabled!=='boolean')throw TypeError('Isolated count registration only');
 if(!enabled)return Object.freeze({run:async()=>outcome('undisclosed')});
 if(!id(tenant)||typeof readStagedCount!=='function'||typeof journal?.run!=='function')throw TypeError('Trusted staged lookup and existing journal required');
 return Object.freeze({async run(input){
  if(!exact(input,['context','request'])||!exact(input.request,['requestId'])||!key(input.request.requestId))return outcome('undisclosed');
  const {context,request:{requestId}}=input;let request;
  try{
   const raw=await readStagedCount({context,requestId});hash(raw);
   const s=structuredClone(raw),r=s?.request,c=r?.command;
   if(!exact(s,['tenant','environment','requestId','request','requestDigest'])||s.tenant!==tenant||s.environment!=='test'||s.requestId!==requestId||!exact(r,['sessionId','outletId','command'])||!id(r.sessionId)||!id(r.outletId)||!exact(c,['requestId','type','data'])||c.requestId!==requestId||!['create','add','import','correct','finalize'].includes(c.type)||!c.data||Object.getPrototypeOf(c.data)!==Object.prototype||s.requestDigest!==hash(r))return outcome('undisclosed');
   request=r;
  }catch{return outcome('undisclosed')}
  // After delegation, exceptions cannot prove rollback. No retry or inspection via run.
  try{return await journal.run({context,request});}catch{return outcome('unknown')}
 }});
}
