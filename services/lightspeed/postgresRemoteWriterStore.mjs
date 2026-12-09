// Durable implementation of the existing M7/M8 remote store port. No migration on import.
// Verified successor reservation transfer is restricted to the same exact target and
// receipt revision. Unknown/blocked/dispatching commands never release their keys.
import {fingerprintLightspeedPayload as hash} from './idempotency.js';
const literal=x=>typeof x==='string'&&x.length>0&&x.length<=512&&x.trim()===x&&!/[\x00-\x1f\x7f]/.test(x);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const key=x=>literal(x)&&x.length>=8&&x.length<=150;
const exact=(o,ks)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const tuple=k=>JSON.stringify(k);
const conflict=()=>({state:'conflict'});
function parseKeys(keys){
 if(!Array.isArray(keys)||keys.length<1||keys.length>32)throw TypeError('Typed reservations required');
 const targets=keys.filter(k=>Array.isArray(k)&&k[0]==='target'),revisions=keys.filter(k=>Array.isArray(k)&&k[0]==='revision');
 if(targets.length!==1||revisions.length>1)throw TypeError('Exact target required');
 const target=targets[0];
 if(target.length!==3||!literal(target[1])||!(target[2]===null||literal(target[2])))throw TypeError('Invalid target');
 const revision=revisions[0];
 if(revision&&(revision.length!==4||revision[1]!==target[1]||revision[2]!==target[2]||!literal(revision[3])))throw TypeError('Invalid predecessor');
 if(!revision&&target[2]!==null)throw TypeError('Creation variant unsupported');
 if(keys.some(k=>!Array.isArray(k)||!((k===target||k===revision)||(['sku','upc'].includes(k[0])&&k.length===2&&literal(k[1]))||(k[0]==='supplierSku'&&k.length===3&&literal(k[1])&&literal(k[2])))))throw TypeError('Invalid reservation');
 const ids=keys.map(tuple);
 if(new Set(ids).size!==ids.length)throw TypeError('Duplicate reservation');
 return {target:tuple(target),predecessor:revision?.[3]??null,ids:ids.sort()};
}
export function createPostgresRemoteWriterStore({pool,schema='hc_shared_writer'}={}){
 if(typeof pool?.connect!=='function'||typeof pool?.query!=='function'||typeof schema!=='string'||!/^[a-z][a-z0-9_]{0,62}$/.test(schema))throw TypeError('Reviewed PostgreSQL ledger required');
 const t=n=>schema+'.'+n;
 const meta=m=>{if(!literal(m?.tenant)||!key(m.key)||!digest(m.digest)||!digest(m.approvalDigest))throw TypeError('Invalid command metadata');return [m.tenant,m.key,m.digest,m.approvalDigest]};
 const row=r=>r?{state:r.state,digest:r.digest,approvalDigest:r.approval_digest,eventId:r.event_id,receipt:r.receipt}:null;
 const tx=async fn=>{const c=await pool.connect();try{await c.query('BEGIN');const r=await fn(c);await c.query('COMMIT');return r}catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}finally{c.release()}};
 const audit=(c,m,stage,detail={})=>c.query('INSERT INTO '+t('audit')+'(record) VALUES($1::jsonb)',[JSON.stringify({tenant:m.tenant,key:m.key,digest:m.digest,stage,...detail})]);
 const no=()=>Object.assign(Error('Reservation conflict'),{code:'HC_WRITER_CONFLICT'});
 // Only the trusted caller derives the M8 persistence/approval digests from the
 // immutable original; verify the exact locked ledger row atomically with the ack.
 async function recordAck({command,digest:executionDigest,eventId,providerId,planDigest,persistenceDigest,approvalDigest}={},bound){
  if(!literal(command?.tenant)||!key(command.key)||!digest(executionDigest)||!digest(planDigest)||!uuid(eventId)||!uuid(providerId)||hash(command)!==executionDigest||bound&&(!digest(persistenceDigest)||!digest(approvalDigest)))return false;
  const a={executionDigest,eventId,providerId,planDigest};
  return tx(async c=>{
   const params=[command.tenant,command.key,eventId];
   const current=(await c.query('SELECT * FROM '+t('commands')+" WHERE tenant=$1 AND key=$2 AND event_id=$3::uuid AND state IN ('dispatching','unknown') FOR UPDATE",params)).rows[0];
   if(!current||bound&&(current.digest!==persistenceDigest||current.approval_digest!==approvalDigest)||current.target_identity!==tuple(['target',command.target.productId,command.target.variantId])||current.predecessor!==command.predecessor)return false;
   if(current.acknowledgement)return exact(current.acknowledgement,Object.keys(a))&&Object.keys(a).every(k=>current.acknowledgement[k]===a[k]);
   const r=await c.query('UPDATE '+t('commands')+' SET acknowledgement=$4::jsonb WHERE tenant=$1 AND key=$2 AND event_id=$3::uuid',[...params,JSON.stringify(a)]);
   if(r.rowCount!==1)throw Error('Acknowledgement not stored');
   await audit(c,{tenant:command.tenant,key:command.key,digest:current.digest},'acknowledged',{eventId});return true;
  });
 }
 return Object.freeze({
 async reserve(m){
  const params=meta(m),k=parseKeys(m.keys);
  try{return await tx(async c=>{
   const inserted=await c.query('INSERT INTO '+t('commands')+"(tenant,key,digest,approval_digest,target_identity,predecessor,state) VALUES($1,$2,$3,$4,$5,$6,'reserved') ON CONFLICT DO NOTHING RETURNING key",[...params,k.target,k.predecessor]);
   if(!inserted.rowCount){
    const prior=(await c.query('SELECT * FROM '+t('commands')+' WHERE tenant=$1 AND key=$2 FOR UPDATE',params.slice(0,2))).rows[0];
    return prior&&prior.digest===m.digest&&prior.approval_digest===m.approvalDigest&&prior.target_identity===k.target&&prior.predecessor===k.predecessor?row(prior):conflict();
   }
   // Lock the current target reservation first. Every new command claims it,
   // so successors of a target serialize even when identifier sets differ.
   const targetInsert=await c.query('INSERT INTO '+t('reservations')+'(tenant,identity,key) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING key',[m.tenant,k.target,m.key]);
   let successor=false,previousKey=null;
   if(!targetInsert.rowCount){
    const prior=(await c.query('SELECT c.* FROM '+t('reservations')+' r JOIN '+t('commands')+' c ON c.tenant=r.tenant AND c.key=r.key WHERE r.tenant=$1 AND r.identity=$2 FOR UPDATE OF r,c',[m.tenant,k.target])).rows[0];
    if(!prior||prior.target_identity!==k.target||prior.state!=='verified'||!k.predecessor||prior.receipt?.revision!==k.predecessor||prior.receipt?.eventId!==prior.event_id)throw no();
    previousKey=prior.key;successor=true;
   }
   for(const identity of k.ids.filter(x=>x!==k.target)){
    const ins=await c.query('INSERT INTO '+t('reservations')+'(tenant,identity,key) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING key',[m.tenant,identity,m.key]);
    if(ins.rowCount)continue;
    const owner=(await c.query('SELECT c.* FROM '+t('reservations')+' r JOIN '+t('commands')+' c ON c.tenant=r.tenant AND c.key=r.key WHERE r.tenant=$1 AND r.identity=$2 FOR UPDATE OF r,c',[m.tenant,identity])).rows[0];
    if(!successor||!owner||owner.state!=='verified'||owner.target_identity!==k.target)throw no();
    const changed=await c.query('UPDATE '+t('reservations')+' SET key=$4 WHERE tenant=$1 AND identity=$2 AND key=$3',[m.tenant,identity,owner.key,m.key]);
    if(changed.rowCount!==1)throw no();
   }
   if(successor){const changed=await c.query('UPDATE '+t('reservations')+' SET key=$4 WHERE tenant=$1 AND identity=$2 AND key=$3',[m.tenant,k.target,previousKey,m.key]);if(changed.rowCount!==1)throw no()}
   await audit(c,m,'reserved',successor?{verifiedPredecessorKey:previousKey}:{});return {state:'claimed'};
  })}catch(e){if(['HC_WRITER_CONFLICT','23505','40P01','40001'].includes(e.code))return conflict();throw e}
 },
 async beginDispatch(m){
  const params=meta(m);if(!uuid(m.eventId))throw TypeError('Invalid dispatch event');
  return tx(async c=>{const r=await c.query('UPDATE '+t('commands')+" SET state='dispatching',event_id=$5::uuid WHERE tenant=$1 AND key=$2 AND digest=$3 AND approval_digest=$4 AND state='reserved'",[...params,m.eventId]);if(r.rowCount!==1)throw Error('Dispatch not reserved');await audit(c,m,'requested',{eventId:m.eventId})});
 },
 async lookup(m){return row((await pool.query('SELECT * FROM '+t('commands')+' WHERE tenant=$1 AND key=$2 AND digest=$3 AND approval_digest=$4',meta(m))).rows[0])},
 async mark(m){
  const params=meta(m);if(!['blocked','unknown','verified'].includes(m.state))throw TypeError('Invalid transition');
  return tx(async c=>{
   const current=(await c.query('SELECT * FROM '+t('commands')+' WHERE tenant=$1 AND key=$2 AND digest=$3 AND approval_digest=$4 FOR UPDATE',params)).rows[0];
   if(!current||!(m.state==='blocked'?current.state==='reserved':['dispatching','unknown'].includes(current.state)))throw Error('Transition not admitted');
   if(m.state==='verified'&&(!exact(m.receipt,['eventId','revision'])||!uuid(m.receipt.eventId)||m.receipt.eventId!==current.event_id||!literal(m.receipt.revision)||m.receipt.revision===current.predecessor))throw Error('Verified receipt not admitted');
   const r=await c.query('UPDATE '+t('commands')+' SET state=$5,receipt=$6::jsonb WHERE tenant=$1 AND key=$2 AND digest=$3 AND approval_digest=$4',[...params,m.state,JSON.stringify(m.state==='verified'?m.receipt:null)]);
   if(r.rowCount!==1)throw Error('Transition not confirmed');await audit(c,m,m.state);
  });
 },
 appendAudit:m=>{meta(m);if(!literal(m.stage))throw TypeError('Invalid audit stage');return audit(pool,m,m.stage)},
 // Legacy fixture acknowledgement retained for accepted isolated regression.
 // Actual authorized Catalog writer uses the bound methods exclusively.
 async recordAcknowledgement(q={}){return recordAck(q,false)},
 async recordBoundAcknowledgement(q={}){return recordAck(q,true)},
 async readBoundAcknowledgement({command,digest:executionDigest,eventId,persistenceDigest,approvalDigest}={}){
  if(!literal(command?.tenant)||!key(command.key)||!digest(executionDigest)||!digest(persistenceDigest)||!digest(approvalDigest)||!uuid(eventId)||hash(command)!==executionDigest)return null;
  const r=(await pool.query('SELECT acknowledgement,target_identity,predecessor FROM '+t('commands')+" WHERE tenant=$1 AND key=$2 AND event_id=$3::uuid AND digest=$4 AND approval_digest=$5 AND state IN ('dispatching','unknown')",[command.tenant,command.key,eventId,persistenceDigest,approvalDigest])).rows[0];
  if(!r||r.target_identity!==tuple(['target',command.target.productId,command.target.variantId])||r.predecessor!==command.predecessor)return null;
  const a=r.acknowledgement;
  if(a===null)return {state:'absent'};
  return exact(a,['executionDigest','eventId','providerId','planDigest'])&&a.executionDigest===executionDigest&&a.eventId===eventId&&uuid(a.providerId)&&digest(a.planDigest)?{state:'acknowledged',acknowledgement:{...a}}:null;
 },
 async readAcknowledgement({command,digest:executionDigest,eventId}={}){
  if(!literal(command?.tenant)||!key(command.key)||!digest(executionDigest)||!uuid(eventId)||hash(command)!==executionDigest)return null;
  const r=(await pool.query('SELECT acknowledgement,target_identity,predecessor FROM '+t('commands')+' WHERE tenant=$1 AND key=$2 AND event_id=$3::uuid',[command.tenant,command.key,eventId])).rows[0];
  const a=r?.acknowledgement;return a&&r.target_identity===tuple(['target',command.target.productId,command.target.variantId])&&r.predecessor===command.predecessor&&a.executionDigest===executionDigest&&a.eventId===eventId?{...a}:null;
 }
 });
}
