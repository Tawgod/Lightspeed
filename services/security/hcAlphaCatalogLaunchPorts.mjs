import {alphaWriteOperations} from './hcAlphaWriteContract.mjs';
import {allowDurableLaunchPolicy} from './hcLaunchRolePolicy.mjs';
// Removable Alpha test authorization adapter, not an employee role issuer.
// Only the already-designated Owner's actual employee identity, only when
// explicitly configured and unexpired, only exact, explicitly enabled Alpha operations.
// Existing nonempty durable policy is never overwritten or bypassed.
const tools=['products','scanner','count'],ops=['lookup','selection','detail','references','customerSearch','customerDetail','nameSearch','poList','poDetail','itemBatch','inventory'];
const employee=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x);
export function createAlphaCatalogTestGrant({environment:e,now=Date.now}={}){
 const current=()=>{const until=Date.parse(e.HC_LAUNCH_ALPHA_CATALOG_TEST_UNTIL??'');return e.HC_LAUNCH_PIN_ONLY==='true'&&e.HC_LAUNCH_ALPHA_CATALOG_ENABLED==='true'&&e.HC_LAUNCH_ALPHA_CATALOG_OWNER_TEST==='true'&&employee(e.HC_OWNER_TIMECLOCK_EMPLOYEE_ID)&&Number.isFinite(until)&&now()<until};
 const empty=p=>Array.isArray(p?.tools)&&p.tools.length===0&&Array.isArray(p.operations)&&p.operations.length===0;
 const assigned=(id,p)=>current()&&id===e.HC_OWNER_TIMECLOCK_EMPLOYEE_ID&&empty(p);
 const writeCurrent=()=>e.HC_LAUNCH_ALPHA_WRITE_ENABLED==='true'&&Number.isFinite(Date.parse(e.HC_LAUNCH_ALPHA_WRITE_TEST_UNTIL??''))&&now()<Date.parse(e.HC_LAUNCH_ALPHA_WRITE_TEST_UNTIL);
 const visibleTools=(id,p)=>assigned(id,p)?[...tools,'receiving',...(writeCurrent()?['orders']:[])]:[];
 const durableEnabled=()=>e.HC_LAUNCH_PIN_ONLY==='true'&&e.HC_LAUNCH_ALPHA_CATALOG_ENABLED==='true';
 const allow=q=>durableEnabled()&&allowDurableLaunchPolicy(q)||allowTemporary(q);
 const allowTemporary=({employeeId,permissions,tool,operation})=>assigned(employeeId,permissions)&&(tools.includes(tool)||tool==='orders'&&writeCurrent()||tool==='receiving'&&['poList','poDetail','itemBatch','inventory'].includes(operation))&&ops.includes(operation)&&(!['poList','poDetail','itemBatch'].includes(operation)||tool!=='count')&&(!['customerSearch','customerDetail'].includes(operation)||tool==='orders')&&(operation!=='references'||tool!=='count');
 const allowWrite=q=>durableEnabled()&&e.HC_LAUNCH_ALPHA_WRITE_ENABLED==='true'&&allowDurableLaunchPolicy({...q,write:true})||allowTemporaryWrite(q);
 const allowTemporaryWrite=({employeeId,permissions,tool,operation})=>assigned(employeeId,permissions)&&writeCurrent()&&(operation==='status'?Object.values(alphaWriteOperations).some(x=>x.includes(tool)):Object.hasOwn(alphaWriteOperations,operation)&&alphaWriteOperations[operation].includes(tool));
 return Object.freeze({visibleTools,allow,allowWrite});
}
// One fixed HTTPS service destination; scoped read credential stays on the
// service, no browser or vendor token access. No write method or arbitrary URL.
export function createAlphaCatalogClient({environment:e,fetchImpl=globalThis.fetch}={}){
 if(e?.RAILWAY_PROJECT_ID!=='120de974-f2e8-46be-9a00-8eb8b1be4cc4'||e.RAILWAY_ENVIRONMENT_ID!=='8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c'||e.RAILWAY_SERVICE_ID!=='8ef9adc0-2a4d-46c0-92cf-ba54834e33b5'||!/^[a-f0-9]{64}$/.test(e.HC_CORE_ALPHA_READ_TOKEN??''))throw Error('ALPHA_CORE_UNAVAILABLE');
 const uri='https://lightspeed-api-production-c087.up.railway.app/internal/hc/core/alpha-catalog/v1';
 async function call({operation,input}){
  const r=await fetchImpl(uri,{method:'POST',headers:{authorization:'Bearer '+e.HC_CORE_ALPHA_READ_TOKEN,'content-type':'application/json',accept:'application/json'},body:JSON.stringify({operation,input}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(4300)});
  if(r.status!==200||r.headers.get('content-type')?.split(';')[0]!=='application/json'||!r.headers.get('cache-control')?.includes('no-store')||r.headers.has('set-cookie')){await r.body?.cancel();throw Error('ALPHA_CORE_UNAVAILABLE')}
  const reader=r.body?.getReader();if(!reader)throw Error('ALPHA_CORE_UNAVAILABLE');
  let size=0;const chunks=[];try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>262144){await reader.cancel();throw Error('ALPHA_CORE_UNAVAILABLE')}chunks.push(Buffer.from(value))}}finally{reader.releaseLock()}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
 }
 async function read(q){if(!ops.includes(q?.operation))throw Error('ALPHA_CORE_UNAVAILABLE');return call(q)}
 async function check(){try{const r=await call({operation:'connection',input:{}});return r?.status==='READY'&&r.profile==='hc-alpha-catalog-read/1'&&Object.keys(r).length===2}catch{return false}}
 return Object.freeze({read,check});
}

export function createAlphaWriteClient({environment:e,fetchImpl=globalThis.fetch}={}){
 if(e?.RAILWAY_PROJECT_ID!=='120de974-f2e8-46be-9a00-8eb8b1be4cc4'||e.RAILWAY_ENVIRONMENT_ID!=='8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c'||e.RAILWAY_SERVICE_ID!=='8ef9adc0-2a4d-46c0-92cf-ba54834e33b5'||!/^[a-f0-9]{64}$/.test(e.HC_CORE_ALPHA_WRITE_TOKEN??'')||e.HC_CORE_ALPHA_WRITE_TOKEN===e.HC_CORE_ALPHA_READ_TOKEN)throw Error('ALPHA_WRITE_UNAVAILABLE');
 const uri='https://lightspeed-api-production-c087.up.railway.app/internal/hc/core/alpha-write/v1';
 async function call(q){
  const r=await fetchImpl(uri,{method:'POST',headers:{authorization:'Bearer '+e.HC_CORE_ALPHA_WRITE_TOKEN,'content-type':'application/json',accept:'application/json'},body:JSON.stringify(q),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(6000)});
  if(r.status!==200||r.headers.get('content-type')?.split(';')[0]!=='application/json'||!r.headers.get('cache-control')?.includes('no-store')||r.headers.has('set-cookie')){await r.body?.cancel();throw Error('ALPHA_WRITE_UNAVAILABLE')}
  const reader=r.body?.getReader();if(!reader)throw Error('ALPHA_WRITE_UNAVAILABLE');
  let size=0;const chunks=[];try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>4096){await reader.cancel();throw Error('ALPHA_WRITE_UNAVAILABLE')}chunks.push(Buffer.from(value))}}finally{reader.releaseLock()}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
 }
 async function execute(q){
  if(!(q.operation==='status'||Object.hasOwn(alphaWriteOperations,q.operation)&&alphaWriteOperations[q.operation].includes(q.tool)))throw Error('ALPHA_WRITE_UNAVAILABLE');
  return call({actor:q.actor,tool:q.tool,operation:q.operation,requestId:q.requestId,...(q.operation==='status'?{}:{input:q.input})});
 }
 async function check(){try{const r=await call({operation:'connection',input:{}});return r?.status==='READY'&&r.profile==='hc-alpha-live-write/1'&&Object.keys(r).length===2}catch{return false}}
 return Object.freeze({execute,check});
}
