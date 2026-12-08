// Single existing HC Secure service composition. No fallback, listener or DDL.
// The protected PG pools and independently current employment/policy control
// must be supplied by the reviewed actual owner configuration, not fixtures.
import {createHcPinAdmissionPg} from './hcPinAdmissionPg.mjs';
import {createHcOperationalSessionPgRuntime} from './hcContinuousSessionPg.mjs';
import {createHcSecurePinLinks} from './hcSecurePinLinks.mjs';
import {createHcPinAuthorityEdge} from './hcPinAuthorityEdge.mjs';
import {readHcPinLink} from './hcPinLinkProfiles.mjs';
import {createHcOperationalBrowserOwner} from './hcOperationalBrowserOwner.mjs';
const fail=()=>Error('PIN_OWNER_UNAVAILABLE');
export async function createHcSecurePinOwner({environment:e,deployment,sessionPool,admissionPool,review,verifySessionTransport,verifyAdmissionConnection,verifyControlPlane,createOperationalPorts,now=Date.now}={}){
 if(e?.HC_PIN_SECURE_ENABLED!=='true')return null;
 if(e.RAILWAY_PROJECT_ID!==deployment?.projectId||e.RAILWAY_ENVIRONMENT_ID!==deployment?.environmentId||e.RAILWAY_SERVICE_ID!==deployment?.serviceId||e.HC_PIN_TENANT!=='hobby-corner'||e.HC_PIN_AUDIENCE!=='hc-tools'||![verifySessionTransport,verifyAdmissionConnection,verifyControlPlane].every(f=>typeof f==='function'))throw fail();
 const tenant=e.HC_PIN_TENANT,audience=e.HC_PIN_AUDIENCE;
 const all=['hc-web-secure','hc-timcorp-secure','hc-secure-orders','hc-orders-secure'].map(id=>readHcPinLink(e,id));
 const keys=all.flatMap(x=>[x.requestKey.toString('hex'),x.responseKey.toString('hex')]);if(new Set(keys).size!==keys.length)throw fail();
 const web=all[0],admission=createHcPinAdmissionPg({deployment,pool:admissionPool,verifyConnection:verifyAdmissionConnection,tenant,audience,now});
 const isCurrent=()=>admission.verifyLink(web.linkId,web.kid);
 const session=createHcOperationalSessionPgRuntime({enabled:true,environment:'test',deployment,tenant,pool:sessionPool,review,verifyTransport:verifySessionTransport,verifyControlPlane,isCurrent});
 const links=createHcSecurePinLinks({environment:e,admission});
 const matches=async state=>{if(!state||state.status!=='ACTIVE')return state;const actual=await links.legacyIdentity.authorize(state.employeeId);if(actual?.id!==state.employeeId||actual.canLookup!==true||typeof actual.employmentGeneration!=='string'||!/^tc1-[a-f0-9]{64}$/.test(actual.employmentGeneration))throw fail();return actual.employmentGeneration===state.employmentGeneration?state:{...state,status:'INACTIVE'};};
 const continuousSession=Object.freeze({...session.continuousSession,readState:async x=>matches(await session.continuousSession.readState(x))});
 const store=Object.freeze({...session.store,async readCurrent(k,scope){const v=await session.store.readCurrent(k,scope);return {...v,state:await matches(v.state)};}});
 let edge,operational,operationalPorts;
 try{
  const authority=Object.freeze({
   ownerLocalBrowser:true,
   async preflight(){return await admission.preflight()===true&&await session.preflight()===true&&await links.preflight()===true},
   isCurrent,verifyCaller:links.verifyCaller,readEnrollment:admission.readEnrollment,consumeNonce:admission.consumeNonce,
   verifyGatewayLink:kid=>admission.verifyLink('hc-timcorp-web',kid),
   consumeGatewayReplay:(requestId,expiresAt)=>admission.consumeReplay({linkId:'hc-timcorp-web',requestId,expiresAt}),
   legacyIdentity:links.legacyIdentity,store,continuousSession,
   async admitLogin({employeeId,scope}){
    if(!await admission.resolveLoginBucket(scope))return false;
    const state=await continuousSession.readState({employeeId,scope});
    return state?.employeeId===employeeId&&state.status==='ACTIVE';
   }
  });
  // Local DB and control-plane readiness are mandatory before accepting any
  // service request. Remote Orders readiness checked by authenticated preflight
  // after deployment to avoid a cyclic startup dependency.
  if(await admission.preflight()!==true){console.error('HC_PIN_OWNER_ADMISSION_PREFLIGHT_FAILED');throw fail()}
  if(await session.preflight()!==true){console.error('HC_PIN_OWNER_SESSION_PREFLIGHT_FAILED');throw fail()}
  edge=createHcPinAuthorityEdge({enabled:true,deployment,tenant,audience,authority,resolveLoginBucket:admission.resolveLoginBucket,verifyLink:()=>isCurrent(),consumeReplay:admission.consumeReplay,kid:web.kid,requestKey:web.requestKey,responseKey:web.responseKey,now});
  // A separately commissioned static composition supplies the actual current
  // admin control/strong-factor and domain owner callbacks. Unavailable
  // operations never take down the already accepted PIN runtime.
  if(e.HC_OPERATIONS_SECURE_ENABLED==='true'){
   try{
    if(typeof createOperationalPorts!=='function'||!edge.ownerLocalRuntime)throw fail();
    const ports=operationalPorts=await createOperationalPorts({runtime:edge.ownerLocalRuntime,admission,authority,environment:e,deployment,now});
    if(!ports||typeof ports!=='object')throw fail();
    operational=createHcOperationalBrowserOwner({environment:e,admission,now,createAdminBoundary:ports.createAdminBoundary,verifyEnrollmentStart:ports.verifyEnrollmentStart,domainConsumer:ports.domainRoutes?edge.ownerLocalRuntime.createDomainConsumer(ports.domainRoutes):undefined});
   }catch{try{await operationalPorts?.close?.()}catch{}operationalPorts=null;console.error('HC_OPERATIONAL_INGRESS_UNAVAILABLE')}
  }
  return Object.freeze({async handle(req,res){if(operational&&await operational.handle(req,res))return true;if(await edge.handle(req,res))return true;return links.handle(req,res)},async close(){operational?.close();edge.close();links.close();await operationalPorts?.close?.()}});
 }catch{edge?.close();links.close();throw fail()}
}
