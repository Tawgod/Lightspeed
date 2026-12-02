// Test-only composition: actual owner encrypted PIN fixture + existing Security session.
// Not a browser route, a production identity pool, a real employee roster or a grant issuer.
import {randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {createHcInstoreTimeclockClient} from '../../services/security/hcInstoreTimeclockClient.mjs';
import {createHcInstoreSession} from '../../services/security/hcInstoreSession.mjs';
import {createHcContinuousSessionSqlite} from '../../services/security/hcContinuousSessionSqlite.mjs';
import {selectHcToolPolicySnapshot} from '../../services/security/hcToolPolicySnapshot.mjs';
const tenant='hc-development-fixture',audience='hc-dev-fixture';
const ids=['91001','91002','91003','91004','91005'];
const generation=()=>randomBytes(16).toString('hex');
const emptyPolicy={revision:'fixture-empty',tools:[],operations:[],policy:{toolPolicies:{}}};
export async function startHcTimeclockDevelopmentSession({enabled=false,environment,startIdentityFixture,assignedPolicies,verifyContext,admitLogin,now=Date.now}={}){
 if(enabled!==true||environment!=='test')return null;
 if(typeof startIdentityFixture!=='function'||typeof verifyContext!=='function'||typeof admitLogin!=='function'||!assignedPolicies||Object.getPrototypeOf(assignedPolicies)!==Object.prototype||Object.keys(assignedPolicies).some(id=>!ids.includes(id))||typeof now!=='function')throw TypeError('Explicit isolated fixture dependencies required');
 // Policies are independently supplied by the host, not inferred from profile labels.
 const policies=structuredClone(assignedPolicies);
 for(const p of Object.values(policies))if(!p||selectHcToolPolicySnapshot(p,'fixture-unassigned').status!=='DENIED')throw TypeError('Explicit tool policy snapshot required');
 const identityFixture=await startIdentityFixture({enabled:true,environment:'test',createIdentityClient:createHcInstoreTimeclockClient,now});
 let db,closed=false,closing;
 const close=()=>closing??=(async()=>{closed=true;try{db?.close();}finally{await identityFixture?.close();}})();
 try{
  if(!identityFixture||!Array.isArray(identityFixture.profiles)||identityFixture.profiles.length!==ids.length||!ids.every(id=>identityFixture.profiles.some(p=>p.employeeId===id))||typeof identityFixture.identity?.verifyPin!=='function'||typeof identityFixture.identity?.checkActive!=='function')throw Error('Owner fixture unavailable');
  db=new DatabaseSync(':memory:');
  const storage=createHcContinuousSessionSqlite({db,tenant,environment:'test',isCurrent:()=>!closed,initialize:true});
  const states=new Map();let permissionLoads=0;
  for(const p of identityFixture.profiles){
   const employeeId=p.employeeId,permissionSnapshot=policies[employeeId]??emptyPolicy,status=p.active?'ACTIVE':'INACTIVE';
   const state={employeeId,expectedVersion:0,status,employmentGeneration:generation(),permissionSnapshot};
   if(!storage.publishState(state))throw Error('Fixture state rejected');
   states.set(employeeId,{...state,expectedVersion:1});
  }
  const session=createHcInstoreSession({enabled:true,identity:identityFixture.identity,store:storage.store,verifyContext:async req=>{const s=await verifyContext(req);return !closed&&s?.tenant===tenant&&s.environment==='test'&&s.audience===audience?s:null;},admitLogin,now,requestMaxMs:5000,continuousSession:{...storage.continuousSession,loadPermissions:q=>{permissionLoads++;return storage.continuousSession.loadPermissions(q);}}});
  // Simulates a verified employment invalidation, without editing the owner identity fixture.
  // Never reactivates an account or grants permissions.
  function withdrawEmployee(employeeId){const prior=states.get(employeeId);if(closed||!prior||prior.status!=='ACTIVE')return false;const next={...prior,status:'INACTIVE',employmentGeneration:generation()};if(!storage.publishState(next))return false;states.set(employeeId,{...next,expectedVersion:prior.expectedVersion+1});return true;}
  return Object.freeze({session,profiles:structuredClone(identityFixture.profiles),fixturePin:id=>closed?null:identityFixture.fixturePin(id),metrics:()=>({...identityFixture.metrics(),permissionLoads}),withdrawEmployee,close});
 }catch(e){await close();throw e;}
}
