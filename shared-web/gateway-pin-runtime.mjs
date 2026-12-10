// Web composition of the released Security owner modules. No independent
// session issuer, credential store, limiter, device registry or nonce cache.
export async function createGatewayPinRuntime({enabled=false,environment='test',deployment,authority,security}={}){
 if(enabled!==true)return null;
 const exact=deployment?.projectId==='bb6eb74e-5990-44d0-abb5-d65ed89e4154'&&deployment?.environmentId==='64f32196-52c6-4f42-a299-406e181adde8';
 if(!exact||environment!=='test'||!authority||!security||!['createHcGatewayPinAdmission','createHcGatewayPinHandler','createHcExistingPinIdentity','createHcHostedSessionOwner'].every(k=>typeof security[k]==='function'))throw Error('PIN_RUNTIME_UNAVAILABLE');
 const {key,readEnrollment,consumeNonce,isCurrent,verifyCaller,legacyIdentity,reserveLogin,admitLogin,store,continuousSession,tenant,audience,preflight,close,now=Date.now}=authority;
 if(typeof tenant!=='string'||!tenant||typeof audience!=='string'||!audience||![preflight,close,now,readEnrollment,consumeNonce,isCurrent,verifyCaller,admitLogin].every(f=>typeof f==='function')||(typeof legacyIdentity?.reserveAndVerifyPin!=='function'&&typeof reserveLogin!=='function')||await preflight()!==true||await isCurrent()!==true||await verifyCaller()!==true)throw Error('PIN_AUTHORITY_UNAVAILABLE');
 const admission=security.createHcGatewayPinAdmission({enabled:true,environment,deployment,key,readEnrollment,consumeNonce,isCurrent,ownerBound:typeof authority.browserSessionBound==='function',now});
 const personalRoutes=new Set(['/HobbyCorner/private/employee/personal/unlock','/HobbyCorner/private/employee/personal/session','/HobbyCorner/private/employee/personal/logout']);
 const personalDispatcher=async(req,res)=>{
  const api=authority.employeePersonalPinSession;
  if(typeof api?.handle!=='function'||typeof api?.preflight!=='function'||await api.preflight()!==true){res.writeHead(503,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end('{"status":"UNAVAILABLE"}');return}
  const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>1024)throw Error('PERSONAL_PIN_BODY');chunks.push(chunk)}
  const verifiedGateway=await admission.admitBound(req),proof=admission.ownerProof(req);
  if(!verifiedGateway&&!proof){res.writeHead(503,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end('{"status":"UNAVAILABLE"}');return}
  const result=await api.handle({method:req.method,path:req.url,query:'',body:Buffer.concat(chunks).toString('utf8'),cookie:req.headers.cookie??'',requestOrigin:req.headers.origin??'',contentType:req.headers['content-type']??'',verifiedGateway:{device:verifiedGateway?.device??null,deadline:verifiedGateway?.deadline??null,proof:proof??null}});
  if(!result||Object.keys(result).length!==3||![200,400,401,403,404,429,503].includes(result.status)||typeof result.body!=='string'||Buffer.byteLength(result.body)>16384||typeof result.cookie!=='string'||result.cookie.length>256)throw Error('PERSONAL_PIN_RESPONSE');
  const cookie=result.cookie;
  const live=/^__Secure-hc-personal=[A-Za-z0-9_-]{43}; Path=\/HobbyCorner\/private\/employee\/personal\/; Max-Age=600; Secure; HttpOnly; SameSite=Strict$/;
  const expired=cookie==='__Secure-hc-personal=; Path=/HobbyCorner/private/employee/personal/; Max-Age=0; Secure; HttpOnly; SameSite=Strict';
  if(cookie&& !live.test(cookie)&&!expired)throw Error('PERSONAL_PIN_COOKIE');
  res.writeHead(result.status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(cookie?{'Set-Cookie':cookie}:{})});res.end(result.body);
 };
 // Production's reviewed authority exposes one composite owner operation.
 // The legacy per-method composition remains only for existing compatibility
 // fixtures; actual static ports always supply the composite.
 if(typeof authority.browserSessionBound==='function'){
  if(typeof admission.ownerProof!=='function')throw Error('PIN_OWNER_PROOF_UNAVAILABLE');
  const handle=security.createHcGatewayPinHandler({admission,handleSession:async(req,res)=>{
   if(personalRoutes.has(req.url)){await personalDispatcher(req,res);return}
   const proof=admission.ownerProof(req);if(!proof)throw Error('PIN_OWNER_PROOF_UNAVAILABLE');
   const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>512)throw Error('PIN_BODY');chunks.push(chunk)}
   const r=await authority.browserSessionBound({proof,body:Buffer.concat(chunks).toString('utf8'),cookie:req.headers.cookie??''});
   if(!r||Object.keys(r).length!==3||![200,400,401,403,409,429,503].includes(r.status)||typeof r.body!=='string'||Buffer.byteLength(r.body)>16384||typeof r.cookie!=='string'||r.cookie.length>256)throw Error('PIN_OWNER_RESPONSE');
   res.writeHead(r.status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(r.cookie?{'Set-Cookie':r.cookie}:{})});res.end(r.body);
  }});
  return Object.freeze({handle,close,employeePersonalPinEnabled:typeof authority.employeePersonalPinSession?.handle==='function'&&typeof authority.employeePersonalPinSession?.preflight==='function'});
 }
 if(typeof authority.browserSession==='function'){
  if(typeof admission.admitBound!=='function')throw Error('PIN_OWNER_CONTEXT_UNAVAILABLE');
  const handle=security.createHcGatewayPinHandler({admission,handleSession:async(req,res)=>{
   if(personalRoutes.has(req.url)){await personalDispatcher(req,res);return}
   const bound=await admission.admitBound(req);if(!bound){res.writeHead(503,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end('{"status":"UNAVAILABLE"}');return}
   const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>512)throw Error('PIN_BODY');chunks.push(chunk)}
   const r=await authority.browserSession({scope:{tenant,environment,audience,...bound.device},deadline:bound.deadline,method:req.method,path:req.url,body:Buffer.concat(chunks).toString('utf8'),cookie:req.headers.cookie??''});
   if(!r||Object.keys(r).length!==3||![200,400,401,403,409,429,503].includes(r.status)||typeof r.body!=='string'||Buffer.byteLength(r.body)>16384||typeof r.cookie!=='string'||r.cookie.length>256)throw Error('PIN_OWNER_RESPONSE');
   res.writeHead(r.status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(r.cookie?{'Set-Cookie':r.cookie}:{})});res.end(r.body);
  }});
  return Object.freeze({handle,close,employeePersonalPinEnabled:typeof authority.employeePersonalPinSession?.handle==='function'&&typeof authority.employeePersonalPinSession?.preflight==='function'});
 }
 const identity=security.createHcExistingPinIdentity({enabled:true,legacyIdentity,reserveLogin,verifyCaller,requireGeneration:authority.requireGeneration===true});
 const verifyContext=async req=>{const device=await admission.admitHost(req);return device?{tenant,environment,audience,...device}:null};
 const owner=security.createHcHostedSessionOwner({enabled:true,environment,deployment,origin:'https://timcorp-projects.com',verifyContext,verifyHostAdmission:async req=>!!await verifyContext(req),admitLogin,identity,store,continuousSession,close,now,pinOnly:true});
 if(!owner?.browserSession)throw Error('PIN_OWNER_UNAVAILABLE');
 const methods=Object.freeze({'/HobbyCorner/private/session/login':'login','/HobbyCorner/private/session':'status','/HobbyCorner/private/session/logout':'logout'});
 const handle=security.createHcGatewayPinHandler({admission,handleSession:async(req,res)=>{if(personalRoutes.has(req.url)){await personalDispatcher(req,res);return}const fn=methods[req.url];if(!fn)throw Error('PIN_ROUTE_UNAVAILABLE');await owner.browserSession[fn](req,res)}});
 return Object.freeze({handle,close:owner.close});
}
