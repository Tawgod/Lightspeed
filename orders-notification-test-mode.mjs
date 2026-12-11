// Tool-wide notification safety boundary. Compose with Admin's existing
// revisioned hc.settings/1 store/resolver, Security and existing outbox.
// Never mutate settings, grant access, send, or choose a customer here.
export const ordersNotificationTool='unified-orders';
const events=new Set(['special-order.ready','special-order.ready-review','preorder.announcement','preorder.ready','gw-preorder.announcement','gw-preorder.confirmation','gw-preorder.auto-submit-failure','gw-preorder.update','gw-preorder.staff-submitted','gw-preorder.submission-summary','receiving.ready','special-order.pickup-reminder']);
const pages=new Set(['orders','preorders','gw-preorders','receiving']);
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(y=>Object.hasOwn(x,y));
const rev=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(x);
const deny=reason=>({state:'BLOCKED',reason,sendAllowed:false});
export function ordersNotificationMode({settings,toolMode}={}){
 // toolMode is an authorized projection from the SAME durable Admin settings
 // owner. A missing/unknown revision or toggle never implies normal.
 if(!settings||!rev(settings.revision)||!['normal','test'].includes(settings.mode)||!exact(toolMode,['tool','mode','revision'])||toolMode.tool!==ordersNotificationTool||!['normal','test'].includes(toolMode.mode)||!rev(toolMode.revision))return deny('MODE_UNAVAILABLE');
 const mode=settings.mode==='test'||toolMode.mode==='test'?'test':'normal';
 return {state:'CURRENT',mode,forced:settings.mode==='test',settingsRevision:settings.revision,modeRevision:toolMode.revision,sendAllowed:false};
}
// Server host supplies both readings from the existing admitted Admin settings
// source. The Bot still rechecks authority and both revisions before delivery.
export function projectOrdersDiscordSettings({settings,toolMode,expectedSettingsRevision,expectedModeRevision}={}){
 const current=ordersNotificationMode({settings,toolMode});
 if(current.state!=='CURRENT')return current;
 if(current.settingsRevision!==expectedSettingsRevision||current.modeRevision!==expectedModeRevision)return deny('MODE_CHANGED');
 return {...current,snapshot:{...settings,mode:current.mode}};
}
export function planOrdersNotification({page,event,channel,intentMode,settings,toolMode,expectedSettingsRevision,expectedModeRevision,resolveDiscordPreview,resolveOtherTestDestination}={}){
 if(!pages.has(page)||!events.has(event)||!['discord','sms','email'].includes(channel)||!['normal','test'].includes(intentMode))return deny('INVALID_EVENT');
 const current=ordersNotificationMode({settings,toolMode});
 if(current.state!=='CURRENT')return current;
 if(current.settingsRevision!==expectedSettingsRevision||current.modeRevision!==expectedModeRevision)return deny('MODE_CHANGED');
 // Pause normal queued messages during testing; never turn a test into a
 // customer send when switching back. Review/replan under current authority.
 if(intentMode!==current.mode)return deny('INTENT_MODE_CHANGED');
 if(current.mode==='normal')return {state:'NORMAL_OWNER_PATH_REQUIRED',sendAllowed:false,mode:'normal',settingsRevision:current.settingsRevision,modeRevision:current.modeRevision};
 if(channel==='discord'){
  if(typeof resolveDiscordPreview!=='function')return deny('TEST_DESTINATION_UNAVAILABLE');
  const projection=projectOrdersDiscordSettings({settings,toolMode,expectedSettingsRevision,expectedModeRevision});
  let p;try{p=resolveDiscordPreview({snapshot:projection.snapshot,tool:ordersNotificationTool,event,expectedRevision:projection.settingsRevision})}catch{return deny('TEST_DESTINATION_UNAVAILABLE')}
  if(p?.status!=='PREVIEW_ONLY'||p.sendAllowed!==false||p.settingsRevision!==current.settingsRevision||!p.destination||typeof p.payload?.content!=='string'||!p.payload.content.includes('[TEST]'))return deny('TEST_DESTINATION_UNAVAILABLE');
  return {state:'TEST_OWNER_PATH_REQUIRED',sendAllowed:false,mode:'test',channel,settingsRevision:current.settingsRevision,modeRevision:current.modeRevision,destination:p.destination,payload:p.payload,realQueueCompletionAllowed:false};
 }
 // Admin must supply verified, channel-specific test destination projection.
 // No user-provided destination, real customer payload, or Discord fallback.
 if(typeof resolveOtherTestDestination!=='function')return deny('TEST_DESTINATION_UNAVAILABLE');
 let d;try{d=resolveOtherTestDestination({tool:ordersNotificationTool,event,channel,settingsRevision:current.settingsRevision})}catch{return deny('TEST_DESTINATION_UNAVAILABLE')}
 if(!exact(d,['verified','channel','destination','settingsRevision'])||d.verified!==true||d.channel!==channel||d.settingsRevision!==current.settingsRevision||typeof d.destination!=='string'||(channel==='sms'?!/^\+[1-9]\d{7,14}$/.test(d.destination):!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.destination)||d.destination.length>254))return deny('TEST_DESTINATION_UNAVAILABLE');
 return {state:'TEST_OWNER_PATH_REQUIRED',sendAllowed:false,mode:'test',channel,settingsRevision:current.settingsRevision,modeRevision:current.modeRevision,destination:d.destination,payload:{content:'[TEST] '+event+' - notification test.'},realQueueCompletionAllowed:false};
}
