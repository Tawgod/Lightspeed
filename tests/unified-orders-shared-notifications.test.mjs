// Cross-owner regression against the exact published Admin resolver. Pass the
// owner file via HC_ADMIN_NOTIFICATION_RESOLVER_FILE when branches aren't composed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import {orderNotificationEvents} from '../special-orders-test-ping.mjs';
import {createSharedOrderNotificationPreview} from '../special-orders-shared-notifications.mjs';
const source=readFileSync(process.env.HC_ADMIN_NOTIFICATION_RESOLVER_FILE||new URL('../admin-settings/notification-preview.mjs',import.meta.url),'utf8');
assert.equal(createHash('sha1').update('blob '+Buffer.byteLength(source)+'\0').update(source).digest('hex'),'0b5b80a1fe13ce0c66838d271bab61601cd946bc','Exact Admin dfd1ae67 resolver required; reconcile a successor explicitly');
const resolve=vm.compileFunction(source.replace(/^export function /gm,'function ')+'\nreturn resolveNotificationPreview;')();
const G='100000000000000001',C='100000000000000002',U='100000000000000003',R='100000000000000004',C2='100000000000000005',C3='100000000000000006';
const d={guildId:G,channelId:C,userId:U,roleId:R};
const snapshot=(patch={})=>({revision:'r1',mode:'test',testDefaults:d,toolOverrides:{},eventOverrides:{},...patch});
const proof=destination=>({...destination,canPost:true,channelType:'TEXT',canMentionUser:true,canMentionRole:true});
function setup(s=snapshot(),verify=q=>proof(q.destination),current=()=>true){
 const calls=[];const model=createSharedOrderNotificationPreview({readCurrent:async q=>{calls.push(['read',q]);return s},resolveNotificationPreview:resolve,verifyDestination:async q=>{calls.push(['verify',q]);return verify(q)},confirmCurrent:async q=>{calls.push(['current',q]);return current(q)}});
 return {calls,preview:(event,extra={})=>model.preview({event,context:'trusted-fixture',...extra})};
}
test('canonical Admin registry: eight Orders events pass, three unregistered GW events fail closed',async()=>{const x=setup();for(const event of orderNotificationEvents){const p=await x.preview(event);assert.equal(p.sendAllowed,false);if(['gw-preorder.update','gw-preorder.staff-submitted','gw-preorder.submission-summary'].includes(event)){assert.equal(p.status,'UNAVAILABLE');assert.equal(p.reason,'EVENT_NOT_REGISTERED');continue;}assert.equal(p.status,'PREVIEW_ONLY');assert.equal(p.destination.channelId,C);assert.deepEqual(p.payload.allowed_mentions,{parse:[],users:[U],roles:[R],replied_user:false});}assert.ok(x.calls.every(c=>c[1].tool==='unified-orders'));});
test('canonical unified-orders override and event override are whole replacements',async()=>{const x=setup(snapshot({toolOverrides:{'unified-orders':{...d,channelId:C2,userId:null}},eventOverrides:{'gw-preorder.announcement':{...d,channelId:C3,roleId:null}}}));const a=await x.preview('special-order.ready');assert.equal(a.destination.channelId,C2);assert.deepEqual(a.payload.allowed_mentions.users,[]);const b=await x.preview('gw-preorder.announcement');assert.equal(b.destination.channelId,C3);assert.deepEqual(b.payload.allowed_mentions.roles,[]);});
test('invalid explicit override, out-of-range or broad role never falls back',async()=>{for(const val of [null,{...d,channelId:'18446744073709551616'},{...d,roleId:G},{...d,channelId:Number(C)}]){const x=setup(snapshot({eventOverrides:{'special-order.ready':val}}));assert.equal((await x.preview('special-order.ready')).status,'UNAVAILABLE');assert.equal(x.calls.length,1);}});
test('maximum uint64 literal accepted',async()=>{assert.equal((await setup(snapshot({testDefaults:{...d,channelId:'18446744073709551615'}})).preview('special-order.ready')).status,'PREVIEW_ONLY');});
test('normal mode delegates to owner without exposing destination or allowing send',async()=>{const x=setup(snapshot({mode:'normal'}));const p=await x.preview('special-order.ready',{mode:'test',recipient:'actual recipient'});assert.equal(p.status,'NORMAL_OWNER_PATH_REQUIRED');assert.equal(p.sendAllowed,false);assert.equal(Object.hasOwn(p,'payload'),false);assert.equal(x.calls.length,2);});
test('missing mode and revoked settings or authority fail closed',async()=>{for(const mode of [undefined,'production'])assert.equal((await setup(snapshot({mode})).preview('special-order.ready')).status,'UNAVAILABLE');for(const mode of ['test','normal']){const x=setup(snapshot({mode}),q=>proof(q.destination),()=>false);assert.equal((await x.preview('special-order.ready')).reason,'SETTINGS_CHANGED_OR_DENIED');assert.equal(x.calls.at(-1)[1].mode,mode);}});
test('independent destination proof denied; no real caller content or recipients',async()=>{const x=setup(snapshot(),q=>({...proof(q.destination),canMentionRole:false}));assert.equal((await x.preview('special-order.ready')).reason,'TEST_DESTINATION_NOT_VERIFIED');const p=await setup().preview('special-order.ready',{content:'actual customer @everyone',recipient:'real user',channelId:C3});assert.equal(p.payload.content.includes('actual customer'),false);assert.equal(p.payload.content.includes('@everyone'),false);assert.equal(p.destination.channelId,C);});
