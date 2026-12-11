// Proposed shared canonical preview contract; no transport, settings persistence, or authority.
export function resolveNotificationPreview({snapshot,tool,event,expectedRevision}={}){
 const fail=reason=>({status:"UNAVAILABLE",reason,sendAllowed:false});
 const plain=o=>o!==null&&typeof o==="object"&&!Array.isArray(o)&&[Object.prototype,null].includes(Object.getPrototypeOf(o));
 const exact=(o,keys)=>plain(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
 const id=v=>typeof v==="string"&&/^[1-9][0-9]{16,19}$/.test(v)&&BigInt(v)<=18446744073709551615n;
 const events={"special-order.ready":["unified-orders","Special order ready"],"special-order.ready-review":["unified-orders","Special order review"],"special-order.pickup-reminder":["unified-orders","Special order pickup reminder"],"preorder.announcement":["unified-orders","Preorder announcement"],"preorder.ready":["unified-orders","Preorder ready"],"gw-preorder.announcement":["unified-orders","GW preorder announcement"],"gw-preorder.confirmation":["unified-orders","GW preorder confirmation"],"gw-preorder.auto-submit-failure":["unified-orders","GW auto-submit failure"],"gw-preorder.update":["unified-orders","GW preorder update"],"gw-preorder.staff-submitted":["unified-orders","GW staff submission notice"],"gw-preorder.submission-summary":["unified-orders","GW preorder submission summary"],"receiving.ready":["unified-orders","Receiving ready"],"timeclock.open-shift":["timeclock","Open shift available"]};
 if(!Object.hasOwn(events,event)||events[event][0]!==tool)return fail("EVENT_NOT_REGISTERED");
 if(!exact(snapshot,["revision","mode","testDefaults","toolOverrides","eventOverrides"])||typeof snapshot.revision!=="string"||!/^[A-Za-z0-9_.:-]{1,128}$/.test(snapshot.revision)||!plain(snapshot.toolOverrides)||!plain(snapshot.eventOverrides))return fail("SETTINGS_UNAVAILABLE");
 if(snapshot.revision!==expectedRevision)return fail("STALE_SETTINGS");
 if(snapshot.mode==="normal")return {status:"NORMAL_OWNER_PATH_REQUIRED",sendAllowed:false,settingsRevision:snapshot.revision};
 if(snapshot.mode!=="test")return fail("INVALID_MODE");
 const source=Object.hasOwn(snapshot.eventOverrides,event)?"event":Object.hasOwn(snapshot.toolOverrides,tool)?"tool":"global";
 const d=source==="event"?snapshot.eventOverrides[event]:source==="tool"?snapshot.toolOverrides[tool]:snapshot.testDefaults;
 if(!exact(d,["guildId","channelId","userId","roleId"])||!id(d.guildId)||!id(d.channelId)||!(d.userId===null||id(d.userId))||!(d.roleId===null||id(d.roleId))||d.roleId===d.guildId)return fail("INVALID_TEST_DESTINATION");
 const users=d.userId===null?[]:[d.userId],roles=d.roleId===null?[]:[d.roleId];
 const mentions=[...users.map(v=>"<@"+v+">"),...roles.map(v=>"<@&"+v+">")].join(" ");
 return {status:"PREVIEW_ONLY",sendAllowed:false,source,settingsRevision:snapshot.revision,destination:{...d},payload:{content:(mentions?mentions+" ":"")+"[TEST] "+events[event][1]+" - fictional notification preview.",allowed_mentions:{parse:[],users,roles,replied_user:false}}};
}
