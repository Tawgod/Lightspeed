// Exact scoped service transport using the existing Alpha server-to-server
// bearer pattern. No browser PIN, employee selection, session issuer or admin
// secret. Enable only after Security binds its existing personal-session lease.
import {timingSafeEqual} from 'node:crypto';
import {createEmployeeTimeclockOwner} from './employee-timeclock-owner.mjs';
import {isCanonicalId} from './attendance-validation.mjs';
const exact=(x,keys)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const path='/api/timeclock/integrations/personal/operation';
const ops=new Set(['read','schedule','pto','clock-in','clock-out']);
const effect=op=>op==='read'?'employee-timeclock-self-read':op==='schedule'?'employee-schedule-self-read':op==='pto'?'employee-pto-self-read':'employee-timeclock-'+op;
export function mountEmployeeTimeclockHttp({app,pool,environment=process.env,now=Date.now}={}){
 if(environment.HC_PERSONAL_TIMECLOCK_ENABLED!=='true')return false;
 const secret=environment.HC_PERSONAL_TIMECLOCK_SERVICE_SECRET;
 if(typeof secret!=='string'||secret.length<32||secret===environment.SCANNER_SERVICE_SECRET||secret===environment.TIMECLOCK_ADMIN_SECRET)throw Error('Scoped personal Timeclock service credential required');
 const expected=Buffer.from('Bearer '+secret),contexts=new WeakSet();
 const owner=createEmployeeTimeclockOwner({pool,now,environment:'test',enableRoutinePunches:environment.HC_PERSONAL_TIMECLOCK_PUNCH_ENABLED==='true',
  resolveActor:c=>contexts.has(c)&&now()<c.deadline?c.employeeId:null,
  verifyAuthority:({admittedContext:c,decision})=>contexts.has(c)&&now()<c.deadline&&decision.employeeId===c.employeeId&&decision.effect===effect(c.operation)});
 app.post(path,async(req,res)=>{
  res.set('Cache-Control','no-store');
  const auth=Buffer.from(String(req.get('authorization')??''));
  if(auth.length!==expected.length||!timingSafeEqual(auth,expected)||req.get('origin')||req.get('cookie'))return res.status(403).json({status:'DENIED'});
  const x=req.body,t=now();
  if(!exact(x,['employeeId','operation','deadline','input'])||!isCanonicalId(x.employeeId)||!ops.has(x.operation)||!Number.isSafeInteger(x.deadline)||x.deadline<=t||x.deadline>t+10000)return res.status(400).json({status:'INVALID'});
  const fields=x.operation==='read'?[]:x.operation==='schedule'||x.operation==='pto'?['from','to']:x.operation==='clock-in'?['requestId','expectedRevision']:['requestId','expectedRevision','entryId','expectedUpdatedAt'];
  if(!exact(x.input,fields))return res.status(400).json({status:'INVALID'});
  const context=Object.freeze({employeeId:x.employeeId,operation:x.operation,deadline:x.deadline});contexts.add(context);
  try{
   const args={...x.input,admittedContext:context};
   const data=x.operation==='read'?await owner.read(args):x.operation==='schedule'?await owner.schedule(args):x.operation==='pto'?await owner.pto(args):await owner.punch({...args,operation:x.operation});
   if(now()>=context.deadline)return res.status(503).json({status:'UNAVAILABLE'});
   return res.json({status:'AUTHORIZED',data});
  }catch{return res.status(503).json({status:'UNAVAILABLE'})}finally{contexts.delete(context)}
 });
 return true;
}
