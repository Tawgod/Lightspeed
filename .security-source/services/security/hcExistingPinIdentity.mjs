// Compatibility adapter over the existing Timeclock PIN-only client and the
// existing caller's durable limiter. No new credential, database, role or grant.
const id=x=>{const v=typeof x==='number'&&Number.isSafeInteger(x)&&x>0?String(x):x;return typeof v==='string'&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n?v:null;};
const unavailable=()=>({status:'UNAVAILABLE'});
const denied=()=>({status:'NOT_VERIFIED'});
const generation=x=>typeof x==='string'&&/^tc1-[a-f0-9]{64}$/.test(x);
const verified=(e,g)=>({status:'VERIFIED',employee:{id:e,active:true,employeeNumber:null,...(generation(g)?{employmentGeneration:g}:{})}});
const atom=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(x);
export function createHcExistingPinIdentity({enabled=false,legacyIdentity,reserveLogin,verifyCaller,requireGeneration=false}={}){
 if(enabled!==true)return null;
 const combined=typeof legacyIdentity?.reserveAndVerifyPin==='function';
 if(![legacyIdentity?.authorize,verifyCaller].every(f=>typeof f==='function')||!combined&&![legacyIdentity?.verifyPin,reserveLogin].every(f=>typeof f==='function'))throw TypeError('Existing PIN verifier, durable limiter and admitted caller required');
 return Object.freeze({
  async verifyPinOnly(pin,scope){
   if(typeof pin!=='string'||!/^\d{4}$/.test(pin))return denied();
   if(!scope||scope.environment!=='test'||!['tenant','site','device','audience','generation'].every(k=>atom(scope[k])))return unavailable();
   try{
    if(await verifyCaller()!==true)return unavailable();
    if(combined){
     const result=await legacyIdentity.reserveAndVerifyPin(pin,{...scope});
     if(await verifyCaller()!==true)return unavailable();
     if(result?.status==='RATE_LIMITED')return {status:'RATE_LIMITED'};
     if(result?.status==='NOT_VERIFIED')return denied();
     const canonical=id(result?.employee?.id);
     return result?.status==='VERIFIED'&&canonical&&result.employee.canLookup===true&&(!requireGeneration||generation(result.employee.employmentGeneration))?verified(canonical,result.employee.employmentGeneration):unavailable();
    }
    // Reserve using existing global and PIN buckets; address bucket uses
    // server-owned device identity, not a browser supplied IP/header.
    const allowed=await reserveLogin({pin,ip:'device:'+scope.tenant+':'+scope.site+':'+scope.device});
    if(allowed===false)return {status:'RATE_LIMITED'};
    if(allowed!==true||await verifyCaller()!==true)return unavailable();
    const employee=await legacyIdentity.verifyPin(pin),canonical=id(employee?.id);
    if(!canonical||employee.canLookup!==true||await verifyCaller()!==true)return unavailable();
    return requireGeneration&&!generation(employee.employmentGeneration)?unavailable():verified(canonical,employee.employmentGeneration);
   }catch(e){return e?.status===401?denied():unavailable();}
  },
  async checkActive(employeeId){
   if(id(employeeId)!==employeeId)return unavailable();
   try{
    if(await verifyCaller()!==true)return unavailable();
    const employee=await legacyIdentity.authorize(employeeId);
    if(id(employee?.id)!==employeeId||employee.canLookup!==true||await verifyCaller()!==true)return unavailable();
    return requireGeneration&&!generation(employee.employmentGeneration)?unavailable():verified(employeeId,employee.employmentGeneration);
   }catch{return unavailable();} // 403 may also mean transport denial; never assert inactive.
  }
 });
}
