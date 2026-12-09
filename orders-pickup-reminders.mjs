// Read-side reminder selection. Only complete current owner projections may
// authorize a preview; the existing notification owner rechecks under claim.
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const utc=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(y=>Object.hasOwn(x,y));
const states=['NEVER_NOTIFIED','ACCEPTED','FAILED','PENDING','UNKNOWN','SKIPPED'];
export function pickupReminderRows(snapshot,now=Date.now()){
 if(!exact(snapshot,['complete','revision','observedAt','rows'])||snapshot.complete!==true||!id(snapshot.revision)||!utc(snapshot.observedAt)||!Number.isSafeInteger(now)||now-Date.parse(snapshot.observedAt)<0||now-Date.parse(snapshot.observedAt)>60000||!Array.isArray(snapshot.rows)||snapshot.rows.length>2000)throw Error('Current pickup history unavailable');
 const seen=new Set();
 return snapshot.rows.map(r=>{
  if(!exact(r,['orderId','itemId','customerId','eventId','revision','readyAt','remaining','status','lastNotificationAt','notificationState','notificationId'])||![r.orderId,r.itemId,r.customerId,r.eventId,r.revision].every(id)||seen.has(r.itemId)||!utc(r.readyAt)||Date.parse(r.readyAt)>now||!Number.isSafeInteger(r.remaining)||r.remaining<1||!['RECEIVED','HELD','CUSTOMER_NOTIFIED'].includes(r.status)||!states.includes(r.notificationState)||!(r.lastNotificationAt===null||utc(r.lastNotificationAt)&&Date.parse(r.lastNotificationAt)<=now)||!(r.notificationId===null||id(r.notificationId))||(r.notificationState==='NEVER_NOTIFIED'?(r.notificationId!==null||r.lastNotificationAt!==null):r.notificationId===null))throw Error('Invalid pickup history');
  seen.add(r.itemId);
  return {...r,daysWaiting:Math.floor((now-Date.parse(r.readyAt))/86400000),action:r.notificationState==='ACCEPTED'?'reminder':r.notificationState==='NEVER_NOTIFIED'?'initial':r.notificationState==='FAILED'?'review-retry':r.notificationState==='UNKNOWN'||r.notificationState==='PENDING'?'inspect':'manual-follow-up'};
 });
}
export function selectPickupReminder({snapshot,orderId,itemIds,now=Date.now()}={}){
 if(!id(orderId)||!Array.isArray(itemIds)||itemIds.length<1||itemIds.length>50||!itemIds.every(id)||new Set(itemIds).size!==itemIds.length)throw Error('Select exact outstanding items');
 const rows=pickupReminderRows(snapshot,now),selected=itemIds.map(i=>rows.find(r=>r.itemId===i&&r.orderId===orderId));
 if(selected.some(r=>!r)||new Set(selected.map(r=>r.customerId)).size!==1||selected.some(r=>!['initial','reminder'].includes(r.action)))throw Error('Inspect or review unresolved notifications separately');
 return {orderId,customerId:selected[0].customerId,revision:snapshot.revision,items:selected.map(r=>({itemId:r.itemId,eventId:r.eventId,revision:r.revision,remaining:r.remaining,notificationId:r.notificationId,action:r.action})),requiresCurrentClaim:true,orderMutationAllowed:false};
}
