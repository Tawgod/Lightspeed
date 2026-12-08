import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHcSecuritySettingsClient} from '../shared-web/security-settings-client.mjs';
import {mountHcSecuritySettings,mountHcDeviceRequest} from '../shared-web/security-settings-ui.mjs';
import {securitySettingsScript,securitySettingsHash} from '../shared-web/security-settings-shell.mjs';
import {createPublicMounts} from '../shared-web/public-mounts.mjs';
const revision='a'.repeat(64),now=1000,id=randomUUID(),previewId=randomUUID(),changeId=randomUUID();
const device={site:'store',device:'Wedge',generation:'g1',label:'Wedge',active:true,expiresAt:10000,revision};
const devices={status:'OK',devices:[device],pending:[]};
const roles={status:'OK',revision:id,document:{roles:[],memberships:[],individual:[]}};
const intent={kind:'rename',target:{site:'store',device:'Wedge',generation:'g1'},expectedRevision:revision,reason:'Test',label:'Fixture'};
const receipt={status:'COMMITTED',changeId,device:{...device,label:'Fixture',revision:'b'.repeat(64)}};
const response=(status,p)=>({status,json:async()=>p});
const rig=handler=>{const calls=[],client=createHcSecuritySettingsClient({now:()=>now,randomId:()=>changeId,fetchImpl:async(p,o)=>{calls.push({p,o});return handler(p.split('/private/security/')[1],o)}});return {calls,client}};
test('parallel lazy load coalesces and uses exact same-origin read requests',async()=>{
 const {client,calls}=rig(p=>response(200,p==='devices'?devices:roles));
 assert.equal(calls.length,0);const a=client.load(),b=client.load();assert.deepEqual(await a,await b);assert.equal(calls.length,2);
 for(const {p,o} of calls){assert.match(p,/^\/HobbyCorner\/private\/security\//);assert.equal(o.method,'GET');assert.equal(o.credentials,'same-origin');assert.equal(o.headers['X-HC-Action'],'1')}
});
test('explicit preview, one confirm and independent receipt/status/current read; unknown never auto retries',async()=>{
 const {client,calls}=rig((p,o)=>{
  if(p==='device/preview')return response(200,{status:'PREVIEW',previewId,expiresAt:2000,intent,current:device,impact:'Nickname only'});
  if(p==='device/confirm')throw Error('ack lost');
  if(p==='device/change-status')return response(200,{status:'VERIFIED_RECEIPT',receipt,current:receipt.device});
  if(p==='devices')return response(200,{...devices,devices:[receipt.device]});
  throw Error('unexpected')
 });
 assert.equal((await client.requestPreview('device',intent)).status,'PREVIEW');
 assert.equal((await client.confirm()).status,'UNKNOWN');
 assert.equal((await client.confirm()).status,'STALE');
 assert.equal(calls.length,2);assert.equal((await client.inspect()).status,'RECEIPT_VERIFIED');
 assert.equal(calls.length,4);assert.equal(client.getUncertain(),null);
});
test('mismatched preview or unsolicited secret response never enables confirmation',async()=>{
 const {client,calls}=rig(p=>response(200,p==='devices'?{...devices,deviceCookie:'unexpected'}:{status:'PREVIEW',previewId,expiresAt:2000,intent:{...intent,label:'wrong'},current:device,impact:'Mismatch'}));
 assert.equal((await client.devices()).status,'UNAVAILABLE');assert.equal((await client.requestPreview('device',intent)).status,'UNAVAILABLE');assert.equal((await client.confirm()).status,'STALE');assert.equal(calls.length,2)
});
test('superseded reads discarded and enrollment response never expects a token',async()=>{
 let resolve;const {client}=rig(p=>p==='devices'?new Promise(r=>resolve=r):response(200,roles));const p=client.load();client.invalidate();resolve(response(200,devices));assert.equal(await p,null);
 const x=rig(()=>response(200,{status:'PENDING',requestId:id,expiresAt:10000}));assert.equal((await x.client.requestDevice('store','Fixture')).status,'PENDING');
});
class Element{
 constructor(tag,text=''){this.tagName=tag;this.textContent=text;this.children=[];this.events={};this.value='';this.disabled=false}
 append(...x){this.children.push(...x);if(this.tagName==='select'&&!this.value&&x[0]?.value)this.value=x[0].value}
 replaceChildren(...x){this.children=x}
 setAttribute(k,v){this[k]=v}
 addEventListener(k,f){this.events[k]=f}
}
const d={createElement:tag=>new Element(tag)},flatten=e=>[e,...e.children.flatMap(flatten)];
const get=(e,text)=>flatten(e).find(x=>x.textContent===text);
const tick=()=>new Promise(r=>setImmediate(r));
test('Settings UI loads only explicitly, safe device controls and readback workflow',async()=>{
 const {client,calls}=rig(p=>response(200,p==='devices'?devices:roles));const root=new Element('div');const ui=mountHcSecuritySettings({root,client,documentRef:d});
 assert.equal(calls.length,0);await ui.load();assert.equal(calls.length,2);assert.ok(get(root,'Wedge'));assert.ok(get(root,'Rename'));assert.ok(get(root,'Create role'));
 ui.deactivate();assert.equal(get(root,'Wedge'),undefined)
});
test('enrollment UI displays request code without storing credential',async()=>{
 const {client,calls}=rig(()=>response(200,{status:'PENDING',requestId:id,expiresAt:10000}));const root=new Element('div');mountHcDeviceRequest({root,client,documentRef:d});flatten(root).find(x=>x.tagName==='input').value='Fixture computer';
 await get(root,'Request authorization').events.click();assert.equal(calls.length,1);assert.ok(flatten(root).some(x=>x.textContent.includes(id.slice(0,8).toUpperCase())));
});
test('exact Settings module parses; no other mount opens admin network paths',()=>{
 const dir=mkdtempSync(join(tmpdir(),'hc-admin-'));try{const path=join(dir,'module.mjs');writeFileSync(path,securitySettingsScript);execFileSync(process.execPath,['--check',path])}finally{rmSync(dir,{recursive:true,force:true})}
 const mounts=createPublicMounts();
 for(const [p,v] of mounts){if(p==='/admin/settings/'){assert.ok(v.csp.includes(securitySettingsHash));assert.ok(v.body.includes(securitySettingsScript));assert.ok(v.csp.includes('/private/security/role/options'))}else assert.ok(!v.csp.includes('/private/security/'))}
});

test('pending computer request survives an uncertain response and expiry permits explicit restart',async()=>{
 let state='UNAVAILABLE';const {client,calls}=rig((p)=>p==='device/request'?response(503,{status:'UNAVAILABLE'}):state==='EXPIRED'?response(410,{status:'EXPIRED'}):response(200,{status:'PENDING',requestId:id,expiresAt:10000}));
 const root=new Element('div');mountHcDeviceRequest({root,client,documentRef:d});flatten(root).find(x=>x.tagName==='input').value='New register';const send=get(root,'Request authorization'),check=get(root,'Check approval');
 await send.events.click();assert.equal(send.disabled,true);await send.events.click();assert.equal(calls.length,1);await check.events.click();assert.equal(send.disabled,true);state='EXPIRED';await check.events.click();assert.equal(send.disabled,false);assert.equal(calls.length,3);
});
test('computer request is mounted only on Settings and exact enrollment paths appear in CSP',()=>{
 const mounts=createPublicMounts(),p=mounts.get('/admin/settings/');assert.match(p.body,/id="security-computer-request"/);assert.ok(p.body.includes('mountHcDeviceRequest({root:requestRoot})'));assert.match(p.csp,/\/private\/security\/device\/request /);assert.match(p.csp,/\/private\/security\/device\/status /);
 for(const [path,v] of mounts)if(path!=='/admin/settings/'){assert.ok(!v.csp.includes('/private/security/device/request'));assert.ok(!v.body.includes('id="security-computer-request"'))}
});

test('Settings accepts scoped same-operation choices for separate tools',async()=>{
 const scope={tenant:'hobby-corner',environment:'test',location:'shop',resourceType:'product',resourceId:'P',field:'name'};
 const rules=['products','scanner'].map(toolId=>({toolId,operationId:'catalog.product.read',scope,kind:'grant',expiresAt:null}));
 const {client}=rig(()=>response(200,{status:'OK',revision:id,registryRevision:'registry-2',employees:[{employeeId:'42',label:'Fixture'}],rules}));
 assert.deepEqual((await client.roleOptions()).rules,rules);
});

test('approval duration is explicit and validated; expiry warning shown for current computer',async()=>{
 const pending={requestId:id,site:'home',label:'Fixture',status:'pending',expiresAt:Date.now()+900000,revision};
 const soon={...device,expiresAt:Date.now()+36*3600000};
 const {client,calls}=rig((p,o)=>p==='devices'?response(200,{status:'OK',devices:[soon],pending:[pending]}):p==='roles'?response(200,roles):response(400,{status:'INVALID'}));
 const root=new Element('div');await mountHcSecuritySettings({root,client,documentRef:d}).load();
 assert.ok(flatten(root).some(x=>x.textContent.includes('within 48 hours')));get(root,'Approve').events.click();
 const inputs=flatten(root).filter(x=>x.tagName==='input');inputs[0].value='Approved for testing';inputs[1].value='366';get(root,'Review change').events.click();assert.equal(calls.length,2);
 inputs[1].value='90';get(root,'Review change').events.click();await tick();assert.equal(JSON.parse(calls[2].o.body).durationDays,90);
});
