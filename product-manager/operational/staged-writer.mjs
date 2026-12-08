// Server-only Product Manager adapter to the released sharedWriter.mjs facade.
// Construct per admitted host request, never in the browser. This is not an
// endpoint, staging store, authorization issuer, provider or retry engine.
const key=v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{8,150}$/.test(v);
const exact=(v,ks)=>v&&Object.getPrototypeOf(v)===Object.prototype&&Reflect.ownKeys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k)&&Object.hasOwn(Object.getOwnPropertyDescriptor(v,k),'value'));
const unavailable=()=>({state:'undisclosed',retryAllowed:false});
const unknown=()=>({state:'unknown',retryAllowed:false});
export function createProductManagerStagedWriter({writer,context}={}){
 if(typeof window!=='undefined')throw Error('SERVER_ONLY');
 if(!context||!writer||!['execute','reconcile','bulk','restore'].every(k=>typeof writer[k]==='function'))throw Error('APPROVED_SHARED_WRITER_REQUIRED');
 // Request context belongs exclusively to the existing host. The caller supplies
 // only an already durably staged key, never effect/payload/approval or authority.
 async function invoke(mode,input,keys){
  if(!exact(input,keys)||keys.some(k=>!key(input[k]))||mode==='restore'&&input.requestId===input.originalRequestId)return unavailable();
  try{
   const result=await writer[mode]({context,domain:'catalog',...input});
   // Shared facade is the authority for outcomes. Unknown/disclosure denial are
   // not proof of no effect; never transform them into retryable failures.
   if(!result||result.retryAllowed!==false||!['verified','partial','unknown','undisclosed','conflict','revision_conflict'].includes(result.state)||result.state==='partial'&&mode!=='bulk')return unknown();
   return structuredClone(result);
  }catch{return unknown();}
 }
 return Object.freeze({execute:input=>invoke('execute',input,['requestId']),reconcile:input=>invoke('reconcile',input,['requestId']),bulk:input=>invoke('bulk',input,['batchId']),restore:input=>invoke('restore',input,['requestId','originalRequestId'])});
}

// Successor Core authorizedCatalogWriter.mjs is a per-request invoker. This
// consumer binds the current host request and Security-resolved write token;
// neither is accepted from a client-supplied invocation. Use this form for
// private host composition after Core/Security approve that exact ingress.
export function createProductManagerAuthorizedStagedWriter({invokeAuthorized,request,token}={}){
 if(typeof window!=='undefined')throw Error('SERVER_ONLY');
 if(typeof invokeAuthorized!=='function'||!request||typeof token!=='string'||!token)throw Error('APPROVED_SHARED_WRITER_REQUIRED');
 async function invoke(mode,input,keys){
  if(!exact(input,keys)||keys.some(k=>!key(input[k]))||mode==='restore'&&input.requestId===input.originalRequestId)return unavailable();
  try{
   const invocation={mode,requestId:null,batchId:null,originalRequestId:null,...input};
   const result=await invokeAuthorized({request,token,invocation});
   if(!result||result.retryAllowed!==false||!['verified','partial','unknown','undisclosed','conflict','revision_conflict'].includes(result.state)||result.state==='partial'&&mode!=='bulk')return unknown();
   return structuredClone(result);
  }catch{return unknown();}
 }
 return Object.freeze({execute:input=>invoke('execute',input,['requestId']),reconcile:input=>invoke('reconcile',input,['requestId']),bulk:input=>invoke('bulk',input,['batchId']),restore:input=>invoke('restore',input,['requestId','originalRequestId'])});
}

// HC-TOOL-AUTH/1 createDomainConsumer callback binding. Only the Security-owned
// server closure can supply this opaque capability and request-local facade.
// The existing Core invoker factory must be composed with this exact facade
// and resolver. No token conversion, session cache, new grant, or transport.
export function createProductManagerDomainStagedWriter({session,request,token,resolveTool,buildAuthorizedInvoker}={}){
 if(typeof window!=='undefined')throw Error('SERVER_ONLY');
 if(typeof session?.beginRequest!=='function'||typeof session?.verify!=='function'||!request||typeof request!=='object'||!token||Object.getPrototypeOf(token)!==Object.prototype||!Object.isFrozen(token)||Reflect.ownKeys(token).length!==0||typeof resolveTool!=='function'||resolveTool(request)!=='products'||typeof buildAuthorizedInvoker!=='function')throw Error('APPROVED_DOMAIN_WRITER_REQUIRED');
 // Construction shape is not proof of authority: the canonical Core writer
 // independently checks beginRequest with this same opaque object identity.
 let used=false;
 async function invoke(mode,input,keys){
  if(used||!exact(input,keys)||keys.some(k=>!key(input[k]))||mode==='restore'&&input.requestId===input.originalRequestId)return unavailable();
  used=true;
  try{
   if(resolveTool(request)!=='products')return unavailable();
   const invokeAuthorized=buildAuthorizedInvoker({session,resolveTool});
   if(typeof invokeAuthorized!=='function')return unavailable();
   const invocation={mode,requestId:null,batchId:null,originalRequestId:null,...input};
   const result=await invokeAuthorized({request,token,invocation});
   if(!result||result.retryAllowed!==false||!['verified','partial','unknown','undisclosed','conflict','revision_conflict'].includes(result.state)||result.state==='partial'&&mode!=='bulk')return unknown();
   return structuredClone(result);
  }catch{return unknown();}
 }
 return Object.freeze({execute:input=>invoke('execute',input,['requestId']),reconcile:input=>invoke('reconcile',input,['requestId']),bulk:input=>invoke('bulk',input,['batchId']),restore:input=>invoke('restore',input,['requestId','originalRequestId'])});
}

// Consume the shared immutable-original store only after the host independently
// admits the actual target, standalone mapping, current source and approval.
// Not a browser stage API. Never derive an approval, source proof, or key here.
export function createProductManagerOriginalStageConsumer({originals,context,actor}={}){
 if(typeof window!=='undefined')throw Error('SERVER_ONLY');
 if(typeof originals?.stage!=='function'||!context||!actor)throw Error('APPROVED_ORIGINAL_STAGE_REQUIRED');
 const allowedFields=new Set(['name','sku','retail']);
 return Object.freeze({async stageReviewed(original){
  // The shared store rederives and validates every original M12 effect/approval;
  // this narrow filter prevents accidental use of fields outside the R3 release.
  if(!exact(original,['request','evidence','approval','actor'])||!exact(original.request,['target','desired','requestId','expectedVersion'])||!exact(original.request.target,['productId','variantId'])||original.request.target.variantId!==null||!key(original.request.requestId))return unavailable();
  const d=original.request.desired;
  if(!d||Object.getPrototypeOf(d)!==Object.prototype||!Reflect.ownKeys(d).length||Reflect.ownKeys(d).some(k=>!allowedFields.has(k)||!Object.hasOwn(Object.getOwnPropertyDescriptor(d,k),'value')))return unavailable();
  try{
   const result=await originals.stage({context,actor,original});
   if(result?.state==='verified'&&typeof result.executionDigest==='string'&&/^[0-9a-f]{64}$/.test(result.executionDigest))return {state:'verified',executionDigest:result.executionDigest,retryAllowed:false};
   if(['undisclosed','conflict','unknown'].includes(result?.state))return {state:result.state,retryAllowed:false};
   return unknown();
  }catch{return unknown();}
 }});
}
