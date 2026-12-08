// Bind the first actual reviewed product read to the existing employee lease,
// current source review and literal canonical Core link. This is not a general
// store grant; normal broader tool registry remains independently reviewed.
import {createHcFirstProductPolicy} from './hcFirstProductPolicy.mjs';
import {createHcCoreProductReadRoute} from './hcCoreProductReadRoute.mjs';
import {createHcActualCoreReadClient} from './hcCoreReadLink.mjs';
export function createHcOperationalProductPorts({environment,admission,release,readCurrentRelease,readEmployees,now=Date.now}={}){
 if(typeof admission?.verifyLink!=='function'||typeof readCurrentRelease!=='function')throw Error('REVIEWED_PRODUCT_PORTS_REQUIRED');
 const policy=createHcFirstProductPolicy({release,readCurrentRelease,readEmployees,now});
 const review=r=>r?{reference:r.reference,scope:r.scope,target:r.target,fields:r.fields,expiresAt:r.expiresAt}:null;
 const coreLink=createHcActualCoreReadClient({environment,verifyLink:admission.verifyLink});
 try{
  const route=createHcCoreProductReadRoute({enabled:true,review:review(release),readCurrentReview:()=>review(readCurrentRelease()),readScope:policy.readScope,readGrant:policy.readGrant,checkAuthorityFence:policy.checkAuthorityFence,coreLink,now});
  return Object.freeze({domainRoutes:[route],rolePolicy:policy,close:coreLink.close});
 }catch(e){coreLink.close();throw e}
}
