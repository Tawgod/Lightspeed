// Web composition of the released Security owner modules. No independent
// session issuer, credential store, limiter, device registry or nonce cache.
export async function createGatewayPinRuntime({enabled=false,environment='test',deployment,authority,security}={}){
 if(enabled!==true)return null;
 const exact=deployment?.projectId==='bb6eb74e-5990-44d0-abb5-d65ed89e4154'&&deployment?.environmentId==='64f32196-52c6-4f42-a299-406e181adde8';
 if(!exact||environment!=='test'||!authority||!security||!['createHcGatewayPinAdmission','createHcGatewayPinHandler','createHcExistingPinIdentity','createHcHostedSessionOwner'].every(k=>typeof security[k]==='function'))throw Error('PIN_RUNTIME_UNAVAILABLE');
 const {key,readEnrollment,consumeNonce,isCurrent,verifyCaller,legacyIdentity,reserveLogin,admitLogin,store,continuousSession,tenant,audience,preflight,close,now=Date.now}=authority;
 if(typeof tenant!=='string'||!tenant||typeof audience!=='string'||!audience||![preflight,close,now,readEnrollment,consumeNonce,isCurrent,verifyCaller,admitLogin].every(f=>typeof f==='function')||(typeof legacyIdentity?.reserveAndVerifyPin!=='function'&&typeof reserveLogin!=='function')||await preflight()!==true||await isCurrent()!==true||await verifyCaller()!==true)throw Error('PIN_AUTHORITY_UNAVAILABLE');
 const admission=security.createHcGatewayPinAdmission({enabled:true,environment,deployment,key,readEnrollment,consumeNonce,isCurrent,now});
 const identity=security.createHcExistingPinIdentity({enabled:true,legacyIdentity,reserveLogin,verifyCaller,requireGeneration:authority.requireGeneration===true});
 const verifyContext=async req=>{const device=await admission.admitHost(req);return device?{tenant,environment,audience,...device}:null};
 const owner=security.createHcHostedSessionOwner({enabled:true,environment,deployment,origin:'https://timcorp-projects.com',verifyContext,verifyHostAdmission:async req=>!!await verifyContext(req),admitLogin,identity,store,continuousSession,close,now,pinOnly:true});
 if(!owner?.browserSession)throw Error('PIN_OWNER_UNAVAILABLE');
 const methods=Object.freeze({'/HobbyCorner/private/session/login':'login','/HobbyCorner/private/session':'status','/HobbyCorner/private/session/logout':'logout'});
 const handle=security.createHcGatewayPinHandler({admission,handleSession:async(req,res)=>{const fn=methods[req.url];if(!fn)throw Error('PIN_ROUTE_UNAVAILABLE');await owner.browserSession[fn](req,res)}});
 return Object.freeze({handle,close:owner.close});
}
