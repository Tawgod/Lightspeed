// Notification action planner only. Existing owner queue/claim/receipt and
// Admin settings own actual delivery. Never dispatch or change order state here.
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(y=>Object.hasOwn(x,y));
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const snow=x=>typeof x==='string'&&/^[1-9]\d{16,19}$/.test(x)&&BigInt(x)<=18446744073709551615n;
const types=['special-order-item','preorder-allocation'];
const deny=reason=>({allowed:false,reason});
export function planItemNotification({item,notification,action,settings,now=Date.now()}={}){
 if(!exact(item,['type','id','customerId','eventId','revision','ready','remaining','discordId'])||!types.includes(item.type)||![item.id,item.customerId,item.eventId,item.revision].every(id)||typeof item.ready!=='boolean'||!Number.isSafeInteger(item.remaining)||item.remaining<0)return deny('INVALID_ITEM');
 if(!item.ready||item.remaining===0)return deny('NOT_READY');
 if(!['initial','retry','reminder'].includes(action))return deny('INVALID_ACTION');
 if(action==='initial'?notification!==null:!exact(notification,['id','itemType','itemId','customerId','eventId','revision','mode','channel','status','receipt','failureClass','retryAt'])||![notification.id,notification.revision].every(id)||notification.itemType!==item.type||notification.itemId!==item.id||notification.customerId!==item.customerId||notification.eventId!==item.eventId||notification.channel!=='DISCORD_READY')return deny('HISTORY_MISMATCH');
 if(!exact(settings,['verified','mode','revision','destination'])||settings.verified!==true||!id(settings.revision)||!['normal','test'].includes(settings.mode)||(notification!==null&&settings.mode!==notification.mode))return deny('SETTINGS_UNAVAILABLE');
 const destination=settings.mode==='test'?settings.destination:item.discordId;
 if(!snow(destination)||settings.mode==='normal'&&settings.destination!==null)return deny('MISSING_DESTINATION');
 if(!Number.isSafeInteger(now)||now<0)return deny('INVALID_CLOCK');
 if(action==='initial'){
  // Null is only supplied after a complete owner-side history read for this event.
 }else if(action==='retry'){
  if(notification.status!=='FAILED'||notification.receipt!==null||!['REJECTED','RATE_LIMITED'].includes(notification.failureClass))return deny('INSPECT_OR_REVIEW_REQUIRED');
  if(notification.failureClass==='RATE_LIMITED'&&(!Number.isSafeInteger(notification.retryAt)||notification.retryAt>now))return deny('RETRY_LATER');
 }else{
  if(notification.status!=='ACCEPTED'||!snow(notification.receipt)||notification.failureClass!==null)return deny('INSPECT_OR_REVIEW_REQUIRED');
 }
 // Fresh explicit reminder is not a replay of a delivered attempt. The owner
 // must reserve a new durable action key and lock/recheck source and destination.
 return {allowed:true,action,source:{type:item.type,id:item.id,eventId:item.eventId,revision:item.revision,customerId:item.customerId},original:notification===null?null:{id:notification.id,revision:notification.revision},mode:settings.mode,settingsRevision:settings.revision,destination,quantity:item.remaining,requiresAtomicClaim:true,orderMutationAllowed:false};
}
// Classification requires actual provider proof. A timeout/5xx or malformed
// acceptance may follow delivery; inspect rather than resend.
export function classifyNotificationOutcome({status,receipt=null,retryAfterMs=null,now=Date.now()}={}){
 if(Number.isInteger(status)&&status>=200&&status<300&&snow(receipt))return {state:'ACCEPTED',receipt,retryAllowed:false};
 if(status===429&&receipt===null&&Number.isSafeInteger(retryAfterMs)&&retryAfterMs>=0&&Number.isSafeInteger(now)&&now>=0&&Number.isSafeInteger(now+retryAfterMs))return {state:'FAILED',failureClass:'RATE_LIMITED',retryAt:now+retryAfterMs,retryAllowed:false};
 if([400,401,403,404].includes(status)&&receipt===null)return {state:'FAILED',failureClass:'REJECTED',retryAllowed:false};
 return {state:'UNKNOWN',retryAllowed:false};
}
