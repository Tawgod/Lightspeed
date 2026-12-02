// Orders-side consumer proposal for centrally admitted notification settings.
// No settings storage, permission registry, bot, queue mutation or send.
// Host supplies current authorized snapshots and independently verified targets.
export const orderNotificationEvents=Object.freeze([
 'special-order.ready','special-order.ready-review','preorder.announcement',
 'preorder.ready','gw-preorder.announcement','gw-preorder.confirmation','gw-preorder.update',
 'gw-preorder.auto-submit-failure','gw-preorder.staff-submitted','gw-preorder.submission-summary','receiving.ready'
]);
const eventNames=Object.freeze({
 'special-order.ready':'Special order ready',
 'special-order.ready-review':'Special order review',
 'preorder.announcement':'Preorder announcement',
 'preorder.ready':'Preorder ready',
 'gw-preorder.announcement':'GW preorder announcement',
 'gw-preorder.confirmation':'GW preorder confirmation',
 'gw-preorder.update':'GW preorder update',
 'gw-preorder.auto-submit-failure':'GW auto-submit failure',
 'gw-preorder.staff-submitted':'GW staff submission report',
 'gw-preorder.submission-summary':'GW customer submission summary',
 'receiving.ready':'Receiving ready'
});
export const orderNotificationRoute=Object.freeze(Object.fromEntries(orderNotificationEvents.map(event=>[event,event.startsWith('special-order.')?'orders':event.startsWith('gw-preorder.')?'gw-preorders':event.startsWith('preorder.')?'preorders':'receiving'])));
const id=x=>typeof x==='string'&&/^[1-9]\d{16,19}$/.test(x)&&BigInt(x)<=18446744073709551615n;
const literal=x=>typeof x==='string'&&x.length>0&&x.length<=128&&/^[A-Za-z0-9_.:-]+$/.test(x);
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
const exact=(x,keys)=>plain(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const fail=reason=>Object.freeze({status:'UNAVAILABLE',reason,sendAllowed:false});
const destinationKeys=['guildId','channelId','userId','roleId'];
function chooseDestination(settings,event){
 // Explicit disabled or invalid override is never replaced by defaults.
 if(!exact(settings,['revision','testDefaults','toolOverrides','eventOverrides'])||!literal(settings.revision)||!plain(settings.toolOverrides)||!plain(settings.eventOverrides))return null;
 if(Object.hasOwn(settings.eventOverrides,event))return settings.eventOverrides[event];
 const route=orderNotificationRoute[event];
 if(Object.hasOwn(settings.toolOverrides,route))return settings.toolOverrides[route];
 // Retain the earlier provisional aggregate override only for existing isolated callers.
 if(Object.hasOwn(settings.toolOverrides,'unified-orders'))return settings.toolOverrides['unified-orders'];
 return settings.testDefaults;
}
function targetValid(d){
 return exact(d,destinationKeys)&&id(d.guildId)&&id(d.channelId)&&(d.userId===null||id(d.userId))&&(d.roleId===null||id(d.roleId))&&d.roleId!==d.guildId;
}
function verified(d,proof){
 // The host's actual notification owner, not the browser, verifies membership,
 // channel type and delivery/mention rights; evidence is never a new grant.
 if(!exact(proof,['guildId','channelId','canPost','channelType','userId','canMentionUser','roleId','canMentionRole'])||proof.guildId!==d.guildId||proof.channelId!==d.channelId||proof.canPost!==true||proof.channelType!=='TEXT'||proof.userId!==d.userId||proof.roleId!==d.roleId)return false;
 return (d.userId===null||proof.canMentionUser===true)&&(d.roleId===null||proof.canMentionRole===true);
}
export function createOrderTestPingPreview({readSettings,verifyDestination,confirmCurrent}={}){
 if(![readSettings,verifyDestination,confirmCurrent].every(f=>typeof f==='function'))throw Error('Central Settings preview adapters required');
 return Object.freeze({async preview({event,mode,context}={}){
   if(mode!=='test'||!orderNotificationEvents.includes(event))return fail('TEST_EVENT_REQUIRED');
   const tool=orderNotificationRoute[event];
   try{
     const settings=await readSettings({context,tool,event,mode:'test'});
     const selected=chooseDestination(settings,event);
     if(!targetValid(selected))return fail('TEST_DESTINATION_NOT_CONFIGURED');
     // Copy literals before await; no raw settings object escapes.
     const destination=Object.freeze(Object.fromEntries(destinationKeys.map(k=>[k,selected[k]])));
     const revision=settings.revision;
     const proof=await verifyDestination({context,tool,event,revision,destination});
     if(!verified(destination,proof))return fail('TEST_DESTINATION_NOT_VERIFIED');
     if(await confirmCurrent({context,tool,event,revision,destination})!==true)return fail('TEST_SETTINGS_CHANGED_OR_DENIED');
     const users=Object.freeze(destination.userId===null?[]:[destination.userId]);
     const roles=Object.freeze(destination.roleId===null?[]:[destination.roleId]);
     const mentions=[...users.map(x=>'<@'+x+'>'),...roles.map(x=>'<@&'+x+'>')].join(' ');
     // No caller-supplied text, real recipient, order data or external URL.
     const content=(mentions?mentions+' ':'')+'[TEST] '+eventNames[event]+' — fictional notification preview.';
     return Object.freeze({status:'PREVIEW_ONLY',sendAllowed:false,event,settingsRevision:revision,destination,payload:Object.freeze({content,allowed_mentions:Object.freeze({parse:Object.freeze([]),users,roles,replied_user:false})})});
   }catch{return fail('SETTINGS_OR_VERIFICATION_UNAVAILABLE')}
 }});
}

// Adapt the Admin hc.settings/1 proposed read projection, not the browser fixture.
// The trusted host supplies explicit current mode and independently verified guild
// context. No default mode, permission or production destination is inferred.
// The Admin proposal currently has tool overrides; event overrides are optional
// only when centrally supplied. Empty optional mention strings normalize to null.
export function adaptAdminOrderNotificationSettings({mode,guildId,projection}={}){
 if(!['test','normal'].includes(mode)||!plain(projection)||!literal(projection.revision))return null;
 if(mode==='normal')return Object.freeze({mode,revision:projection.revision});
 if(!id(guildId)||!plain(projection.notificationTest))return null;
 const n=projection.notificationTest;
 if(!plain(n.overrides)||!(n.eventOverrides===undefined||plain(n.eventOverrides)))return null;
 const convert=d=>{
  if(d===null)return null;
  if(!exact(d,['channelId','userId','roleId']))return null;
  const target={guildId,channelId:d.channelId,userId:d.userId===''?null:d.userId,roleId:d.roleId===''?null:d.roleId};
  return targetValid(target)?Object.freeze(target):null;
 };
 const routes=Object.create(null),events=Object.create(null);
 for(const route of new Set(Object.values(orderNotificationRoute)))if(Object.hasOwn(n.overrides,route))routes[route]=convert(n.overrides[route]);
 for(const event of orderNotificationEvents)if(Object.hasOwn(n.eventOverrides||{},event))events[event]=convert(n.eventOverrides[event]);
 return Object.freeze({mode,revision:projection.revision,settings:Object.freeze({revision:projection.revision,testDefaults:convert(n.defaults),toolOverrides:Object.freeze(routes),eventOverrides:Object.freeze(events)})});
}

// Test-only preview is the sole prepared output for test mode. Normal mode is
// explicitly delegated to the existing owner, never authorized by this adapter.
// Both modes require current, authorized server-side settings; unavailable mode
// cannot trigger a legacy fallback. The actual outbound gate owns send-time recheck.
export function createOrderNotificationModePreview({readCurrent,verifyDestination,confirmCurrent}={}){
 if(![readCurrent,verifyDestination,confirmCurrent].every(f=>typeof f==='function'))throw Error('Central notification adapters required');
 return Object.freeze({async preview({event,context}={}){
  if(!orderNotificationEvents.includes(event))return fail('EVENT_REQUIRED');
  const tool=orderNotificationRoute[event];
  let admitted;
  try{admitted=adaptAdminOrderNotificationSettings(await readCurrent({context,tool,event}));}catch{return fail('SETTINGS_OR_VERIFICATION_UNAVAILABLE')}
  if(!admitted)return fail('NOTIFICATION_MODE_UNAVAILABLE');
  if(admitted.mode==='normal'){
   try{if(await confirmCurrent({context,tool,event,revision:admitted.revision,mode:'normal'})!==true)return fail('SETTINGS_CHANGED_OR_DENIED');}catch{return fail('SETTINGS_OR_VERIFICATION_UNAVAILABLE')}
   return Object.freeze({status:'NORMAL_OWNER_REQUIRED',mode:'normal',event,settingsRevision:admitted.revision,sendAllowed:false});
  }
  const consumer=createOrderTestPingPreview({readSettings:async()=>admitted.settings,verifyDestination,confirmCurrent:x=>confirmCurrent({...x,mode:'test'})});
  return consumer.preview({context,event,mode:'test'});
 }});
}
