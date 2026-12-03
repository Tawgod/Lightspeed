// Shared browser integration. Security owns session and permissions; Core owns
// API authorization. This module is never an identity or operation-grant issuer.
const slugs=Object.freeze({products:'product-manager',scanner:'product-scanner',count:'inventory-counting'});
export function createSharedToolSession({tool,basePath='',fetchImpl=globalThis.fetch,checkIntervalMs=1000}={}){
 if(!Object.hasOwn(slugs,tool)||!['','/HobbyCorner'].includes(basePath)||typeof fetchImpl!=='function'||!Number.isSafeInteger(checkIntervalMs)||checkIntervalMs<1000||checkIntervalMs>60000)throw TypeError('Exact shared tool context required');
 const prefix=basePath+'/tools/'+slugs[tool],sessionPath=basePath+'/private/session';
 let active=true,identity=null,timer=null,epoch=0;const listeners=new Set();
 const invalidate=()=>{if(!active)return;active=false;epoch++;clearTimeout(timer);for(const fn of [...listeners]){try{fn()}catch{}}listeners.clear()};
 const options={cache:'no-store',credentials:'same-origin',redirect:'error'};
 async function check(){
  if(!active)return false;
  const e=epoch;
  try{const r=await fetchImpl(sessionPath,options);if(!r.ok)throw Error();const s=(await r.json()).session;if(!active||e!==epoch||!s?.tools?.includes(tool)||typeof s.employeeId!=='string'||!s.employeeId||identity!==null&&identity!==s.employeeId)throw Error();identity=s.employeeId;return true}catch{invalidate();return false}
 }
 function schedule(){if(!active||timer!==null)return;timer=setTimeout(async()=>{timer=null;if(await check())schedule()},checkIntervalMs)}
 async function get(path){
  if(!active||identity===null)throw Error('SESSION_REQUIRED');
  if(typeof path!=='string'||!path.startsWith('/api/hc/v1/')||path.length>4096||/[#\\\x00-\x20]/.test(path))throw Error('INVALID_SHARED_PATH');
  const raw=path.split('?')[0];
  // Literal, non-traversing route segments; encoded query values remain valid.
  if(!/^\/api\/hc\/v1\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(raw))throw Error('INVALID_SHARED_PATH');
  const e=epoch;let r;
  try{r=await fetchImpl(prefix+path,options);if([401,403,503].includes(r.status)){invalidate();throw Error('SESSION_REQUIRED')}const body=await r.json();if(!active||epoch!==e)throw Error('SESSION_REQUIRED');return {status:r.status,body}}catch(err){if(!active)throw Error('SESSION_REQUIRED');throw err}
 }
 async function logout(){try{await fetchImpl(sessionPath+'/logout',{...options,method:'POST',headers:{'X-HC-Action':'1'}})}finally{invalidate()}}
 function onSessionInvalidated(fn){if(typeof fn!=='function')throw TypeError('Invalid listener');if(!active){fn();return ()=>{}}listeners.add(fn);return ()=>listeners.delete(fn)}
 return Object.freeze({check,schedule,get,logout,invalidate,onSessionInvalidated});
}
