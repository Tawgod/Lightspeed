// WEB-02 declarative preview only; never represents employee authorization.
import {createTimeclockDemo,demoEmployees,displayPunch} from './web-prototype.mjs';
export function createTimeclockFixtureMounts(sourceRevision){
 if(typeof sourceRevision!=='string'||!/^[0-9a-f]{40}$/.test(sourceRevision))throw Error('Exact Timeclock source revision required');
 const model=createTimeclockDemo(),columns=['Employee','Clock in (CT)','Clock out (CT)','Unpaid break','Status'];
 const rows=employeeId=>model.history(employeeId,'2027-01-16','2027-01-22').map(e=>[demoEmployees.find(x=>x.id===e.employeeId).name,displayPunch(e.clockIn),displayPunch(e.clockOut),String(e.breakMinutes)+' min',e.clockOut===null?'Open':e.needsReview?'Needs review':'Closed']);
 const common={sourceRevision,mode:'fictional-only',columns};
 return [{...common,routeId:'timeclock',owner:'Timeclock',rows:rows('42'),controls:['Date filter','Report incorrect punch'],hint:'Fictional employee history only. Interactive page candidate is separate; no real login or data.'},{...common,routeId:'attendance',owner:'Timeclock + Admin',rows:rows(null),controls:['Add entry','Edit entry','Payroll preview','Export CSV'],hint:'Fictional attendance administration only. Interactive page candidate is separate; no real saves, permission grants or finalized payroll.'}];
}
