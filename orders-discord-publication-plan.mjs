// Admin-owned configuration projection, not a second settings store.
// Existing Bot/transport owns verified channel type, permissions and receipts.
const snow=x=>typeof x==='string'&&/^[1-9]\d{16,19}$/.test(x)&&BigInt(x)<=18446744073709551615n;
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(x);
const fail=x=>{throw Error(x)};
export function planPreorderPublication({settings,preorderType,purpose,subject,previous,expectedRevision}={}){
 if(!settings||!id(settings.revision)||settings.revision!==expectedRevision||settings.mode!=='normal'||!Array.isArray(settings.routes)||!id(preorderType)||!['catalog','campaign','outstanding'].includes(purpose)||!subject||!id(subject.id)||!['ACCEPTING','CLOSED_AWAITING_RELEASE','RELEASE_DATE_REVIEW','RELEASED','CANCELLED'].includes(subject.state))fail('CURRENT_PUBLICATION_SETTINGS_REQUIRED');
 // Outstanding customer detail must remain in private staff workflows, not public forums.
 if(purpose==='outstanding'&&subject.visibility!=='staff')fail('PRIVATE_STAFF_SCOPE_REQUIRED');
 const matches=settings.routes.filter(r=>r.preorderType===preorderType&&r.purpose===purpose);
 if(matches.length!==1)fail('EXACT_CHANNEL_MAPPING_REQUIRED');
 const r=matches[0];if(!snow(r.guildId)||!snow(r.channelId)||!['TEXT','FORUM'].includes(r.kind)||r.verified!==true||purpose==='outstanding'&&r.staffOnly!==true)fail('CHANNEL_UNVERIFIED');
 if(previous!==null&&(!previous||previous.subjectId!==subject.id||previous.channelId!==r.channelId||!snow(previous.messageId)||previous.kind!==r.kind||r.kind==='FORUM'&&!snow(previous.threadId)||previous.state!=='VERIFIED'))fail('PUBLICATION_RECONCILIATION_REQUIRED');
 const retired=['RELEASED','CANCELLED'].includes(subject.state);
 return {subjectId:subject.id,settingsRevision:settings.revision,channelId:r.channelId,guildId:r.guildId,kind:r.kind,action:retired?(previous?r.kind==='FORUM'?'ARCHIVE_THREAD':'REMOVE_FROM_ACTIVE_LIST':'NOOP'):previous?'UPDATE_EXISTING':r.kind==='FORUM'?'CREATE_FORUM_POST':'CREATE_MESSAGE',previous:previous??null,requiresDurableClaim:true,sendAllowed:false};
}
