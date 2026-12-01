// Server-only client for the accepted Timeclock identity adapter. Not a session or permission authority.
import {request} from 'node:https';
const base='/api/timeclock/integrations/hc-secure/';
const unavailable=()=>Object.freeze({status:'UNAVAILABLE'});
const denied=()=>Object.freeze({status:'NOT_VERIFIED'});
const inactive=()=>Object.freeze({status:'INACTIVE'});
const id=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const exact=(x,keys)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const material=x=>typeof x==='string'&&x.length>0?x:Buffer.isBuffer(x)&&x.length>0?Buffer.from(x):null;
export function createHcInstoreTimeclockClient({enabled=false,origin,ca,cert,key,credential,audience,deadlineMs=4500}={}){
 let url;
 try{url=new URL(origin);}catch{}
 const tls={ca:material(ca),cert:material(cert),key:material(key),rejectUnauthorized:true};
 const ready=enabled===true&&url?.protocol==='https:'&&origin===url.origin&&!url.username&&!url.password&&
  Object.values(tls).every(Boolean)&&typeof credential==='string'&&/^[\x21-\x7e]{32,512}$/.test(credential)&&
  typeof audience==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(audience)&&Number.isInteger(deadlineMs)&&deadlineMs>=100&&deadlineMs<=5000;
 async function call(operation,employeeId,pin){
  if(!ready)return unavailable();
  if(!id(employeeId)||(operation==='verify-pin'&&(typeof pin!=='string'||!/^\d{4}$/.test(pin))))return denied();
  const body=JSON.stringify(operation==='verify-pin'?{employeeId,pin}:{employeeId});
  return new Promise(resolve=>{
   let req,timer,done=false;
   const finish=result=>{if(done)return;done=true;clearTimeout(timer);req?.destroy();resolve(result);};
   try{
    req=request(new URL(base+operation,url),{...tls,agent:false,method:'POST',headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body),'x-hc-identity-credential':credential,'x-hc-identity-audience':audience}},res=>{
     if(res.headers['cache-control']!=='no-store'||res.headers['content-type']!=='application/json'||res.headers['content-encoding']||![200,403].includes(res.statusCode))return finish(unavailable());
     let n=0;const chunks=[];
     res.on('data',chunk=>{n+=chunk.length;if(n>1024)return finish(unavailable());chunks.push(chunk);});
     res.on('error',()=>finish(unavailable()));res.on('aborted',()=>finish(unavailable()));
     res.on('end',()=>{
      try{
       const raw=Buffer.concat(chunks).toString('utf8'),value=JSON.parse(raw);
       if(JSON.stringify(value)!==raw)return finish(unavailable());
       // Legacy authorize denials conflate throttling, DB failure and inactive.
       // Only the authenticated explicit inactive observation can revoke a session.
       if(res.statusCode===403)return finish(operation==='verify-pin'&&exact(value,['error'])&&value.error==='Employee verification denied.'?denied():unavailable());
       const e=value?.employee;
       if(!exact(value,['employee'])||!exact(e,['id','active','employeeNumber'])||e.id!==employeeId||typeof e.active!=='boolean'||e.employeeNumber!==null)return finish(unavailable());
       if(e.active===false)return finish(operation==='authorize'?inactive():unavailable());
       return finish(Object.freeze({status:'VERIFIED',employee:Object.freeze({id:e.id,active:true,employeeNumber:null})}));
      }catch{return finish(unavailable());}
     });
    });
    req.on('error',()=>finish(unavailable()));
    timer=setTimeout(()=>finish(unavailable()),deadlineMs);
    req.end(body);
   }catch{finish(unavailable());}
  });
 }
 return Object.freeze({verifyPin:(employeeId,pin)=>call('verify-pin',employeeId,pin),checkActive:employeeId=>call('authorize',employeeId)});
}
