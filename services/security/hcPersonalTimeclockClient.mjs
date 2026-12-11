// Reuse the existing server-only scoped HTTPS service credential pattern.
const endpoint='https://timeclock-production-2bfa.up.railway.app/api/timeclock/integrations/personal/operation';
const exact=(x,keys)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const id=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const fields=Object.freeze({read:[],schedule:['from','to'],pto:['from','to'],'clock-in':['requestId','expectedRevision'],'clock-out':['requestId','expectedRevision','entryId','expectedUpdatedAt']});
export function createHcPersonalTimeclockClient({serviceSecret,now=Date.now,fetchImpl=globalThis.fetch}={}){
 if(typeof serviceSecret!=='string'||serviceSecret.length<32||typeof now!=='function'||typeof fetchImpl!=='function')throw Error('TIMECLOCK_TRANSPORT_REQUIRED');
 return Object.freeze({async execute({employeeId,operation,deadline,input}={}){
  const t=now();if(!id(employeeId)||!Object.hasOwn(fields,operation)||!exact(input,fields[operation])||!Number.isSafeInteger(deadline)||deadline<=t||deadline>t+7000)throw Error('TIMECLOCK_OPERATION_DENIED');
  const r=await fetchImpl(endpoint,{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(deadline-t),headers:{authorization:'Bearer '+serviceSecret,'content-type':'application/json',accept:'application/json'},body:JSON.stringify({employeeId,operation,deadline,input})});
  if(!r.ok||now()>=deadline)throw Error('TIMECLOCK_UNAVAILABLE');
  // Bound the response to the existing encrypted browser-session envelope.
  const reader=r.body?.getReader();if(!reader)throw Error('TIMECLOCK_UNAVAILABLE');
  const chunks=[];let n=0;try{for(;;){const x=await reader.read();if(x.done)break;n+=x.value.byteLength;if(n>12000)throw Error('TIMECLOCK_RESPONSE_BOUND');chunks.push(Buffer.from(x.value));}}finally{await reader.cancel().catch(()=>{})}
  const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if(!exact(body,['status','data'])||body.status!=='AUTHORIZED'||!body.data||now()>=deadline)throw Error('TIMECLOCK_UNAVAILABLE');
  const schema=operation==='read'?'hc.timeclock.employee-attendance/1':operation==='schedule'?'hc.timeclock.employee-schedule/1':operation==='pto'?'hc.timeclock.employee-pto/1':null;
  if(schema?body.data.schema!==schema:body.data.status!=='verified'||body.data.requestId!==input.requestId||body.data.operation!==operation)throw Error('TIMECLOCK_RESPONSE_INVALID');
  return body.data;
 }});
}
