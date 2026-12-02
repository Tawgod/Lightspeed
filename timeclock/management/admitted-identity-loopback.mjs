// Owner-side startup composition only. Reuses the exact existing identity listener,
// pool options and canonical PIN hash callback. Not a remote ingress or a new service.
// Never put the attendance DB URL or PIN pepper into the shared tool host.
import {startIdentityLoopback} from './identity-loopback.mjs';
import {buildRestrictedIdentityPoolOptions} from './restricted-identity-pool.mjs';
import {verifyRestrictedIdentityAdmission} from './identity-role-preflight.mjs';

export async function startAdmittedIdentityLoopback({enabled=false,environmentKind,environment={},createPool,pinHash,tls,peerFingerprint,expectedRole,expectedDatabase,employeeSchema,verifyCommissioning,verifyConnection}={}){
 if(enabled!==true||environmentKind!=='test'||environment.HC_SECURE_IDENTITY_ENABLED!=='true')return null;
 if([createPool,pinHash,verifyCommissioning,verifyConnection].some(f=>typeof f!=='function'))throw Error('Reviewed identity composition required');
 const config=Object.freeze({...environment});
 let pool,listener,ending;
 const end=()=>ending??=Promise.resolve().then(()=>pool?.end());
 const check=async phase=>{if(await verifyCommissioning({phase})!==true)throw Error('Identity commissioning unavailable');};
 const evidence=()=>verifyRestrictedIdentityAdmission({pool,expectedRole,expectedDatabase,employeeSchema,verifyConnection});
 try{
  await check('before-pool');
  const options=buildRestrictedIdentityPoolOptions(config);
  if(!options)throw Error('Identity pool unavailable');
  pool=createPool(options);
  if(typeof pool?.query!=='function'||typeof pool?.end!=='function'||!await evidence())throw Error('Restricted identity role not admitted');
  await check('before-listen');
  // Same actual admitted pool; no fallback or second connection pool.
  listener=await startIdentityLoopback({environment:config,createPool:()=>({query:(...args)=>pool.query(...args),end}),pinHash,tls,peerFingerprint});
  if(!listener)throw Error('Identity listener unavailable');
  await check('after-listen');
  let closing;
  const close=()=>closing??=(async()=>{try{await listener.close();}finally{await end();}})();
  // Host calls this on its existing commissioning/currentness lifecycle, not once
  // per ordinary tool operation. A failed check closes this listener and pool.
  return Object.freeze({origin:listener.origin,async verifyReady(){
   if(closing)return false;
   try{await check('before-readiness');if(!await evidence())throw Error('Role unavailable');await check('after-readiness');if(!closing)return true;}catch{}
   await close();return false;
  },close});
 }catch{try{await listener?.close();}finally{await end().catch(()=>{});}throw Error('Admitted identity composition unavailable');}
}
