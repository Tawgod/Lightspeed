// Single existing HC Secure service composition. No fallback, listener or DDL.
// The protected PG pools and independently current employment/policy control
// must be supplied by the reviewed actual owner configuration, not fixtures.
import {createHcPinAdmissionPg} from './hcPinAdmissionPg.mjs';
import {createHcOperationalSessionPgRuntime} from './hcContinuousSessionPg.mjs';
import {createHcSecurePinLinks} from './hcSecurePinLinks.mjs';
import {createHcPinAuthorityEdge} from './hcPinAuthorityEdge.mjs';
import {readHcPinLink} from './hcPinLinkProfiles.mjs';
import {createHcOwnerLocalPinSession} from './hcOwnerLocalPinSession.mjs';
import {createHcRequestIdentity} from './hcRequestIdentity.mjs';
import {createLaunchToolRead} from './hcLaunchToolRead.mjs';
import {createLaunchToolWrite} from './hcLaunchToolWrite.mjs';
import {createAlphaCatalogTestGrant,createAlphaCatalogClient,createAlphaWriteClient} from './hcAlphaCatalogLaunchPorts.mjs';
const fail=()=>Error('PIN_OWNER_UNAVAILABLE');
export async function createHcSecurePinOwner({environment:e,deployment,sessionPool,admissionPool,review,verifySessionTransport,verifyAdmissionConnection,verifyControlPlane,now=Date.now}={}){
 if(e?.HC_PIN_SECURE_ENABLED!=='true')return null;
 if(e.RAILWAY_PROJECT_ID!==deployment?.projectId||e.RAILWAY_ENVIRONMENT_ID!==deployment?.environmentId||e.RAILWAY_SERVICE_ID!==deployment?.serviceId||e.HC_PIN_TENANT!=='hobby-corner'||e.HC_PIN_AUDIENCE!=='hc-tools'||![verifySessionTransport,verifyAdmissionConnection,verifyControlPlane].every(f=>typeof f==='function'))throw fail();
 const tenant=e.HC_PIN_TENANT,audience=e.HC_PIN_AUDIENCE;
 const all=['hc-web-secure','hc-timcorp-secure','hc-secure-orders','hc-orders-secure'].map(id=>readHcPinLink(e,id));
 const keys=all.flatMap(x=>[x.requestKey.toString('hex'),x.responseKey.toString('hex')]);if(new Set(keys).size!==keys.length)throw fail();
 const pinOnlyLaunch=e.HC_LAUNCH_PIN_ONLY==='true';
 const web=all[0],gateway=all[1],admission=createHcPinAdmissionPg({deployment,pool:admissionPool,verifyConnection:verifyAdmissionConnection,tenant,audience,now,pinOnlyLaunch});
 const activeLink=pinOnlyLaunch?gateway:web;
 const isCurrent=()=>admission.verifyLink(activeLink.linkId,activeLink.kid);
 const session=createHcOperationalSessionPgRuntime({enabled:true,environment:'test',deployment,tenant,pool:sessionPool,review,verifyTransport:verifySessionTransport,verifyControlPlane,isCurrent});
 let launchBrowser,launchRead,launchWrite;
 const links=createHcSecurePinLinks({environment:e,admission,...(pinOnlyLaunch?{pinOnlyBrowserSession:async body=>{if(!launchBrowser)throw fail();return launchBrowser(body)},launchToolRead:async body=>{if(!launchRead)throw fail();return launchRead(body)},launchToolWrite:async body=>{if(!launchWrite)throw fail();return launchWrite(body)}}:{})});
 const requestIdentity=createHcRequestIdentity(links.legacyIdentity.authorize);
 const authorize=pinOnlyLaunch?requestIdentity.authorize:links.legacyIdentity.authorize;
 const matches=async state=>{if(!state||state.status!=='ACTIVE')return state;const actual=await authorize(state.employeeId);if(actual?.id!==state.employeeId||actual.canLookup!==true||typeof actual.employmentGeneration!=='string'||!/^tc1-[a-f0-9]{64}$/.test(actual.employmentGeneration))throw fail();return actual.employmentGeneration===state.employmentGeneration?state:{...state,status:'INACTIVE'};};
 const continuousSession=Object.freeze({...session.continuousSession,readState:async x=>matches(await session.continuousSession.readState(x))});
 const store=Object.freeze({...session.store,async readCurrent(k,scope){const v=await session.store.readCurrent(k,scope);return {...v,state:await matches(v.state)};}});
 let edge;
 try{
  const authority=Object.freeze({
   ownerLocalBrowser:true,
   async preflight(){return await admission.preflight()===true&&await session.preflight()===true&&await links.preflight()===true},
   isCurrent,verifyCaller:links.verifyCaller,readEnrollment:admission.readEnrollment,consumeNonce:admission.consumeNonce,
   verifyGatewayLink:kid=>admission.verifyLink('hc-timcorp-web',kid),
   consumeGatewayReplay:(requestId,expiresAt)=>admission.consumeReplay({linkId:'hc-timcorp-web',requestId,expiresAt}),
   legacyIdentity:Object.freeze({...links.legacyIdentity,authorize}),store,continuousSession,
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
  if(pinOnlyLaunch){
   const scope=Object.freeze({tenant,environment:'test',audience,site:'store',device:'pin-only',generation:'launch-v1'});
   let alphaCatalog;
   if(e.HC_LAUNCH_ALPHA_CATALOG_ENABLED==='true')try{
    alphaCatalog={grant:createAlphaCatalogTestGrant({environment:e,now}),client:createAlphaCatalogClient({environment:e})};
    console.log('HC_ALPHA_CATALOG_LINK:CONFIGURED');
    void alphaCatalog.client.check().then(ok=>console.log('HC_ALPHA_CATALOG_LINK:'+(ok?'PASS':'UNAVAILABLE')));
   }catch{console.error('HC_ALPHA_CATALOG_LINK:UNAVAILABLE')}
   if(alphaCatalog&&e.HC_LAUNCH_ALPHA_WRITE_ENABLED==='true')try{
    alphaCatalog.writer=createAlphaWriteClient({environment:e});
    void alphaCatalog.writer.check().then(ok=>console.log('HC_ALPHA_WRITE_LINK:'+(ok?'PASS':'UNAVAILABLE')));
   }catch{console.error('HC_ALPHA_WRITE_LINK:UNAVAILABLE')}
   const runtime=createHcOwnerLocalPinSession({tenant,audience,authority,resolveLoginBucket:admission.resolveLoginBucket,now,withIdentityRequest:requestIdentity.run,alphaCatalog,authenticatePin:async(pin,s)=>{
    const bucket=await admission.resolveLoginBucket(s);if(bucket!=='device:hc-launch-pin-only'||await links.verifyCaller()!==true)return {status:'UNAVAILABLE'};
    return links.legacyIdentity.reserveAndVerifyPin(pin,s,bucket);
   }});
   launchRead=createLaunchToolRead({scope,now,...(alphaCatalog?{execute:runtime.executeAlphaCatalog}:{})});
   launchWrite=createLaunchToolWrite({scope,now,...(alphaCatalog?.writer?{execute:runtime.executeAlphaWrite}:{})});
   launchBrowser=async x=>{
    if(!x||Object.getPrototypeOf(x)!==Object.prototype||Object.keys(x).length!==4||!['method','path','body','cookie'].every(k=>Object.hasOwn(x,k)&&typeof x[k]==='string')||Buffer.byteLength(x.body)>512||x.cookie.length>128||await isCurrent()!==true)throw fail();
    return runtime.browser({...x,scope,deadline:now()+6500});
   };
  }else edge=createHcPinAuthorityEdge({enabled:true,deployment,tenant,audience,authority,resolveLoginBucket:admission.resolveLoginBucket,verifyLink:()=>isCurrent(),consumeReplay:admission.consumeReplay,kid:web.kid,requestKey:web.requestKey,responseKey:web.responseKey,now});
  return Object.freeze({async handle(req,res){if(edge&&await edge.handle(req,res))return true;return links.handle(req,res)},close(){edge?.close();links.close()}});
 }catch{edge?.close();links.close();throw fail()}
}
