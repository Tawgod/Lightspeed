// Owner-local candidate for the existing PIN session engine. No new credential,
// policy, limiter or storage authority. Only invoked by the authenticated Web
// authority dispatcher; the Web receiver must already have verified the signed
// gateway proof, reserved its durable nonce and admitted the exact device.
// Scope/deadline are trusted Web assertions, not browser input. Recheck device,
// link and deadline independently on each engine context check.
import {createHash} from 'node:crypto';
import {AsyncLocalStorage} from 'node:async_hooks';
import {createHcInstoreSession} from './hcInstoreSession.mjs';
import {createHcExistingPinIdentity} from './hcExistingPinIdentity.mjs';
import {createHcSharedToolReadGuard,bindHcToolDomainSession} from './hcSharedToolReadGuard.mjs';
const atom=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const denied=()=>({status:'NOT_VERIFIED'}),unavailable=()=>({status:'UNAVAILABLE'});
export function createHcOwnerLocalPinSession({tenant,audience,authority,resolveLoginBucket,authenticatePin,now=Date.now,withIdentityRequest=fn=>fn(),alphaCatalog}={}){
 if(!atom(tenant)||!atom(audience)||![resolveLoginBucket,authenticatePin,now,withIdentityRequest,authority?.isCurrent,authority?.verifyCaller,authority?.legacyIdentity?.authorize,authority?.admitLogin].every(f=>typeof f==='function'))throw Error('PIN_OWNER_UNAVAILABLE');
 const requests=new WeakMap();
 const context=async req=>{
  const x=requests.get(req);if(!x||now()>=x.deadline||await authority.isCurrent()!==true||!await resolveLoginBucket(x.scope)||now()>=x.deadline)return null;
  return structuredClone(x.scope);
 };
 const identity=createHcExistingPinIdentity({enabled:true,requireGeneration:true,verifyCaller:authority.verifyCaller,legacyIdentity:{reserveAndVerifyPin:authenticatePin,authorize:authority.legacyIdentity.authorize}});
 const attempts=new AsyncLocalStorage();
 const store=Object.freeze({...authority.store,async insert(record){const a=attempts.getStore();if(!a||now()>=a.deadline)return false;a.record=structuredClone(record);return authority.store.insert(record)}});
 const session=createHcInstoreSession({enabled:true,pinOnly:true,identity,store,continuousSession:authority.continuousSession,verifyContext:context,admitLogin:authority.admitLogin,now,requestMaxMs:5000});
 async function invoke(operation,scope,deadline,input){
  const t=now();
  if(!exact(scope,['tenant','environment','audience','site','device','generation'])||scope.tenant!==tenant||scope.environment!=='test'||scope.audience!==audience||![scope.site,scope.device,scope.generation].every(atom)||!Number.isSafeInteger(deadline)||deadline<=t||deadline>t+10000)return unavailable();
  if(operation==='login'?!exact(input,['pin'])||typeof input.pin!=='string'||!/^\d{4}$/.test(input.pin):!['verify','logout'].includes(operation)||!exact(input,['token'])||typeof input.token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(input.token))return denied();
  const req=Object.freeze({});requests.set(req,{scope:structuredClone(scope),deadline});
  try{
   if(!await context(req))return denied();
   const attempt={deadline,record:null};let result;
   try{result=await withIdentityRequest(()=>attempts.run(attempt,()=>session[operation](req,operation==='login'?input:input.token)))}catch{result=unavailable()}
   const deliverable=now()<deadline&&!!await context(req);
   // On failed/expired login, clean up the exact newly generated durable row,
   // including a possibly committed insert whose acknowledgement was lost.
   // Never revoke a row whose key and immutable identity do not match.
   if(operation==='login'&&attempt.record&&(!deliverable||result?.status!=='AUTHENTICATED')){
    try{const expected=attempt.record,actual=await authority.store.get(expected.key);if(actual){
     if(actual.key!==expected.key||actual.employeeId!==expected.employeeId||actual.createdAt!==expected.createdAt||actual.expiresAt!==expected.expiresAt||!Object.keys(expected.scope).every(k=>actual.scope?.[k]===expected.scope[k])||await authority.store.revoke(expected.key)!==true)throw Error('CLEANUP');
    }}catch{console.error('HC_PIN_OWNER_LOCAL_CLEANUP_UNCONFIRMED');return unavailable()}
   }
   return deliverable?result:unavailable();
  }catch{return unavailable()}finally{requests.delete(req)}
 }
 const cookie=t=>'__Secure-hc-session='+t+'; Path=/HobbyCorner/; Secure; HttpOnly; SameSite=Strict'+(t?'':'; Max-Age=0');
 const reply=(status,code,session,cookieValue='')=>({status,body:JSON.stringify({status:code,...(session?{session}:{})}),cookie:cookieValue});
 const safe=r=>r?.status==='AUTHENTICATED'&&typeof r.employee?.id==='string'&&r.employee.active===true&&Number.isSafeInteger(r.expiresAt)&&Number.isSafeInteger(r.idleUntil)&&Array.isArray(r.permissions?.tools)?{employeeId:r.employee.id,expiresAt:r.expiresAt,idleUntil:r.idleUntil,tools:[...new Set([...r.permissions.tools,...(alphaCatalog?.grant.visibleTools(r.employee.id,r.permissions)??[])])]}:null;
 const tokenOk=t=>typeof t==='string'&&/^[A-Za-z0-9_-]{43}$/.test(t);
 async function browser({scope,deadline,method,path,body,cookie:rawCookie}={}){
  const routes={'/HobbyCorner/private/session':'GET','/HobbyCorner/private/session/login':'POST','/HobbyCorner/private/session/logout':'POST'};
  if(!Object.hasOwn(routes,path)||routes[path]!==method||typeof body!=='string'||typeof rawCookie!=='string'||(rawCookie!==''&&!/^__Secure-hc-session=[A-Za-z0-9_-]{43}$/.test(rawCookie)))return reply(400,'INVALID_INPUT');
  const token=rawCookie.slice('__Secure-hc-session='.length);
  if(!await resolveLoginBucket(scope)||now()>=deadline||await authority.isCurrent()!==true)return reply(403,'DENIED');
  if(path.endsWith('/login')){
   let input;try{input=JSON.parse(body);if(JSON.stringify(input)!==body||!exact(input,['pin'])||typeof input.pin!=='string'||!/^\d{4}$/.test(input.pin))throw Error()}catch{return reply(400,'INVALID_INPUT')}
   if(token){const before=await invoke('verify',scope,deadline,{token});if(before.status==='AUTHENTICATED')return reply(409,'ALREADY_SIGNED_IN');if(before.status==='UNAVAILABLE')return reply(503,'UNAVAILABLE')}
   const r=await invoke('login',scope,deadline,input);
   if(r.status==='RATE_LIMITED')return reply(429,'RATE_LIMITED');if(r.status==='NOT_VERIFIED')return reply(401,'NOT_VERIFIED');if(!safe(r)||!tokenOk(r.token))return reply(503,'UNAVAILABLE');
   // Existing engine has already independently verified current durable
   // record, employee generation, policy revision and device on insertion.
   // Preserve the browser handler's final independent session readback.
   const checked=await invoke('verify',scope,deadline,{token:r.token}),session=safe(checked);
   if(!session||session.employeeId!==r.employee.id||now()>=deadline){await authority.store.revoke(createHash('sha256').update(r.token).digest('hex'));return reply(503,'UNAVAILABLE')}
   return reply(200,'AUTHENTICATED',session,cookie(r.token));
  }
  if(body!=='')return reply(400,'INVALID_INPUT');
  if(path.endsWith('/logout')){
   if(!token)return reply(200,'LOGGED_OUT',null,cookie(''));
   const r=await invoke('logout',scope,deadline,{token});return ['LOGGED_OUT','NOT_VERIFIED'].includes(r.status)?reply(200,'LOGGED_OUT',null,cookie('')):reply(503,'UNAVAILABLE',null,cookie(''));
  }
  if(!token)return reply(401,'SESSION_REQUIRED');
  const r=await invoke('verify',scope,deadline,{token}),session=safe(r);
  return r.status==='NOT_VERIFIED'?reply(401,'SESSION_REQUIRED',null,cookie('')):session?reply(200,'AUTHENTICATED',session):reply(503,'UNAVAILABLE');
 }
 // Owner-local read composition ONLY. No bearer lease is exported or routed
 // through the PIN dispatcher. The caller must be the reviewed authenticated
 // transport/router that independently admitted the exact tool request.
 function createReadConsumer(routes){
  const bindings=new WeakMap();
  const guard=createHcSharedToolReadGuard({routes,session,resolveRequest:req=>bindings.get(req),now});
  return Object.freeze({async execute({scope,deadline,token,routeId,input}={}){
   const t=now();
   if(!exact(scope,['tenant','environment','audience','site','device','generation'])||scope.tenant!==tenant||scope.environment!=='test'||scope.audience!==audience||![scope.site,scope.device,scope.generation].every(atom)||!Number.isSafeInteger(deadline)||deadline<=t||deadline>t+7000||typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))return unavailable();
   const req=Object.freeze({});requests.set(req,{scope:structuredClone(scope),deadline});bindings.set(req,{routeId,token,deadline});
   try{return await withIdentityRequest(()=>guard.handle(req,routeId,input))}finally{bindings.delete(req);requests.delete(req)}
  }});
 }
 // Existing domain read/writer authorities retain their full operation,
 // resource and effect checks. Static route registration is owner-local;
 // callers cannot serialize a domain lease or choose a different tool.
 function createDomainConsumer(routes){
  if(!Array.isArray(routes)||routes.length>200)throw Error('REVIEWED_DOMAIN_ROUTES_REQUIRED');
  const registry=new Map();
  for(const r of routes){if(!exact(r,['id','tool','run'])||!atom(r.id)||!atom(r.tool)||typeof r.run!=='function'||registry.has(r.id))throw Error('REVIEWED_DOMAIN_ROUTE_REQUIRED');registry.set(r.id,Object.freeze({...r}))}
  return Object.freeze({async execute({scope,deadline,token,routeId,input}={}){
   const t=now(),route=registry.get(routeId);
   if(!route)return {status:'DENIED'};
   if(!exact(scope,['tenant','environment','audience','site','device','generation'])||scope.tenant!==tenant||scope.environment!=='test'||scope.audience!==audience||![scope.site,scope.device,scope.generation].every(atom)||!Number.isSafeInteger(deadline)||deadline<=t||deadline>t+7000||typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))return unavailable();
   const req=Object.freeze({});requests.set(req,{scope:structuredClone(scope),deadline});let bound;
   try{
    bound=bindHcToolDomainSession({session,request:req,token,tool:route.tool,deadline,now});
    // This is a local closure, not a new remotely callable authorization
    // operation. Only the existing domain authority may authorize execution.
    const lease=await bound.session.beginRequest(req,bound.token);
    if(lease?.status!=='AUTHENTICATED')return lease??unavailable();
    return await route.run({session:bound.session,request:req,token:bound.token,resolveTool:bound.resolveTool,input:structuredClone(input)});
   }catch{return unavailable()}finally{bound?.close();requests.delete(req)}
  }});
 }
 // Temporary Alpha reader: actual durable session and employee identity,
 // explicit replaceable grant, bounded vendor read, currentness after I/O.
 // No lease, token or credentials sent to Core.
 async function executeAlphaCatalog({scope,deadline,token,tool,operation,input}={}){
  const t=now();
  if(!alphaCatalog||typeof alphaCatalog.grant?.allow!=='function'||typeof alphaCatalog.client?.read!=='function'||!exact(scope,['tenant','environment','audience','site','device','generation'])||scope.tenant!==tenant||scope.environment!=='test'||scope.audience!==audience||![scope.site,scope.device,scope.generation].every(atom)||!Number.isSafeInteger(deadline)||deadline<=t||deadline>t+7000||typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))return unavailable();
  const req=Object.freeze({});requests.set(req,{scope:structuredClone(scope),deadline});
  try{
   const lease=await withIdentityRequest(()=>session.beginRequest(req,token));
   if(lease?.status!=='AUTHENTICATED')return lease??unavailable();
   const grant=()=>alphaCatalog.grant.allow({employeeId:lease.employee?.id,permissions:lease.permissionSnapshot,tool,operation,input})===true;
   if(!grant())return {status:'DENIED'};
   if(now()>=deadline)return unavailable();
   const data=await alphaCatalog.client.read({operation,input:structuredClone(input)});
   if(now()>=deadline||!grant())return unavailable();
   const current=await withIdentityRequest(async()=>await lease.checkCurrent()==='CURRENT'&&await lease.completeActivity()===true);
   if(!current||now()>=deadline||!grant())return unavailable();
   return {status:'AUTHORIZED',data};
  }catch{return unavailable()}finally{requests.delete(req)}
 }
 // Same current durable employee lease; the actor is never supplied by a
 // browser. The separate scoped Core writer records an uncertain effect even
 // if the browser or its session expires before disclosure.
 async function executeAlphaWrite({scope,deadline,token,tool,operation,requestId,input}={}){
  const t=now();
  if(!alphaCatalog||typeof alphaCatalog.grant?.allowWrite!=='function'||typeof alphaCatalog.writer?.execute!=='function'||!exact(scope,['tenant','environment','audience','site','device','generation'])||scope.tenant!==tenant||scope.environment!=='test'||scope.audience!==audience||![scope.site,scope.device,scope.generation].every(atom)||!Number.isSafeInteger(deadline)||deadline<=t||deadline>t+7000||typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))return unavailable();
  const req=Object.freeze({});requests.set(req,{scope:structuredClone(scope),deadline});
  try{
   const lease=await withIdentityRequest(()=>session.beginRequest(req,token));if(lease?.status!=='AUTHENTICATED')return lease??unavailable();
   const grant=()=>alphaCatalog.grant.allowWrite({employeeId:lease.employee?.id,permissions:lease.permissionSnapshot,tool,operation,input})===true;
   if(!grant())return {status:'DENIED'};
   if(now()>=deadline||!await withIdentityRequest(()=>lease.checkCurrent().then(x=>x==='CURRENT'))||!grant())return unavailable();
   const data=await alphaCatalog.writer.execute({actor:lease.employee.id,tool,operation,requestId,input:structuredClone(input)});
   if(now()>=deadline||!grant())return unavailable();
   const current=await withIdentityRequest(async()=>await lease.checkCurrent()==='CURRENT'&&(operation==='status'||await lease.completeActivity()===true));
   if(!current||now()>=deadline||!grant())return unavailable();
   return {status:'AUTHORIZED',data};
  }catch{return unavailable()}finally{requests.delete(req)}
 }
 return Object.freeze({invoke,browser,createReadConsumer,createDomainConsumer,executeAlphaCatalog,executeAlphaWrite});
}
