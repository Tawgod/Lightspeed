// Actual website process, no dynamic environment-selected module, no fixture
// fallback. Build requires the owner-reviewed static authority and exact
// Security checkout. A failed PIN startup must not take down public pages.
import {createCommissioningDashboard} from './commissioning-dashboard.mjs';
import {createGatewayPinRuntime} from './gateway-pin-runtime.mjs';
import * as admission from '../.security-source/services/security/hcGatewayPinAdmission.mjs';
import * as handler from '../.security-source/services/security/hcGatewayPinHandler.mjs';
import * as identity from '../.security-source/services/security/hcExistingPinIdentity.mjs';
import * as owner from '../.security-source/services/security/hcHostedBrowserSession.mjs';
import {createHcPinGatewayEnvelopeWeb} from '../.security-source/services/security/hcPinGatewayEnvelopeWeb.mjs';
import {createReviewedPinAuthority} from './private-pin-config/ports.mjs';
const deployment=Object.freeze({projectId:process.env.RAILWAY_PROJECT_ID,environmentId:process.env.RAILWAY_ENVIRONMENT_ID});
const port=Number(process.env.PORT);
if(deployment.projectId!=='bb6eb74e-5990-44d0-abb5-d65ed89e4154'||deployment.environmentId!=='64f32196-52c6-4f42-a299-406e181adde8'||process.env.HC_PRIVATE_PRODUCT_READ_ENABLED!=='false'||(process.env.HC_PUBLIC_BASE_PATH!==undefined&&process.env.HC_PUBLIC_BASE_PATH!=='/HobbyCorner')||!Number.isSafeInteger(port)||port<1||port>65535)throw Error('Wrong PIN website target');
const directGateway=process.env.HC_GATEWAY_DIRECT_PIN==='true';
let runtime=null,authority=null;
if(!directGateway&&process.env.HC_EMPLOYEE_PIN_ENABLED==='true'){
 try{
  authority=await createReviewedPinAuthority({environment:process.env,deployment});
  const inner=await createGatewayPinRuntime({enabled:true,environment:'test',deployment,authority,security:{...admission,...handler,...identity,...owner}});
  runtime=createHcPinGatewayEnvelopeWeb({environment:process.env,authority,runtime:inner});
 }catch{
  try{await authority?.close?.()}catch{}
  console.error('HC_EMPLOYEE_PIN_UNAVAILABLE');
 }
}
const server=createCommissioningDashboard({basePath:'/HobbyCorner',pinRuntime:runtime,gatewaySession:directGateway});
server.listen(port,'0.0.0.0',()=>console.log(directGateway?'HC_DASHBOARD_DIRECT_GATEWAY_READY':runtime?'HC_EMPLOYEE_PIN_HTTP_READY':'HC_DASHBOARD_READY_NO_BUSINESS_OPERATIONS'));
let closing=false;
const close=async()=>{if(closing)return;closing=true;server.close();try{await runtime?.close()}catch{}};
process.once('SIGTERM',close);process.once('SIGINT',close);
