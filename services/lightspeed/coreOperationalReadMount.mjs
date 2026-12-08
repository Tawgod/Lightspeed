// Narrow composition on the canonical existing lightspeed-api service.
// Reuses Core/Catalog projection and Security transport. Provider credential
// stays in this service and only the reviewed target GET can consume it.
import {createCoreCanonicalFirstProductReadPorts} from './coreFirstProductReadPorts.mjs';
import {createCoreProductReadDispatcher} from './coreProductReadDispatcher.mjs';
import {createHcActualCoreReadMount,hcCoreReadProfile} from '../security/hcCoreReadLink.mjs';
const service={projectId:'f7e91de7-43f6-472e-b4ca-46b0623f8e0e',environmentId:'c562fbb2-8431-4beb-834d-6938b3a2ad10',serviceId:'ed2adc5f-686b-4cc7-98d8-15e50b4efe95'};
const consumerDeployment={projectId:'bb6eb74e-5990-44d0-abb5-d65ed89e4154',environmentId:'64f32196-52c6-4f42-a299-406e181adde8'};
export async function createCoreOperationalReadMount({environment:e,review,readReviewedRelease,verifyService,catalog,authorizeServiceRead,verifyLink,consumeNonce,fetchImpl=globalThis.fetch,now=Date.now}={}){
 if(e?.HC_CORE_READ_ENABLED!=='true')return null;
 if(e.RAILWAY_PROJECT_ID!==service.projectId||e.RAILWAY_ENVIRONMENT_ID!==service.environmentId||e.RAILWAY_SERVICE_ID!==service.serviceId||e.LIGHTSPEED_DOMAIN!==review?.domain||typeof e.LIGHTSPEED_TOKEN!=='string'||!e.LIGHTSPEED_TOKEN.trim()||![verifyService,readReviewedRelease,authorizeServiceRead,verifyLink,consumeNonce,fetchImpl,now].every(f=>typeof f==='function'))throw Error('REVIEWED_CORE_SOURCE_REQUIRED');
 const ports=createCoreCanonicalFirstProductReadPorts({enabled:true,serviceReadOnly:true,service,consumerDeployment,review,readReviewedRelease,verifyService,readConnection:q=>({reference:q.reference,domain:e.LIGHTSPEED_DOMAIN,token:e.LIGHTSPEED_TOKEN,fetchImpl}),catalog,clock:now});
 const dispatch=await createCoreProductReadDispatcher({enabled:true,ports,authorizeServiceRead});
 return createHcActualCoreReadMount({environment:e,verifyLink,consumeNonce,dispatch,now});
}
// Install before body parsers, logging or legacy routes. A disabled operation
// is never forwarded to a legacy provider or generic route.
export function installCoreOperationalReadMount(app,mount){
 if(typeof app?.use!=='function')throw Error('CORE_SERVER_REQUIRED');
 app.use(async(req,res,next)=>{
  if(req.url!==hcCoreReadProfile.path)return next();
  const unavailable=()=>{res.writeHead(503,{'Cache-Control':'no-store','Content-Type':'text/plain','X-Content-Type-Options':'nosniff'});res.end('Unavailable')};
  try{if(!mount||!await mount.handle(req,res))unavailable()}catch{if(!res.headersSent)unavailable();else res.destroy()}
 });
}
