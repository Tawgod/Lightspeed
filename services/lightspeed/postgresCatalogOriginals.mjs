// Immutable original-intent port in the existing reviewed M12 ledger. The
// host's Security and Catalog adapters must admit source, actor and approval;
// this module never issues an approval or discovers credentials.
import {fingerprintLightspeedPayload as hash} from './idempotency.js';
import {deriveCatalogIntentM12} from './productCatalogAdapterM12.js';
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const key=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{8,150}$/.test(x);
const literal=x=>typeof x==='string'&&x.length>0&&x.length<=256&&x.trim()===x&&!/[\x00-\x1f\x7f]/.test(x);
const copy=x=>{hash(x);return structuredClone(x)};
export function createPostgresCatalogOriginals(options={}){
 return createOriginals(options,deriveCatalogIntentM12,false);
}
// Operational profile is explicitly selected by the host, using the paired
// Catalog owner derivation. Domain-separate persisted original digest even
// when a name-only raw execution digest matches a legacy fixture command.
export function createOperationalPostgresCatalogOriginals({deriveIntent,...options}={}){
 if(typeof deriveIntent!=='function')throw TypeError('Exact operational Catalog owner derivation required');
 return createOriginals(options,deriveIntent,true);
}
function createOriginals({pool,schema='hc_shared_writer',tenant,authorize,clock=Date.now}={},deriveIntent,operational){
 if(typeof pool?.connect!=='function'||typeof pool?.query!=='function'||!/^[a-z][a-z0-9_]{0,62}$/.test(schema)||!literal(tenant)||typeof authorize!=='function'||typeof clock!=='function')throw TypeError('Reviewed shared ledger and admission required');
 const table=schema+'.catalog_originals',audit=schema+'.audit';
 function check(original,actor,requestId){
  if(!exact(original,['request','evidence','approval','actor'])||!exact(actor,['id','realm','tenant'])||actor.realm!=='employee'||actor.tenant!==tenant||hash(original.actor)!==hash(actor)||!key(requestId)||original.request.requestId!==requestId)throw Error('Original not admitted');
  const d=deriveIntent({tenant,actor,request:original.request,evidence:original.evidence}),a=original.approval;
  if(!exact(a,['reference','executionDigest','reviewerId','expiresAt'])||a.executionDigest!==hash(d.execution)||!literal(a.reference)||!literal(a.reviewerId)||a.reviewerId===actor.id||!Number.isSafeInteger(a.expiresAt))throw Error('Approval not admitted');
  const executionDigest=hash(d.execution);
  if(!operational)return {executionDigest,originalDigest:hash(original)};
  if(!/^[a-f0-9]{64}$/.test(d.sourceDigest??'')||d.facts?.inspectEffects?.length!==1||d.facts.inspectEffects[0].operation!=='catalog.product.result.inspect')throw Error('Operational Catalog profile not admitted');
  const derivationProfile='hc.catalog.operational/1',sourceDigest=d.sourceDigest;
  return {executionDigest,originalDigest:hash([derivationProfile,sourceDigest,original]),derivationProfile,sourceDigest};
 }
 const sameRow=(r,b,actor)=>r?.actor_id===actor.id&&r.execution_digest===b.executionDigest&&r.original_digest===b.originalDigest&&(operational?hash([b.derivationProfile,b.sourceDigest,r.original]):hash(r.original))===b.originalDigest;
 const allow=async q=>{try{return await authorize(q)===true}catch{return false}};
 return Object.freeze({
  async stage({context,actor,original}={}){
   let record,b,q;try{record=copy(original);const requestId=record.request.requestId;b=check(record,actor,requestId);if(record.approval.expiresAt<=clock())return {state:'undisclosed'};q={context,tenant,actor,key:requestId,...b};if(!await allow({...q,stage:'stage',original:copy(record)}))return {state:'undisclosed'}}catch{return {state:'undisclosed'}};
   const c=await pool.connect();try{
    await c.query('BEGIN');
    // No external call while holding the database transaction. The existing
    // M12 engine independently checks current authority and source at execution.
    const p=[tenant,q.key,actor.id,b.executionDigest,b.originalDigest,JSON.stringify(record)];
    const inserted=await c.query('INSERT INTO '+table+'(tenant,key,actor_id,execution_digest,original_digest,original) VALUES($1,$2,$3,$4,$5,$6::jsonb) ON CONFLICT DO NOTHING RETURNING key',p);
    if(inserted.rowCount)await c.query('INSERT INTO '+audit+'(record) VALUES($1::jsonb)',[JSON.stringify({tenant,key:q.key,digest:b.executionDigest,stage:'original-staged',actorId:actor.id})]);
    const r=(await c.query('SELECT * FROM '+table+' WHERE tenant=$1 AND key=$2',[tenant,q.key])).rows[0];
    if(!sameRow(r,b,actor)){await c.query('ROLLBACK');return {state:'conflict'}}
    await c.query('COMMIT');
    return await allow({...q,stage:'disclose'})?{state:'verified',executionDigest:b.executionDigest}: {state:'undisclosed'};
   }catch{await c.query('ROLLBACK').catch(()=>{});return {state:'unknown'}}finally{c.release()}
  },
  async readOriginal({tenant:scope,key:requestId,actor}={}){
   try{
    if(scope!==tenant||!key(requestId)||actor?.tenant!==tenant||!await allow({tenant,actor,key:requestId,stage:'read',...(operational?{derivationProfile:'hc.catalog.operational/1'}:{})}))return null;
    const r=(await pool.query('SELECT * FROM '+table+' WHERE tenant=$1 AND key=$2 AND actor_id=$3',[tenant,requestId,actor.id])).rows[0];
    if(!r)return null;const o=copy(r.original),b=check(o,actor,requestId);
    // Historical expiry is retained; M12 checks current approval on execution.
    if(!sameRow(r,b,actor)||!await allow({tenant,actor,key:requestId,...b,stage:'read-disclose'}))return null;
    return o;
   }catch{return null}
  }
 });
}
