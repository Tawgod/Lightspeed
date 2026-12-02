// Canonical Settings consumer. Inject Admin's exact resolveNotificationPreview
// from the host composition; no copied resolver, new store, transport or grants.
import {orderNotificationEvents} from './special-orders-test-ping.mjs';
const tool='unified-orders';
const id=v=>typeof v==='string'&&/^[1-9][0-9]{16,19}$/.test(v)&&BigInt(v)<=18446744073709551615n;
const fail=reason=>Object.freeze({status:'UNAVAILABLE',reason,sendAllowed:false});
const revision=v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(v);
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
export function createSharedOrderNotificationPreview({readCurrent,resolveNotificationPreview,verifyDestination,confirmCurrent}={}){
 if(![readCurrent,resolveNotificationPreview,verifyDestination,confirmCurrent].every(x=>typeof x==='function'))throw Error('Canonical Settings owner adapters required');
 return Object.freeze({async preview({event,context}={}){
  if(!orderNotificationEvents.includes(event))return fail('EVENT_NOT_REGISTERED');
  try{
   const snapshot=await readCurrent({tool,event,context});
   if(!revision(snapshot?.revision))return fail('SETTINGS_UNAVAILABLE');
   const expectedRevision=snapshot.revision,mode=snapshot.mode;
   const p=resolveNotificationPreview({snapshot,tool,event,expectedRevision});
   if(p?.settingsRevision!==expectedRevision||p.sendAllowed!==false)return fail(p?.reason||'SETTINGS_UNAVAILABLE');
   if(mode==='normal'&&p.status==='NORMAL_OWNER_PATH_REQUIRED'){
    if(await confirmCurrent({tool,event,context,revision:expectedRevision,mode})!==true)return fail('SETTINGS_CHANGED_OR_DENIED');
    return Object.freeze({status:p.status,mode,settingsRevision:expectedRevision,sendAllowed:false});
   }
   if(mode!=='test'||p.status!=='PREVIEW_ONLY')return fail(p?.reason||'SETTINGS_UNAVAILABLE');
   const d=p.destination;
   if(!exact(d,['guildId','channelId','userId','roleId'])||!id(d.guildId)||!id(d.channelId)||!(d.userId===null||id(d.userId))||!(d.roleId===null||id(d.roleId))||d.roleId===d.guildId)return fail('INVALID_TEST_DESTINATION');
   // Detach before awaits. Admin resolver is trusted owner code, never client input.
   const destination=Object.freeze({...d});
   const payload=JSON.parse(JSON.stringify(p.payload));
   const proof=await verifyDestination({tool,event,context,revision:expectedRevision,mode,destination});
   if(!exact(proof,['guildId','channelId','canPost','channelType','userId','canMentionUser','roleId','canMentionRole'])||proof.guildId!==destination.guildId||proof.channelId!==destination.channelId||proof.channelType!=='TEXT'||proof.canPost!==true||proof.userId!==destination.userId||proof.roleId!==destination.roleId||(destination.userId!==null&&proof.canMentionUser!==true)||(destination.roleId!==null&&proof.canMentionRole!==true))return fail('TEST_DESTINATION_NOT_VERIFIED');
   if(await confirmCurrent({tool,event,context,revision:expectedRevision,mode,destination})!==true)return fail('SETTINGS_CHANGED_OR_DENIED');
   return Object.freeze({status:'PREVIEW_ONLY',mode,source:p.source,event,settingsRevision:expectedRevision,destination,payload,sendAllowed:false});
  }catch{return fail('SETTINGS_UNAVAILABLE')}
 }});
}
