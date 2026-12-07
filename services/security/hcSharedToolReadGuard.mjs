// Common owner-side request guard. Reuse the durable Security request lease
// and canonical tool-policy selector; no new session, grant, token or policy.
// Intended for local server composition only: NEVER serialize a lease, token,
// policy snapshot, or positive decision into a browser/service credential.
import {selectHcToolPolicySnapshot} from './hcToolPolicySnapshot.mjs';
import {isDeepStrictEqual as equal} from 'node:util';
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const label=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(x);
const tools=new Set(['products','scanner','count','orders','preorders','receiving','gw-preorders','ordering','rewards','split','downloads','timeclock','schedule','pto','pay-history','admin','employees','permissions','attendance','payroll','settings','system']);
const denied=status=>Object.freeze({status});
const currentStatus=s=>s==='CURRENT'?null:s==='NOT_VERIFIED'?'SESSION_REQUIRED':'UNAVAILABLE';
// An owner chooses each literal route/operation at startup. Input decoding and
// exact domain resource/field/effect policy are mandatory, independent ports.
// This helper authorizes READS only. Existing shared writer remains required
// for mutations, including approvals, audit, idempotency and readback.
export function createHcSharedToolReadGuard({routes,session,resolveRequest,now=Date.now,maxResultBytes=262144}={}){
 if(!Array.isArray(routes)||routes.length>200||typeof session?.beginRequest!=='function'||typeof resolveRequest!=='function'||typeof now!=='function'||!Number.isInteger(maxResultBytes)||maxResultBytes<1||maxResultBytes>524288)throw TypeError('Reviewed shared tool guard required');
 const registry=new Map();
 for(const route of routes){
  if(!exact(route,['id','tool','operation','decode','authorize','read','project'])||!label(route.id)||!tools.has(route.tool)||!label(route.operation)||![route.decode,route.authorize,route.read,route.project].every(f=>typeof f==='function')||registry.has(route.id))throw TypeError('Exact owner read route required');
  registry.set(route.id,Object.freeze({...route}));
 }
 // A trusted server router constructs the request binding; the browser may
 // never choose tool/operation independently of the registered route.
 async function handle(request,routeId,input){
  const route=registry.get(routeId);if(!route)return denied('DENIED');
  try{
   const bound=await resolveRequest(request);
   if(!exact(bound,['routeId','token','deadline'])||bound.routeId!==routeId||typeof bound.token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(bound.token)||!Number.isSafeInteger(bound.deadline)||now()>=bound.deadline)return denied('SESSION_REQUIRED');
   const decoded=route.decode(structuredClone(input));if(decoded===null||decoded===undefined)return denied('INVALID_INPUT');
   const target=structuredClone(decoded);
   const lease=await session.beginRequest(request,bound.token);
   if(lease?.status!=='AUTHENTICATED')return denied(lease?.status==='NOT_VERIFIED'?'SESSION_REQUIRED':'UNAVAILABLE');
   if(!label(lease.employee?.id)||lease.employee.active!==true||typeof lease.checkCurrent!=='function'||typeof lease.completeActivity!=='function')return denied('UNAVAILABLE');
   const selected=selectHcToolPolicySnapshot(lease.permissionSnapshot,route.tool);
   if(selected.status!=='SELECTED')return denied(selected.status);
   if(!selected.snapshot.operations.includes(route.operation))return denied('DENIED');
   const ctx=Object.freeze({tool:route.tool,operation:route.operation,employeeId:lease.employee.id,scope:structuredClone(lease.scope),revision:selected.snapshot.revision,target:structuredClone(target)});
   const decision=async()=>route.authorize(structuredClone(ctx),structuredClone(selected.snapshot));
   const g=structuredClone(await decision());
   if(g==null)return denied('UNAVAILABLE');
   if(!exact(g,['context','allowed','scope'])||!equal(g.context,ctx)||g.allowed!==true||!g.scope||Object.getPrototypeOf(g.scope)!==Object.prototype)return denied('DENIED');
   const fence=async()=>{if(now()>=bound.deadline)return 'UNAVAILABLE';const status=currentStatus(await lease.checkCurrent());return now()>=bound.deadline?'UNAVAILABLE':status};
   let failed=await fence();if(failed)return denied(failed);
   const raw=await route.read(structuredClone(ctx),structuredClone(g.scope));
   // Domain owner supplies a bounded, validated projection. No fallback to
   // raw provider data; no fields selected by a browser permission claim.
   const projected=await route.project(structuredClone(ctx),structuredClone(g.scope),raw);
   if(projected===null||projected===undefined)return denied('DENIED');
   const data=structuredClone(projected),encoded=JSON.stringify(data);
   if(typeof encoded!=='string'||Buffer.byteLength(encoded)>maxResultBytes)return denied('UNAVAILABLE');
   // The same bound policy revision/resource decision must still be valid;
   // the owner evaluator must independently check any domain-source fence.
   const final=await decision();if(!equal(final,g))return denied('DENIED');
   failed=await fence();if(failed)return denied(failed);
   if(await lease.completeActivity()!==true||now()>=bound.deadline)return denied('UNAVAILABLE');
   return {status:'AUTHORIZED',data:JSON.parse(encoded)};
  }catch{return denied('UNAVAILABLE')}
 }
 return Object.freeze({handle,routeIds:Object.freeze([...registry.keys()])});
}

// Existing domain authorities (Core product read, Inventory, shared writer)
// can consume the same request-bound session without seeing its raw bearer.
// The opaque argument is only meaningful to this closure, not serializable
// transport. No policy/effect decisions or positive grants are manufactured.
export function bindHcToolDomainSession({session,request,token,tool,deadline,now=Date.now}={}){
 if(!tools.has(tool)||typeof session?.beginRequest!=='function'||!request||typeof request!=='object'||typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token)||!Number.isSafeInteger(deadline)||deadline<=now())throw Error('REVIEWED_TOOL_REQUEST_REQUIRED');
 const opaque=Object.freeze({});let closed=false,opening=null;
 const live=()=>!closed&&now()<deadline;
 const unavailable=()=>({status:'UNAVAILABLE'});
 const facade=Object.freeze({
  verify:async()=>unavailable(), // never fall back to a weaker nonlease mode
  async beginRequest(req,credential){
   if(req!==request||credential!==opaque||!live())return unavailable();
   if(!opening)opening=(async()=>{
    try{
     const lease=await session.beginRequest(request,token);
     if(!live()||lease?.status!=='AUTHENTICATED')return live()?lease:unavailable();
     const selected=selectHcToolPolicySnapshot(lease.permissionSnapshot,tool);
     if(selected.status!=='SELECTED')return selected.status==='DENIED'?{status:'NOT_VERIFIED'}:unavailable();
     if(typeof lease.checkCurrent!=='function'||typeof lease.completeActivity!=='function')return unavailable();
     return Object.freeze({...lease,checkCurrent:async()=>{if(!live())return 'UNAVAILABLE';const r=await lease.checkCurrent();return live()?r:'UNAVAILABLE'},completeActivity:async()=>live()&&await lease.completeActivity()===true&&live()})
    }catch{return unavailable()}
   })();
   const v=await opening;return live()?v:unavailable()
  }
 });
 return Object.freeze({session:facade,request,token:opaque,resolveTool:req=>req===request&&live()?tool:null,close(){closed=true;token=null}});
}
