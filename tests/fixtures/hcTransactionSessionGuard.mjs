// R3/R4 isolated bridge for existing M8 decide callbacks. Never issues a grant.
// The independently admitted intent and existing decision evaluator remain mandatory.
import {isDeepStrictEqual as equal} from 'node:util';
import {selectHcToolPolicySnapshot} from '../../services/security/hcToolPolicySnapshot.mjs';
const plain=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
const exact=(x,ks)=>plain(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const label=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(x);
const stages=['admission','claim','lock','precommit','dispatch','replay','readback','projection','inspection'];
const actorKeys=['realm','id','tenant','environment','jobId','jobRevision','delegationId','audience'];
const effectKeys=['operation','tenant','environment','location','resourceType','resourceId','field','revision','relationships','quantity','amount','currency','purpose','audience'];
const requestKeys=['version','requestId','correlationId','stage','actor','evidenceRef','executionDigest','executionEffects','accessEffects','approvalId','policyVersion'];
const denied=()=>({allowed:false,reason:'session-or-scope'});
const productKinds=['create','update','bulk','restore'];
const fields={name:null,sku:'catalog.product.identity.modify',upc:'catalog.product.identity.modify',categoryId:null,cost:'catalog.product.cost.modify',retail:'catalog.product.price.modify',msrp:'catalog.product.price.modify'};
// Candidate registry names are those in M12 and SO's published January mapping.
// Unknown fields or modes stay held; no supplier-link, stock or service fallback.
function operations(intent){
 const es=intent.executionEffects,ops=new Set(es.map(e=>e.operation));
 if(productKinds.includes(intent.kind)){
  const base='catalog.product.'+(intent.kind==='create'?'create':'update');
  if(!es.every(e=>e.resourceType==='product'&&Object.hasOwn(fields,e.field)&&Array.isArray(e.relationships)&&(intent.kind==='create'?e.revision===null&&!e.relationships.some(r=>r?.type==='variant'):label(e.revision))))return null;
  for(const e of es){
   const need=[base,base+'.approve',base+'.execute',...(fields[e.field]?[fields[e.field]]:[])];
   if(!need.includes(e.operation))return null;
   const same=es.filter(x=>equal({...x,operation:null},{...e,operation:null}));
   if(!need.every(op=>same.some(x=>x.operation===op)))return null;
  }
  if(intent.kind==='bulk'){
   if(!exact(intent.batch,['batchId','digest'])||!label(intent.batch.batchId)||!/^[a-f0-9]{64}$/.test(intent.batch.digest))return null;
   ops.add('catalog.product.bulk.edit');
  }else if(intent.batch!==null)return null;
  if(intent.kind==='restore'&&!label(intent.restoreReference))return null;
  if(intent.kind!=='restore'&&intent.restoreReference!==null)return null;
 }else{
  const op={countCreate:'inventory.count.session.create',countObserve:'inventory.count.observe',countCorrect:'inventory.count.correct',countClose:'inventory.count.session.close',stockApply:'inventory.count.finalize'}[intent.kind];
  if(!op||intent.restoreReference!==null||intent.batch!==null||!es.every(e=>e.operation===op))return null;
  if(intent.kind==='stockApply'&&!es.every(e=>e.resourceType==='product'&&e.field==='quantity'&&e.quantity!==null&&e.revision!==null))return null;
 }
 return [...ops];
}
export async function bindHcTransactionSessionGuard({enabled=false,environment,session,request,token,resolveTool,readReviewedIntent,verifyIntent,decide}={}){
 if(enabled!==true||environment!=='test'||typeof session?.beginRequest!=='function'||![resolveTool,readReviewedIntent,verifyIntent,decide].every(f=>typeof f==='function'))return null;
 try{
  const lease=await session.beginRequest(request,token);if(lease.status!=='AUTHENTICATED'||typeof lease.checkCurrent!=='function')return null;
  const tool=await resolveTool(request),chosen=selectHcToolPolicySnapshot(lease.permissionSnapshot,tool);if(chosen.status!=='SELECTED')return null;
  const selected=chosen.snapshot,actor=lease.employee.id,scope=structuredClone(lease.scope);
  const intent=structuredClone(await readReviewedIntent({employeeId:actor,scope,tool}));
  if(!exact(intent,['kind','batch','restoreReference','evidenceRef','executionDigest','approvalId','executionEffects','readEffects','inspectEffects'])||!label(intent.evidenceRef)||!label(intent.approvalId)||!(/^[a-f0-9]{64}$/).test(intent.executionDigest))return null;
  const all=[intent.executionEffects,intent.readEffects,intent.inspectEffects];
  if(!all.every(a=>Array.isArray(a)&&a.length>0&&a.length<=500&&a.every(e=>exact(e,effectKeys)&&e.tenant===scope.tenant&&e.environment==='test'&&label(e.operation)&&label(e.location)&&label(e.resourceType)&&label(e.resourceId)&&label(e.field))))return null;
  if((productKinds.includes(intent.kind)?'products':'count')!==tool)return null;
  const required=operations(intent);if(!required||![...required,...intent.readEffects.map(e=>e.operation),...intent.inspectEffects.map(e=>e.operation)].every(op=>selected.operations.includes(op)))return null;
  const current=async()=>await resolveTool(request)===tool&&await lease.checkCurrent()==='CURRENT';
  if(!await current())return null;
  let correlation=null;
  return Object.freeze({async decide(q){
   try{
    const input=structuredClone(q);
    if(!exact(input,requestKeys)||input.version!=='HC-AUTHZ/0.1.0'||!stages.includes(input.stage)||!label(input.requestId)||!label(input.correlationId)||!exact(input.actor,actorKeys)||input.actor.realm!=='employee'||input.actor.id!==actor||input.actor.tenant!==scope.tenant||input.actor.environment!=='test'||[input.actor.jobId,input.actor.jobRevision,input.actor.delegationId,input.actor.audience].some(x=>x!==null)||input.policyVersion!==selected.revision||input.evidenceRef!==intent.evidenceRef||input.executionDigest!==intent.executionDigest||input.approvalId!==intent.approvalId||!equal(input.executionEffects,intent.executionEffects))return denied();
    const access=input.stage==='projection'?intent.readEffects:input.stage==='inspection'?intent.inspectEffects:[];
    if(!equal(input.accessEffects,access)||!access.every(e=>selected.operations.includes(e.operation))||correlation!==null&&correlation!==input.correlationId)return denied();
    if(!await current()||await verifyIntent({intent:structuredClone(intent),stage:input.stage,selected:structuredClone(selected),employeeId:actor,scope:structuredClone(scope)})!==true||!await current())return denied();
    correlation=input.correlationId;
    const response=await decide(input,structuredClone(selected));
    return await current()?response:denied(); // Existing M8 validates the delegated response binding.
   }catch{return denied();}
  }});
 }catch{return null;}
}
