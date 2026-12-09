// HC Secure admission/replay ports against the existing private PG18 service.
// No schema creation, enrollment writer, policy publisher or credential discovery.
const target={projectId:'120de974-f2e8-46be-9a00-8eb8b1be4cc4',environmentId:'8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c',serviceId:'8ef9adc0-2a4d-46c0-92cf-ba54834e33b5'};
const labels=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const hex=(x,n)=>typeof x==='string'&&new RegExp('^[a-f0-9]{'+n+'}$').test(x);
const links=new Set(['hc-timcorp-web','hc-web-secure','hc-timcorp-secure','hc-secure-orders','hc-orders-secure','hc-gateway-proof']);
const fail=()=>Error('PIN_ADMISSION_UNAVAILABLE');
const number=x=>{const n=typeof x==='string'?Number(x):x;if(!Number.isSafeInteger(n)||n<0)throw fail();return n};
export function createHcPinAdmissionPg({deployment,pool,verifyConnection,tenant='hobby-corner',audience='hc-tools',now=Date.now,pinOnlyLaunch=false}={}){
 if(!Object.keys(target).every(k=>deployment?.[k]===target[k])||tenant!=='hobby-corner'||audience!=='hc-tools'||typeof pool?.connect!=='function'||typeof verifyConnection!=='function'||typeof now!=='function')throw fail();
 const withClient=async f=>{const c=await pool.connect();let bad=false;try{if(await verifyConnection(c)!==true){bad=true;throw fail()}return await f(c)}catch{throw fail()}finally{c.release(bad?fail():undefined)}};
 const get=async(sql,args)=>withClient(async c=>(await c.query(sql,args)).rows[0]??null);
 const project=r=>r&&r.active===true&&hex(r.fingerprint,64)&&[r.site,r.device,r.generation].every(labels)&&number(r.not_after)>now()?Object.freeze({fingerprint:r.fingerprint,active:true,site:r.site,device:r.device,generation:r.generation,notAfter:number(r.not_after)}):null;
 const readEnrollment=async fingerprint=>hex(fingerprint,64)?project(await get('SELECT fingerprint,site,device,generation,active,not_after FROM hc_pin_admission.devices WHERE tenant=$1 AND fingerprint=$2 AND active AND not_after>floor(extract(epoch FROM clock_timestamp())*1000)::bigint',[tenant,fingerprint])):null;
 const resolveLoginBucket=async s=>{if(!s||s.tenant!==tenant||s.audience!==audience||s.environment!=='test'||![s.site,s.device,s.generation].every(labels))return null;
  // Fixed server-owned launch scope, never a browser claim or device row.
  if(pinOnlyLaunch===true&&s.site==='store'&&s.device==='pin-only'&&s.generation==='launch-v1')return 'device:hc-launch-pin-only';
  const r=project(await get('SELECT fingerprint,site,device,generation,active,not_after FROM hc_pin_admission.devices WHERE tenant=$1 AND site=$2 AND device=$3 AND generation=$4 AND active AND not_after>floor(extract(epoch FROM clock_timestamp())*1000)::bigint',[tenant,s.site,s.device,s.generation]));
  // Independent admitted device, collision-free, stable across re-enrollment.
  return r?'device:'+Buffer.from(JSON.stringify([tenant,r.site,r.device])).toString('base64url'):null;
 };
 const verifyLink=async(linkId,kid)=>{if(!links.has(linkId)||linkId==='hc-gateway-proof'||!labels(kid))return false;try{return (await get('SELECT active FROM hc_pin_admission.links WHERE tenant=$1 AND link_id=$2 AND kid=$3 AND active',[tenant,linkId,kid]))?.active===true}catch{return false}};
 const consumeReplay=async({linkId,requestId,expiresAt}={})=>{if(!links.has(linkId)||!hex(requestId,32)||!Number.isSafeInteger(expiresAt))return false;
  try{return await withClient(async c=>{const q=await c.query('INSERT INTO hc_pin_admission.nonces(tenant,namespace,request_id,expires_at) SELECT $1,$2,$3,$4::bigint WHERE $4::bigint>floor(extract(epoch FROM clock_timestamp())*1000)::bigint AND $4::bigint<=floor(extract(epoch FROM clock_timestamp())*1000)::bigint+12000 ON CONFLICT DO NOTHING',[tenant,linkId,requestId,expiresAt]);return q.rowCount===1})}catch{return false}
 };
 const preflight=async()=>{try{if(pinOnlyLaunch===true)return (await get('SELECT 1 AS ready FROM hc_pin_admission.links WHERE tenant=$1 AND link_id=$2 AND active',[tenant,'hc-timcorp-secure']))?.ready===1;const r=await get('SELECT count(*)::int AS count FROM hc_pin_admission.devices WHERE tenant=$1 AND active AND not_after>floor(extract(epoch FROM clock_timestamp())*1000)::bigint',[tenant]);return Number.isInteger(r?.count)&&r.count>0}catch{return false}};
 return Object.freeze({readEnrollment,resolveLoginBucket,verifyLink,consumeReplay,preflight,
  consumeNonce:(nonce,expiresAt)=>consumeReplay({linkId:'hc-gateway-proof',requestId:nonce,expiresAt})});
}
