// Common browser consumer of the ACTUAL PIN session. No identity issuer,
// authorization decisions, stored tokens or vendor credentials. Existing
// tool IDs are literal navigation identifiers, not permission grants.
export const sharedToolPaths=Object.freeze({
 products:'/tools/product-manager',scanner:'/tools/product-scanner',count:'/tools/inventory-counting',
 orders:'/tools/special-orders',preorders:'/tools/preorders',receiving:'/tools/receiving',
 'gw-preorders':'/tools/gw-preorders',ordering:'/tools/ordering',rewards:'/tools/rewards',
 split:'/tools/split-recall',downloads:'/downloads',timeclock:'/timeclock',
 schedule:'/employee/schedule',pto:'/employee/pto','pay-history':'/employee/pay-history',
 admin:'/admin',employees:'/admin/employees',permissions:'/admin/permissions',attendance:'/admin/timeclock',
 payroll:'/admin/payroll',settings:'/admin/settings',system:'/admin/system-status'
});
// Labels remain a public no-PIN tool; its future protected data requests
// require separate server-side scope, never an implied permission.
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const options=Object.freeze({cache:'no-store',credentials:'same-origin',redirect:'error'});
const pathOk=path=>typeof path==='string'&&path.length<=4096&&!/[#\\\x00-\x20\x7f]/.test(path)&&/^\/api\/hc\/v1\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(path.split('?')[0]);
export function createSharedToolSession({tool,basePath='',fetchImpl=globalThis.fetch,checkIntervalMs=30000,documentRef=globalThis.document,windowRef=globalThis.window,now=Date.now}={}){
 if(!Object.hasOwn(sharedToolPaths,tool)||!['','/HobbyCorner'].includes(basePath)||typeof fetchImpl!=='function'||!Number.isSafeInteger(checkIntervalMs)||checkIntervalMs<1000||checkIntervalMs>60000||typeof now!=='function')throw TypeError('Exact shared tool context required');
 const prefix=basePath+sharedToolPaths[tool],sessionPath=basePath+'/private/session';
 let active=true,identity=null,deadline=null,timer=null,expiryTimer=null,epoch=0,inflight=null,scheduled=false,status='CHECKING';const listeners=new Set(),detach=[];
 const clear=()=>{clearTimeout(timer);clearTimeout(expiryTimer);timer=null;expiryTimer=null};
 const invalidate=(reason='SESSION_REQUIRED')=>{if(!active)return;active=false;status=['SESSION_REQUIRED','TOOL_DENIED','DEVICE_DENIED','UNAVAILABLE'].includes(reason)?reason:'SESSION_REQUIRED';epoch++;identity=null;deadline=null;clear();for(const fn of detach.splice(0))fn();for(const fn of [...listeners]){try{fn()}catch{}}listeners.clear()};
 const expired=()=>deadline!==null&&now()>=deadline;
 function armExpiry(){clearTimeout(expiryTimer);expiryTimer=null;if(deadline!==null){const wait=deadline-now();if(wait<=0){invalidate();return}expiryTimer=setTimeout(()=>{if(expired())invalidate();else armExpiry()},Math.min(wait,2147483647));expiryTimer?.unref?.()}}
 function check(){
  if(!active||expired()){invalidate();return Promise.resolve(false)}
  if(inflight)return inflight;
  const e=epoch;const work=(async()=>{try{const r=await fetchImpl(sessionPath,options);if(!active||e!==epoch)return false;if(!r.ok){invalidate(r.status===401?'SESSION_REQUIRED':r.status===403?'DEVICE_DENIED':'UNAVAILABLE');return false}const p=await r.json(),s=p?.session;
   if(!active||e!==epoch||p.status!=='AUTHENTICATED'||!Array.isArray(s?.tools)||!s.tools.every(id)||!id(s.employeeId)||identity!==null&&identity!==s.employeeId||!Number.isSafeInteger(s.idleUntil)||!Number.isSafeInteger(s.expiresAt)||s.idleUntil>s.expiresAt||s.idleUntil<=now())throw Error();
   if(!s.tools.includes(tool)){invalidate('TOOL_DENIED');return false}
   identity=s.employeeId;deadline=s.idleUntil;status='READY';armExpiry();return active
  }catch{invalidate('UNAVAILABLE');return false}})();inflight=work;work.finally(()=>{if(inflight===work)inflight=null});return work
 }
 const visible=()=>documentRef?.visibilityState!=='hidden';
 function next(){if(!active||!scheduled||timer!==null||!visible())return;timer=setTimeout(async()=>{timer=null;if(await check())next()},Math.max(30000,checkIntervalMs));timer?.unref?.()}
 // Opt-in low-frequency visible-screen revalidation, never one-second polling.
 // Browser status is passive; it cannot renew the server's inactivity window.
 function schedule(){if(!active||scheduled)return;scheduled=true;
  const resume=()=>{if(!active)return;if(!visible()){clearTimeout(timer);timer=null;return}void check().then(ok=>{if(ok)next()})};
  const restored=e=>{if(e.persisted)resume()};
  for(const [target,event,handler] of [[documentRef,'visibilitychange',resume],[windowRef,'pageshow',restored]])if(typeof target?.addEventListener==='function'){target.addEventListener(event,handler);detach.push(()=>target.removeEventListener(event,handler))}
  next()
 }
 async function get(path){
  if(expired())invalidate();if(!active||identity===null)throw Error('SESSION_REQUIRED');
  if(!pathOk(path))throw Error('INVALID_SHARED_PATH');
  const e=epoch;let r;
  try{r=await fetchImpl(prefix+path,options);if([401,403,503].includes(r.status)){invalidate();throw Error('SESSION_REQUIRED')}const body=await r.json();if(!active||epoch!==e||expired()){invalidate();throw Error('SESSION_REQUIRED')}return {status:r.status,body}}catch(err){if(!active)throw Error('SESSION_REQUIRED');throw err}
 }
 async function logout(){invalidate();const r=await fetchImpl(sessionPath+'/logout',{...options,method:'POST',headers:{'X-HC-Action':'1'}});if(!r.ok)throw Error('SIGNOUT_UNCONFIRMED')}
 function onSessionInvalidated(fn){if(typeof fn!=='function')throw TypeError('Invalid listener');if(!active){fn();return ()=>{}}listeners.add(fn);return ()=>listeners.delete(fn)}
 // Typed same-origin mutation/receipt requests. Do not retry automatically or
 // turn an unavailable outcome into a success. The browser supplies no actor.
 async function mutationCall(path,body){
  if(expired())invalidate();if(!active||identity===null)throw Error('SESSION_REQUIRED');
  const e=epoch,r=await fetchImpl(prefix+path,{...options,...(body===undefined?{}:{method:'POST',headers:{'content-type':'application/json','X-HC-Action':'1'},body:JSON.stringify(body)})});
  if([401,403].includes(r.status)){invalidate();throw Error('SESSION_REQUIRED')}
  const result=await r.json();
  if(!active||epoch!==e||expired()){invalidate();throw Error('SESSION_REQUIRED')}
  return {status:r.status,body:result};
 }
 const writeId=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
 function mutate(command){
  const productOps=['product.create','product.retail','product.name','product.sku','product.codes','product.description','product.brand','product.category','product.supplier'];
  const ops={products:productOps,scanner:productOps,orders:[...productOps,'customer.create']};
  if(!command||Object.keys(command).length!==3||!['operation','requestId','input'].every(k=>Object.hasOwn(command,k))||!ops[tool]?.includes(command.operation)||!writeId(command.requestId)||!command.input||typeof command.input!=='object'||JSON.stringify(command).length>4096)throw Error('INVALID_MUTATION');
  return mutationCall('/api/hc/v1/mutations',command);
 }
 function mutationStatus(requestId){
  if(!['products','scanner','orders'].includes(tool)||!writeId(requestId))throw Error('INVALID_MUTATION');
  return mutationCall('/api/hc/v1/mutations/'+requestId);
 }
 return Object.freeze({check,schedule,get,mutate,mutationStatus,logout,invalidate,onSessionInvalidated,getStatus:()=>status});
}
