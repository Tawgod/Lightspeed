const endpoint='https://timeclock-production-2bfa.up.railway.app/api/timeclock/integrations/scanner/';
const employeeId=x=>Number.isSafeInteger(Number(x))&&Number(x)>0&&String(Number(x))===String(x);
const name=x=>typeof x==='string'&&x.trim().length>0&&x.trim().length<=100&&!/[\x00-\x1f\x7f]/.test(x)?x.trim():null;

// Security-to-Timeclock adapter. The scanner service secret stays in the
// Security runtime and is never forwarded to or returned to a browser.
export function createHcTimeclockPinVerifier({serviceSecret,fetchImpl=globalThis.fetch}={}){
 if(typeof serviceSecret!=='string'||serviceSecret.length<32||typeof fetchImpl!=='function')throw Error('TIMECLOCK_PIN_VERIFIER_REQUIRED');
 async function call(route,payload){
  try{
   const r=await fetchImpl(endpoint+route,{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(7000),headers:{'content-type':'application/json','accept':'application/json','x-scanner-service-secret':serviceSecret},body:JSON.stringify(payload)});
   if(!r.ok)return null;
   const x=await r.json(),e=x?.employee;
   if(!e||!employeeId(String(e.id))||!name(e.name))return null;
   return {employeeId:String(e.id),name:name(e.name)};
  }catch{return null}
 }
 return Object.freeze({
  verifyPin:async pin=>typeof pin==='string'&&/^\d{4}$/.test(pin)?call('verify-pin',{pin}):null,
  verifyActiveEmployee:async id=>employeeId(id)?call('authorize',{employeeId:Number(id)}):null
 });
}
