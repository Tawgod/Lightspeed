// Presentation only. Not a shared provider schema, authorization decision or status engine.
// All input is selected by the fictional host. A missing observation is never zero.
export const dashboardSlots=Object.freeze([
 Object.freeze({id:'open',label:'Open Special Orders',example:18,detail:'Customer orders in progress'}),
 Object.freeze({id:'needs-ordering',label:'Needs Ordering',example:6,detail:'Ready to purchase'}),
 Object.freeze({id:'on-the-way',label:'On the Way',example:8,detail:'Orders in transit'}),
 Object.freeze({id:'preorders',label:'Preorders Active',example:4,detail:'Active campaigns'}),
 Object.freeze({id:'held',label:'Received / Held',example:4,detail:'Awaiting pickup'})
]);
export function dashboardPresentation(input){
 if(input===undefined)return Object.freeze(dashboardSlots.map(s=>Object.freeze({id:s.id,label:s.label,value:String(s.example),detail:'Example '+s.detail,status:'example'})));
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.getPrototypeOf(input)!==Object.prototype||Object.keys(input).some(k=>!dashboardSlots.some(s=>s.id===k)))throw Error('Invalid fictional dashboard presentation');
 return Object.freeze(dashboardSlots.map(s=>{
  const entry=Object.hasOwn(input,s.id)?input[s.id]:{status:'unavailable'};
  if(!entry||typeof entry!=='object'||Array.isArray(entry))throw Error('Invalid fictional metric observation');
  const keys=Object.keys(entry);
  if(entry.status==='unavailable'&&keys.length===1)return Object.freeze({id:s.id,label:s.label,value:'—',detail:'Example unavailable — not zero',status:'unavailable'});
  if(!['example','stale'].includes(entry.status)||keys.length!==2||!Object.hasOwn(entry,'count')||!Number.isSafeInteger(entry.count)||entry.count<0)throw Error('Invalid fictional metric count/status');
  return Object.freeze({id:s.id,label:s.label,value:String(entry.count),detail:entry.status==='stale'?'Stale fictional observation — not current':'Example '+s.detail,status:entry.status});
 }));
}
