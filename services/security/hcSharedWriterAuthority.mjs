// Server-only Security adapter for the existing shared writer and HC-AUTHZ/0.1.0.
// No policy issuer, role store, vendor access, HTTP route or fixture fallback.
import {createHash} from 'node:crypto';
import {isDeepStrictEqual as equal} from 'node:util';
import {selectHcToolPolicySnapshot} from './hcToolPolicySnapshot.mjs';
const exact=(v,ks)=>v!==null&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const label=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(x)&&x!=='unknown';
const key=x=>label(x)&&x.length>=8;
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const clone=structuredClone;
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const actorKeys=['realm','id','tenant','environment','jobId','jobRevision','delegationId','audience'];
const effectKeys=['operation','tenant','environment','location','resourceType','resourceId','field','revision','relationships','quantity','amount','currency','purpose','audience'];
const requestKeys=['version','requestId','correlationId','stage','actor','evidenceRef','executionDigest','executionEffects','accessEffects','approvalId','policyVersion'];
const stages=['admission','claim','lock','precommit','dispatch','replay','readback','projection','inspection'];
const canonical=e=>Object.fromEntries(effectKeys.map(k=>[k,k==='relationships'?e[k].map(r=>({type:r.type,id:r.id})).sort((a,b)=>JSON.stringify(a)<JSON.stringify(b)?-1:JSON.stringify(a)>JSON.stringify(b)?1:0):e[k]]));
const sorted=es=>es.map(canonical).sort((a,b)=>JSON.stringify(a)<JSON.stringify(b)?-1:JSON.stringify(a)>JSON.stringify(b)?1:0);
const actorCanonical=a=>Object.fromEntries(actorKeys.map(k=>[k,a[k]]));
const binding=q=>sha([q.version,q.requestId,q.correlationId,q.stage,actorCanonical(q.actor),q.evidenceRef,q.executionDigest,sorted(q.executionEffects),sorted(q.accessEffects),q.approvalId,q.policyVersion]);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
const decimal=x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,11})(\.[0-9]{0,5}[1-9])?$/.test(x);
const denied=()=>({allowed:false,reason:'session-or-scope'});
const VERSION='HC-AUTHZ/0.1.0';
// Wire compatibility only. Authority comes exclusively from bound decide below.
export const hcSharedWriterDecisionContract=Object.freeze({VERSION,executionScopeDigest:q=>sha([actorCanonical(q.actor),q.executionDigest,sorted(q.executionEffects)]),validateOfflineAllow(q,r,{now,currentPolicyVersion}={}){try{return exact(r,['version','requestId','correlationId','stage','decisionBinding','executionDigest','actor','policyVersion','issuedAt','expiresAt','allowed'])&&r.allowed===true&&r.version===VERSION&&r.requestId===q.requestId&&r.correlationId===q.correlationId&&r.stage===q.stage&&r.executionDigest===q.executionDigest&&r.decisionBinding===binding(q)&&equal(r.actor,q.actor)&&r.policyVersion===q.policyVersion&&r.policyVersion===currentPolicyVersion&&Number.isSafeInteger(now)&&Number.isSafeInteger(r.issuedAt)&&Number.isSafeInteger(r.expiresAt)&&r.issuedAt<=now&&now<r.expiresAt;}catch{return false;}}});
const fieldOperation={name:null,sku:'catalog.product.identity.modify',retail:'catalog.product.price.modify'};
const inspectOp='catalog.product.result.inspect';
const effectOk=(e,tenant)=>exact(e,effectKeys)&&e.tenant===tenant&&e.environment==='test'&&['operation','location','resourceId','field'].every(k=>label(e[k]))&&e.resourceType==='product'&&(e.revision===null||label(e.revision))&&Array.isArray(e.relationships)&&e.relationships.length===0&&e.quantity===null&&e.purpose===null&&e.audience===null&&(e.amount===null?e.currency===null:decimal(e.amount)&&typeof e.currency==='string'&&/^[A-Z]{3}$/.test(e.currency));
const uniqueEffects=es=>Array.isArray(es)&&es.length>0&&es.length<=50&&new Set(es.map(e=>JSON.stringify(canonical(e)))).size===es.length;
function validIntent(i,id,actor){
 if(!exact(i,['requestId','usage','batchId','originalRequestId','actor','evidenceRef','executionDigest','approval','executionEffects','readEffects','inspectEffects'])||i.requestId!==id||!['individual','bulk','restore'].includes(i.usage)||!equal(i.actor,actor)||!label(i.evidenceRef)||!digest(i.executionDigest)||!exact(i.approval,['reference','executionDigest','reviewerId','expiresAt'])||!label(i.approval.reference)||i.approval.executionDigest!==i.executionDigest||!label(i.approval.reviewerId)||i.approval.reviewerId===actor.id||!Number.isSafeInteger(i.approval.expiresAt))return false;
 if(i.usage==='bulk'?(!key(i.batchId)||i.originalRequestId!==null):i.usage==='restore'?(i.batchId!==null||!key(i.originalRequestId)||id===i.originalRequestId):(i.batchId!==null||i.originalRequestId!==null))return false;
 const all=[i.executionEffects,i.readEffects,i.inspectEffects];if(!all.every(a=>Array.isArray(a)&&a.every(e=>effectOk(e,actor.tenant))&&uniqueEffects(a)))return false;
 const first=i.executionEffects[0],sameTarget=e=>['location','resourceId','revision'].every(k=>e[k]===first[k]);
 if(!all.flat().every(sameTarget)||i.usage==='restore'&&first.revision===null)return false;
 const base='catalog.product.'+(first.revision===null?'create':'update');
 if(first.revision===null&&!['name','sku'].every(field=>i.executionEffects.some(e=>e.field===field)))return false;
 for(const e of i.executionEffects){if(!Object.hasOwn(fieldOperation,e.field)||(e.field==='retail'?e.amount===null:e.amount!==null))return false;const required=[base,base+'.approve',base+'.execute',...(fieldOperation[e.field]?[fieldOperation[e.field]]:[])];if(!required.includes(e.operation)||!required.every(op=>i.executionEffects.some(x=>equal({...e,operation:op},x))))return false;}
 return i.readEffects.every(e=>e.operation==='catalog.product.read'&&['eventId','revision'].includes(e.field)&&e.amount===null)&&i.inspectEffects.every(e=>e.operation===inspectOp&&e.field==='receipt'&&e.amount===null);
}
// All dependency callbacks are constructor-owned, not supplied by the tool or browser.
// readIntent reads immutable, independently staged M12 facts; verifyEvidence proves
// current source, original approval, admission and stage-specific causal evidence.
// readGrant resolves the existing selected tool policy and returns exact query plus
// revision, allowed:true, restricted:false. No grant is inferred from labels.
export async function bindHcSharedWriterAuthority({enabled=false,environment,session,request,token,invocation,resolveTool,fingerprint,readIntent,readBatch,readRestoration,verifyEvidence,readGrant,clock=Date.now}={}){
 if(enabled!==true||environment!=='test'||typeof session?.beginRequest!=='function'||![resolveTool,fingerprint,readIntent,verifyEvidence,readGrant,clock].every(f=>typeof f==='function'))return null;
 try{
  const call=clone(invocation);if(!exact(call,['mode','requestId','batchId','originalRequestId'])||!['execute','bulk','restore','reconcile'].includes(call.mode))return null;
  if(call.mode==='bulk'?(!key(call.batchId)||call.requestId!==null||call.originalRequestId!==null):(!key(call.requestId)||call.batchId!==null||(call.mode==='restore'?(!key(call.originalRequestId)||call.originalRequestId===call.requestId):call.originalRequestId!==null)))return null;
  const lease=await session.beginRequest(request,token);if(lease.status!=='AUTHENTICATED'||lease.scope?.environment!=='test')return null;
  const tool=await resolveTool(request);if(tool!=='products')return null;
  const selected=selectHcToolPolicySnapshot(lease.permissionSnapshot,tool);if(selected.status!=='SELECTED')return null;
  const policy=selected.snapshot,actor={realm:'employee',id:lease.employee.id,tenant:lease.scope.tenant,environment:'test',jobId:null,jobRevision:null,delegationId:null,audience:null},scope=clone(lease.scope);
  const context=Object.freeze({});const intents=new Map(),correlations=new Map();let batch=null,restoration=null,outerAdmitted=false;const admitted=new Set(),decisions=new Map(),dispatched=new Map();
  const current=async()=>await resolveTool(request)===tool&&await lease.checkCurrent()==='CURRENT';
  const grant=async q=>{const g=await readGrant(clone(q),clone(policy));return exact(g,[...Object.keys(q),'revision','allowed','restricted'])&&Object.keys(q).every(k=>equal(q[k],g[k]))&&g.revision===policy.revision&&g.allowed===true&&g.restricted===false;};
  const query=(i,stage,mode,effect)=>({actor:clone(actor),scope:clone(scope),tool,mode,stage,requestId:i.requestId,executionDigest:i.executionDigest,approvalId:i.approval.reference,batchId:i.batchId,originalRequestId:i.originalRequestId,batchDigest:batch?fingerprint(batch):null,restorationProofDigest:restoration?fingerprint(restoration):null,effect:clone(effect)});
  const original=async id=>clone(await readIntent({actor:clone(actor),scope:clone(scope),tool,requestId:id}));
  const readBatchCurrent=async()=>clone(await readBatch({actor:clone(actor),scope:clone(scope),tool,batchId:call.batchId}));
  // Core's restoration reader must independently authorize the original receipt,
  // before lookup and before proof disclosure. It cannot infer that right from
  // the new update's permission. No execution grant is issued for the original.
  const readRestoreCurrent=async()=>{
   const i=intents.get(call.requestId),prior=await original(call.originalRequestId);
   if(!i||!validIntent(prior,call.originalRequestId,actor)||prior.executionEffects[0].revision===null||!await current())return null;
   const receiptEffects=[...prior.readEffects,...prior.inspectEffects];
   if(receiptEffects.some(e=>!policy.operations.includes(e.operation)))return null;
   let before=false,disclosed=false;
   const authorizeInspection=async q=>{try{
    const base=['context','domain','requestId','originalRequestId','actor','stage'];
    if(!exact(q,q?.stage==='disclose'?[...base,'originalDigest','restorationDigest']:base)||q.context!==context||q.domain!=='catalog'||q.requestId!==i.requestId||q.originalRequestId!==prior.requestId||!equal(q.actor,{realm:'employee',id:actor.id,tenant:actor.tenant})||!['before','disclose'].includes(q.stage)||q.stage==='disclose'&&(!before||q.originalDigest!==prior.executionDigest||q.restorationDigest!==i.executionDigest)||!await current()||!equal(prior,await original(prior.requestId)))return false;
    const proof={actor:clone(actor),scope:clone(scope),tool,mode:'restore-inspect',stage:q.stage,intent:clone(prior),restorationIntent:clone(i)};
    if(await verifyEvidence(clone(proof))!==true)return false;
    for(const effect of [null,...receiptEffects])if(!await grant({actor:clone(actor),scope:clone(scope),tool,mode:'restore-inspect',stage:q.stage,requestId:prior.requestId,executionDigest:prior.executionDigest,approvalId:prior.approval.reference,restorationRequestId:i.requestId,restorationExecutionDigest:i.executionDigest,effect:clone(effect)}))return false;
    if(!await current()||!equal(prior,await original(prior.requestId))||await verifyEvidence(clone(proof))!==true||!await current())return false;
    if(q.stage==='before')before=true;else disclosed=true;return true;
   }catch{return false;}};
   const result=clone(await readRestoration({context,actor:clone(actor),scope:clone(scope),tool,domain:'catalog',requestId:i.requestId,originalRequestId:prior.requestId,authorizeInspection,resolveActor:async ctx=>ctx===context&&await current()?{realm:'employee',id:actor.id,tenant:actor.tenant}:null}));
   return before&&disclosed&&result?.originalDigest===prior.executionDigest&&result?.restorationDigest===i.executionDigest&&await current()?result:null;
  };
  if(call.mode==='bulk'){
   if(typeof readBatch!=='function')return null;batch=await readBatchCurrent();if(!exact(batch,['batchId','domain','requestIds'])||batch.batchId!==call.batchId||batch.domain!=='catalog'||!Array.isArray(batch.requestIds)||batch.requestIds.length<1||batch.requestIds.length>20||!batch.requestIds.every(key)||new Set(batch.requestIds).size!==batch.requestIds.length||!policy.operations.includes('catalog.product.bulk.edit'))return null;
  }
  for(const id of batch?.requestIds??[call.requestId]){const i=await original(id);if(!validIntent(i,id,actor)||call.mode!=='reconcile'&&i.usage!==({execute:'individual',bulk:'bulk',restore:'restore'}[call.mode])||call.mode==='bulk'&&i.batchId!==call.batchId||call.mode==='restore'&&i.originalRequestId!==call.originalRequestId||[...i.executionEffects,...i.readEffects,...i.inspectEffects].some(e=>!policy.operations.includes(e.operation))||[...intents.values()].some(x=>x.executionDigest===i.executionDigest))return null;intents.set(id,i);}
  if(call.mode==='restore'){
   if(typeof readRestoration!=='function')return null;restoration=await readRestoreCurrent();const i=intents.get(call.requestId);if(!exact(restoration,['verified','domain','requestId','originalRequestId','originalDigest','restorationDigest'])||restoration.verified!==true||restoration.domain!=='catalog'||restoration.requestId!==i.requestId||restoration.originalRequestId!==i.originalRequestId||!digest(restoration.originalDigest)||restoration.restorationDigest!==i.executionDigest)return null;
  }
  const manifestCurrent=async()=>!batch&&!restoration||batch&&equal(batch,await readBatchCurrent())||restoration&&equal(restoration,await readRestoreCurrent());
  const check=async(i,stage,mode,effects)=>{
   if(!await current()||!await manifestCurrent()||!equal(i,await original(i.requestId))||i.approval.expiresAt<=clock())return false;
   if(await verifyEvidence({actor:clone(actor),scope:clone(scope),tool,mode,stage,intent:clone(i),batch:clone(batch),restoration:clone(restoration)})!==true)return false;
   // Distinct mode permission is required even if underlying update is allowed.
   if(!await grant(query(i,stage,mode,null)))return false;
   for(const e of effects)if(!policy.operations.includes(e.operation)||!await grant(query(i,stage,mode,e)))return false;
   return !!await manifestCurrent()&&equal(i,await original(i.requestId))&&await verifyEvidence({actor:clone(actor),scope:clone(scope),tool,mode,stage,intent:clone(i),batch:clone(batch),restoration:clone(restoration)})===true&&await current()&&i.approval.expiresAt>clock();
  };
  const all=i=>[...i.executionEffects,...i.readEffects,...i.inspectEffects];
  const safe=fn=>async q=>{try{return await fn(q);}catch{return false;}};
  const authorize=safe(async q=>{
   if(q?.context!==context||q.domain!=='catalog')return false;
   if(q.mode==='bulk'){
    if(!batch||!exact(q,['context','domain','mode','batchId','digest','requestIds','stage'])||q.batchId!==batch.batchId||q.digest!==fingerprint(batch)||!equal(q.requestIds,batch.requestIds)||!['before','dispatch','disclose'].includes(q.stage))return false;
    for(const i of intents.values())if(!await check(i,q.stage,'bulk',all(i)))return false;if(q.stage==='before')outerAdmitted=true;return outerAdmitted;
   }
   const i=intents.get(q.requestId);if(!i||!['before','disclose'].includes(q.stage))return false;
   if(q.mode==='restore'){const ok=!!restoration&&exact(q,['context','domain','mode','requestId','originalRequestId','digest','stage'])&&q.originalRequestId===restoration.originalRequestId&&q.digest===fingerprint(restoration)&&await check(i,q.stage,'restore',all(i));if(ok&&q.stage==='before')outerAdmitted=true;return ok&&outerAdmitted;}
   if(!exact(q,['context','domain','mode','requestId','stage'])||q.mode!==(call.mode==='reconcile'?'reconcile':'execute'))return false;
   if((batch||restoration)&&!outerAdmitted)return false;const ok=await check(i,q.stage,call.mode,all(i));if(ok&&q.stage==='before')admitted.add(i.requestId);return ok&&admitted.has(i.requestId);
  });
  const decide=async q=>{try{
   const input=clone(q),i=[...intents.values()].find(v=>v.executionDigest===input.executionDigest);
   if(!i||!admitted.has(i.requestId)||!exact(input,requestKeys)||input.version!==VERSION||!stages.includes(input.stage)||!label(input.requestId)||!label(input.correlationId)||!equal(input.actor,actor)||input.policyVersion!==policy.revision||input.evidenceRef!==i.evidenceRef||input.approvalId!==i.approval.reference||!equal(input.executionEffects,i.executionEffects)||correlations.has(i.requestId)&&correlations.get(i.requestId)!==input.correlationId||call.mode==='reconcile'&&!['replay','readback','inspection','projection'].includes(input.stage))return denied();
   const access=input.stage==='projection'?i.readEffects:input.stage==='inspection'?i.inspectEffects:[];if(!equal(input.accessEffects,access)||!await check(i,input.stage,call.mode,[...i.executionEffects,...access]))return denied();
   correlations.set(i.requestId,input.correlationId);decisions.set(i.requestId,input.stage);const issuedAt=clock();if(!Number.isSafeInteger(issuedAt)||issuedAt>=i.approval.expiresAt)return denied();
   return {version:VERSION,requestId:input.requestId,correlationId:input.correlationId,stage:input.stage,decisionBinding:binding(input),executionDigest:i.executionDigest,actor:clone(actor),policyVersion:policy.revision,issuedAt,expiresAt:Math.min(issuedAt+100,i.approval.expiresAt),allowed:true};
  }catch{return denied();}};
  const confirm=(mode)=>safe(async q=>{const i=intents.get(q?.command?.key);if(!i||!uuid(q.eventId)||q.digest!==i.executionDigest||fingerprint(q.command)!==i.executionDigest||!correlations.has(i.requestId)||decisions.get(i.requestId)!==mode||mode==='dispatch'&&(call.mode==='reconcile'||!digest(q.planDigest)||dispatched.has(i.requestId))||mode==='inspection'&&dispatched.has(i.requestId)&&dispatched.get(i.requestId)!==q.eventId)return false;
   if(!await check(i,mode,call.mode,mode==='dispatch'?i.executionEffects:i.inspectEffects)||await verifyEvidence({actor:clone(actor),scope:clone(scope),tool,mode:call.mode,stage:mode+'-vendor',intent:clone(i),vendor:clone(q),batch:clone(batch),restoration:clone(restoration)})!==true||!await manifestCurrent()||!equal(i,await original(i.requestId))||!await current())return false;
   if(mode==='dispatch'){if(dispatched.has(i.requestId))return false;dispatched.set(i.requestId,q.eventId);}return true;});
  if(!await current())return null;
  return Object.freeze({context,authorize,decide,security:hcSharedWriterDecisionContract,readPolicyVersion:async tenant=>tenant===actor.tenant&&await current()?policy.revision:null,resolveActor:async ctx=>ctx===context&&await current()?{realm:'employee',id:actor.id,tenant:actor.tenant}:null,readBatch:async q=>q?.context===context&&batch&&q.domain==='catalog'&&q.batchId===batch.batchId&&await manifestCurrent()?clone(batch):null,readRestoration:async q=>q?.context===context&&restoration&&q.domain==='catalog'&&q.requestId===restoration.requestId&&q.originalRequestId===restoration.originalRequestId&&await manifestCurrent()?clone(restoration):null,confirmDispatch:confirm('dispatch'),confirmInspection:confirm('inspection')});
 }catch{return null;}
}
