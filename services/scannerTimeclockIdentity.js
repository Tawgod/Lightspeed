// Backend-only bridge to Timeclock employee PINs and scanner permissions.
export function createTimeclockScannerIdentity({baseUrl,serviceSecret,fetchImpl=globalThis.fetch,timeoutMs=6000}={}){
  if(!baseUrl || !serviceSecret || serviceSecret.length<32)throw new Error('Scanner Timeclock integration not configured.');
  const root=new URL(baseUrl);
  if(!['https:','http:'].includes(root.protocol)||root.username||root.password||root.search||root.hash||root.pathname!=='/'){
    throw new Error('Invalid Timeclock service origin.');
  }
  if(root.protocol==='http:'&&!(/^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(root.hostname)||root.hostname.endsWith('.railway.internal'))){
    throw new Error('Unencrypted Timeclock requests require a private service origin.');
  }
  async function request(endpoint,payload,options={}){
    const bound=options.timeoutMs===undefined?timeoutMs:options.timeoutMs;
    if(!Number.isSafeInteger(bound)||bound<100||bound>timeoutMs)throw new Error('Invalid Timeclock request bound');
    const response=await fetchImpl(new URL(endpoint,root),{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(bound),
      headers:{'Content-Type':'application/json','Accept':'application/json','x-scanner-service-secret':serviceSecret,...(options.employmentGeneration===true?{'x-hc-employment-generation':'1'}:{})},
      body:JSON.stringify(payload)
    });
    if(!response.ok)throw Object.assign(new Error('Timeclock employee verification denied.'),{status:response.status===401?401:response.status===403?403:503});
    const data=await response.json();
    if(!data?.employee?.id || typeof data.employee.canLookup!=='boolean'||typeof data.employee.canApprove!=='boolean')throw new Error('Invalid Timeclock identity response.');
    if(options.employmentGeneration===true&&!(typeof data.employee.employmentGeneration==='string'&&/^tc1-[a-f0-9]{64}$/.test(data.employee.employmentGeneration)))throw new Error('Employee currentness unavailable.');
    return {...(options.employmentGeneration===true?{employmentGeneration:data.employee.employmentGeneration}:{}),id:data.employee.id,name:data.employee.name,canLookup:data.employee.canLookup,canApprove:data.employee.canApprove,role:typeof data.employee.role==='string'?data.employee.role:null,permissionSource:typeof data.employee.permissionSource==='string'?data.employee.permissionSource:'read_only',permissionReason:typeof data.employee.permissionReason==='string'?data.employee.permissionReason:null};
  }
  return {
    verifyPin:(pin,options)=>request('/api/timeclock/integrations/scanner/verify-pin',{pin},options),
    authorize:(employeeId,options)=>request('/api/timeclock/integrations/scanner/authorize',{employeeId},options)
  };
}
