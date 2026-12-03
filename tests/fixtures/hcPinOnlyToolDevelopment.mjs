// Test-only composition for PIN/authorization development before any vendor
// source is admitted. Reuses the existing Timeclock fixture, Security session,
// browser adapter and Core private router. No listener, DB opener, real data,
// provider callback, credential discovery, production fallback or grant issuer.
import {startHcTimeclockDevelopmentSession} from './hcTimeclockDevelopmentSession.mjs';
import {createHcHostedBrowserSession} from '../../services/security/hcHostedBrowserSession.mjs';
import {selectHcToolPolicySnapshot} from '../../services/security/hcToolPolicySnapshot.mjs';
const projectId='bb6eb74e-5990-44d0-abb5-d65ed89e4154';
const environmentId='64f32196-52c6-4f42-a299-406e181adde8';
const tenant='hc-development-fixture',audience='hc-dev-fixture';
const disabled=(_req,res)=>{res.writeHead(503,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify({error:{code:'UNAVAILABLE'}}));};
export async function startHcPinOnlyToolDevelopment({enabled=false,environment,deployment,bindings,startIdentityFixture,assignedPolicies,admitLogin,createAlphaPrivateHost,renderTool,presentation,now=Date.now}={}){
 if(enabled!==true||environment!=='test')return null;
 if(deployment?.projectId!==projectId||deployment?.environmentId!==environmentId||![startIdentityFixture,admitLogin,createAlphaPrivateHost,renderTool,now,bindings?.verifyContext,bindings?.verifyHostAdmission,bindings?.bind,bindings?.release,bindings?.resolveTool].every(f=>typeof f==='function'))throw TypeError('Explicit isolated PIN-only host required');
 const verifyContext=async req=>{const s=await bindings.verifyContext(req);return s?.tenant===tenant&&s.environment==='test'&&s.audience===audience?s:null;};
 const fixture=await startHcTimeclockDevelopmentSession({enabled:true,environment:'test',startIdentityFixture,assignedPolicies,verifyContext,admitLogin,now});
 if(!fixture)throw Error('Development identity unavailable');
 let revision=0,closed=false,closing;const withdrawn=new Set();
 const close=()=>closing??=(async()=>{closed=true;await fixture.close()})();
 try{
  const browserSession=createHcHostedBrowserSession({enabled:true,environment:'test',deployment,privateOrigin:bindings.origin,verifyHostAdmission:async req=>!closed&&await verifyContext(req)!==null&&await bindings.verifyHostAdmission(req)===true,session:fixture.session,
   readAdmittedProfiles:()=>({verified:!closed,revision:'fixture-'+revision,profiles:fixture.profiles.map(p=>withdrawn.has(p.employeeId)?{...p,active:false}:{...p})})});
  const admitTool=async({tool,lease})=>!closed&&lease?.status==='AUTHENTICATED'&&selectHcToolPolicySnapshot(lease.permissionSnapshot,tool).status==='SELECTED';
  const handler=createAlphaPrivateHost({enabled:true,environment:'test',bindings,session:fixture.session,browserSession,protectedRead:disabled,admitTool,renderTool,presentation});
  return Object.freeze({handler,close,fixturePin:id=>closed?null:fixture.fixturePin(id),metrics:()=>fixture.metrics(),withdrawEmployee(id){if(closed||!fixture.withdrawEmployee(id))return false;withdrawn.add(id);revision++;return true;}});
 }catch(e){await close();throw e;}
}
