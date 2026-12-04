// One-shot, no-secret-output check for the EXISTING configured login caller.
// Run by the authorized Railway custodian inside special-orders-test, never
// deploy this as a service or expose a route. No valid PIN, employee ID, writes,
// database connection, secret copy, limiter reservation, or session creation.
import {pathToFileURL} from 'node:url';
const caller={project:'f7e91de7-43f6-472e-b4ca-46b0623f8e0e',environment:'c562fbb2-8431-4beb-834d-6938b3a2ad10',service:'51d921cd-70e4-47d7-9073-9dca6e83df5b'};
const approvedOrigins=new Set(['https://timeclock-production-2bfa.up.railway.app','http://timeclock.railway.internal','http://timeclock.railway.internal:8080','https://timeclock.railway.internal']);
const configured=x=>typeof x==='string'&&Buffer.byteLength(x)>=32;
export async function checkExistingPinConnection({environment=process.env,fetchImpl=globalThis.fetch}={}){
 const e=environment;
 const result={callerTarget:e.RAILWAY_PROJECT_ID===caller.project&&e.RAILWAY_ENVIRONMENT_ID===caller.environment&&e.RAILWAY_SERVICE_ID===caller.service,
  originMatches:false,scannerEnabled:e.SCANNER_ENABLED==='true',serviceCredentialConfigured:configured(e.SCANNER_SERVICE_SECRET),limiterCredentialConfigured:configured(e.SCANNER_LOGIN_LIMIT_SECRET),legacySessionCredentialConfigured:configured(e.SCANNER_SESSION_SECRET),databaseReferenceConfigured:typeof e.DATABASE_URL==='string'&&e.DATABASE_URL.length>0,health:false,verifyCredentialAccepted:false,authorizeCredentialAccepted:false,staffRouteMounted:false,ready:false};
 // Never transmit a service credential to an unreviewed hostname.
 let root;try{root=new URL(e.SCANNER_TIMECLOCK_ORIGIN);result.originMatches=approvedOrigins.has(root.origin)&&root.pathname==='/'&&!root.username&&!root.password&&!root.search&&!root.hash;}catch{}
 if(!result.callerTarget||!result.originMatches||!result.scannerEnabled||!result.serviceCredentialConfigured||!result.limiterCredentialConfigured||!result.legacySessionCredentialConfigured||!result.databaseReferenceConfigured)return result;
 const port=Number(e.PORT);
 if(!Number.isSafeInteger(port)||port<1||port>65535)return result;
 // Exact no-redirect checks. Only malformed bodies; no PIN guesses.
 const post=async(url,body,secret)=>fetchImpl(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),headers:{'content-type':'application/json',...(secret?{'x-scanner-service-secret':secret}:{})},body:JSON.stringify(body)});
 async function matches(response,status,expected){
  if(response.status!==status)return false;
  // Discard unexpected responses; never print body/identity/credentials.
  if(!response.headers.get('content-type')?.startsWith('application/json'))return false;
  const value=await response.json();
  return expected(value);
 }
 try{
  const response=await fetchImpl(new URL('/health',root),{redirect:'error',signal:AbortSignal.timeout(5000)});
  result.health=await matches(response,200,v=>v?.ok===true&&v?.service==='hobby-corner-timeclock');
  if(!result.health)return result;
  const secret=e.SCANNER_SERVICE_SECRET;
  const verify=await post(new URL('/api/timeclock/integrations/scanner/verify-pin',root),{},secret);
  result.verifyCredentialAccepted=await matches(verify,401,v=>v?.error==='Invalid employee credentials.');
  if(!result.verifyCredentialAccepted)return result;
  const authorize=await post(new URL('/api/timeclock/integrations/scanner/authorize',root),{},secret);
  result.authorizeCredentialAccepted=await matches(authorize,400,v=>v?.error==='Valid employee ID required.');
  if(!result.authorizeCredentialAccepted)return result;
  const staff=await post('http://127.0.0.1:'+port+'/api/staff-auth/session',{},null);
  result.staffRouteMounted=await matches(staff,401,v=>v?.error==='Invalid employee credentials.');
  result.ready=result.staffRouteMounted;
 }catch{} // No exception text, network URLs, or response bodies are disclosed.
 return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const result=await checkExistingPinConnection();console.log(JSON.stringify(result));if(!result.ready)process.exitCode=1;
}
