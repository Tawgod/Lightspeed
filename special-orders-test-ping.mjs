// Orders-side consumer proposal for centrally admitted notification settings.
// No settings storage, permission registry, bot, queue mutation or send.
// Host supplies current authorized snapshots and independently verified targets.
export const orderNotificationEvents=Object.freeze([
 'special-order.ready','special-order.ready-review','preorder.announcement',
 'preorder.ready','gw-preorder.announcement','gw-preorder.confirmation',
 'gw-preorder.auto-submit-failure','receiving.ready'
]);
const eventNames=Object.freeze({
 'special-order.ready':'Special order ready',
 'special-order.ready-review':'Special order review',
 'preorder.announcement':'Preorder announcement',
 'preorder.ready':'Preorder ready',
 'gw-preorder.announcement':'GW preorder announcement',
 'gw-preorder.confirmation':'GW preorder confirmation',
 'gw-preorder.auto-submit-failure':'GW auto-submit failure',
 'receiving.ready':'Receiving ready'
});
const id=x=>typeof x==='string'&&/^[1-9]\d{16,19}$/.test(x);
const literal=x=>typeof x==='string'&&x.length>0&&x.length<=128&&/^[A-Za-z0-9_.:-]+$/.test(x);
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
const exact=(x,keys)=>plain(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const fail=reason=>Object.freeze({status:'UNAVAILABLE',reason,sendAllowed:false});
const destinationKeys=['guildId','channelId','userId','roleId'];
function chooseDestination(settings,event){
 // Explicit disabled or invalid override is never replaced by defaults.
 if(!exact(settings,['revision','testDefaults','toolOverrides','eventOverrides'])||!literal(settings.revision)||!plain(settings.toolOverrides)||!plain(settings.eventOverrides))return null;
 if(Object.hasOwn(settings.eventOverrides,event))return settings.eventOverrides[event];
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
   try{
     const settings=await readSettings({context,tool:'unified-orders',event,mode:'test'});
     const selected=chooseDestination(settings,event);
     if(!targetValid(selected))return fail('TEST_DESTINATION_NOT_CONFIGURED');
     // Copy literals before await; no raw settings object escapes.
     const destination=Object.freeze(Object.fromEntries(destinationKeys.map(k=>[k,selected[k]])));
     const revision=settings.revision;
     const proof=await verifyDestination({context,tool:'unified-orders',event,revision,destination});
     if(!verified(destination,proof))return fail('TEST_DESTINATION_NOT_VERIFIED');
     if(await confirmCurrent({context,tool:'unified-orders',event,revision,destination})!==true)return fail('TEST_SETTINGS_CHANGED_OR_DENIED');
     const users=Object.freeze(destination.userId===null?[]:[destination.userId]);
     const roles=Object.freeze(destination.roleId===null?[]:[destination.roleId]);
     const mentions=[...users.map(x=>'<@'+x+'>'),...roles.map(x=>'<@&'+x+'>')].join(' ');
     // No caller-supplied text, real recipient, order data or external URL.
     const content=(mentions?mentions+' ':'')+'[TEST] '+eventNames[event]+' — fictional notification preview.';
     return Object.freeze({status:'PREVIEW_ONLY',sendAllowed:false,event,settingsRevision:revision,destination,payload:Object.freeze({content,allowed_mentions:Object.freeze({parse:Object.freeze([]),users,roles,replied_user:false})})});
   }catch{return fail('SETTINGS_OR_VERIFICATION_UNAVAILABLE')}
 }});
}
