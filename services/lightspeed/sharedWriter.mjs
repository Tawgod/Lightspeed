// Shared server-only write entrypoint. No raw path, provider token, policy issuer,
// transaction store, or automatic retry. Domain adapters own exact effect derivation.
import {fingerprintLightspeedPayload as hash} from './idempotency.js';
const domains=new Set(['catalog','inventory','customerSales','purchasing','settings','timeclock']);
const key=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{8,150}$/.test(x);
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const snapshot=x=>{hash(x);return structuredClone(x)};
const outcome=state=>({state,retryAllowed:false});
const known=new Set(['verified','undisclosed','unknown','conflict','revision_conflict']);
const sanitize=r=>known.has(r?.state)&&r.retryAllowed===false?(r.state==='verified'&&Object.hasOwn(r,'result')?{...outcome('verified'),result:snapshot(r.result)}:outcome(r.state)):outcome('unknown');
// Each registration is constructed by the trusted host from an existing domain
// adapter, never from a tool request. authorize is an admission/visibility port,
// not a replacement for the adapter's exact execution, read and inspection grants.
export function createSharedWriter({enabled=false,environment='test',adapters,authorize,readBatch,readRestoration,maxBatch=20}={}){
 if(environment!=='test'||typeof enabled!=='boolean')throw TypeError('Isolated development writer only');
 if(!enabled)return Object.freeze({execute:async()=>outcome('undisclosed'),reconcile:async()=>outcome('undisclosed'),bulk:async()=>outcome('undisclosed'),restore:async()=>outcome('undisclosed')});
 if(!adapters||Object.getPrototypeOf(adapters)!==Object.prototype||typeof authorize!=='function'||!Number.isSafeInteger(maxBatch)||maxBatch<1||maxBatch>50)throw TypeError('Explicit domain adapters and authority required');
 const registry=new Map();
 for(const [domain,a] of Object.entries(adapters)){if(!domains.has(domain)||typeof a?.run!=='function')throw TypeError('Invalid writer registration');registry.set(domain,Object.freeze({run:a.run.bind(a),reconcile:typeof a.reconcile==='function'?a.reconcile.bind(a):null}));}
 const allow=async q=>{try{return await authorize(q)===true}catch{return false}};
 async function invoke(mode,{context,domain,requestId}={}){
  if(!key(requestId)||!registry.has(domain))return outcome('undisclosed');
  const adapter=registry.get(domain),fn=mode==='reconcile'?adapter.reconcile:adapter.run;
  if(!fn||!await allow({context,domain,mode,requestId,stage:'before'}))return outcome('undisclosed');
  let result;try{result=sanitize(await fn({context,request:{requestId}}))}catch{return outcome('unknown')}
  return await allow({context,domain,mode,requestId,stage:'disclose'})?result:outcome('undisclosed');
 }
 async function batch({context,domain,batchId}={}){
  if(!key(batchId)||!registry.has(domain)||typeof readBatch!=='function')return outcome('undisclosed');
  let b;try{b=snapshot(await readBatch({context,domain,batchId}));}catch{return outcome('undisclosed')}
  if(!exact(b,['batchId','domain','requestIds'])||b.batchId!==batchId||b.domain!==domain||!Array.isArray(b.requestIds)||!b.requestIds.length||b.requestIds.length>maxBatch||!b.requestIds.every(key)||new Set(b.requestIds).size!==b.requestIds.length)return outcome('undisclosed');
  const digest=hash(b),guard=async stage=>{try{return hash(await readBatch({context,domain,batchId}))===digest&&await allow({context,domain,mode:'bulk',batchId,digest,requestIds:[...b.requestIds],stage})}catch{return false}};
  if(!await guard('before'))return outcome('undisclosed');
  const items=[];
  // Preflight the exact staged set; every individual adapter still enforces current
  // target/field/revision/approval. Sequential, NOT a distributed atomic bulk.
  for(const requestId of b.requestIds)if(!await allow({context,domain,mode:'execute',requestId,stage:'before'}))return outcome('undisclosed');
  for(const requestId of b.requestIds){
   if(!await guard('dispatch'))break;
   const r=await invoke('execute',{context,domain,requestId});items.push({requestId,...r});
   if(r.state!=='verified')break;
  }
  if(!await guard('disclose'))return outcome('undisclosed');
  return {...outcome(items.length===b.requestIds.length&&items.every(r=>r.state==='verified')?'verified':'partial'),items,notAttempted:b.requestIds.slice(items.length)};
 }
 async function restore({context,domain,requestId,originalRequestId}={}){
  if(!key(requestId)||!key(originalRequestId)||requestId===originalRequestId||!registry.has(domain)||typeof readRestoration!=='function')return outcome('undisclosed');
  let proof;try{proof=snapshot(await readRestoration({context,domain,requestId,originalRequestId}))}catch{return outcome('undisclosed')}
  if(!exact(proof,['verified','domain','requestId','originalRequestId','originalDigest','restorationDigest'])||proof.verified!==true||proof.domain!==domain||proof.requestId!==requestId||proof.originalRequestId!==originalRequestId||![proof.originalDigest,proof.restorationDigest].every(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)))return outcome('undisclosed');
  // Host must independently admit original committed before-state + fresh revision
  // and bind the new immutable staged M12 intent. No inversion from browser input.
  const digest=hash(proof);
  if(!await allow({context,domain,mode:'restore',requestId,originalRequestId,digest,stage:'before'}))return outcome('undisclosed');
  try{if(hash(await readRestoration({context,domain,requestId,originalRequestId}))!==digest)return outcome('undisclosed')}catch{return outcome('undisclosed')}
  const result=await invoke('execute',{context,domain,requestId});
  return await allow({context,domain,mode:'restore',requestId,originalRequestId,digest,stage:'disclose'})?result:outcome('undisclosed');
 }
 const safeInvoke=(mode,input)=>exact(input,['context','domain','requestId'])?invoke(mode,input):Promise.resolve(outcome('undisclosed'));
 return Object.freeze({execute:input=>safeInvoke('execute',input),reconcile:input=>safeInvoke('reconcile',input),bulk:input=>exact(input,['context','domain','batchId'])?batch(input):Promise.resolve(outcome('undisclosed')),restore:input=>exact(input,['context','domain','requestId','originalRequestId'])?restore(input):Promise.resolve(outcome('undisclosed'))});
}
