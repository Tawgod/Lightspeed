// Real Settings consumer. Mount only on explicit Security tab entry; never
// use fictional records, implicit permission grants or browser role evaluation.
import {createHcSecuritySettingsClient} from './security-settings-client.mjs';
const node=(d,tag,text)=>{const el=d.createElement(tag);if(text!==undefined)el.textContent=text;return el};
const reservedOwner=x=>typeof x==='string'&&x.normalize('NFKD').toLowerCase().replace(/[\p{P}\p{S}\p{Z}\p{M}\p{Cf}\s]/gu,'')==='owner';
const expiryWarning=(expiresAt,now=Date.now())=>expiresAt>now&&expiresAt-now<=172800000?'Authorization expires within '+(expiresAt-now<=86400000?'24':'48')+' hours. Arrange reauthorization before '+new Date(expiresAt).toLocaleString()+'.':'';
const same=(a,b)=>a===b||a&&b&&typeof a==='object'&&typeof b==='object'&&Array.isArray(a)===Array.isArray(b)&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
export function mountHcSecuritySettings({root,client=createHcSecuritySettingsClient(),documentRef=globalThis.document}={}){
 if(!root||!documentRef)throw Error('SETTINGS_ROOT_REQUIRED');
 const d=documentRef,button=(label,fn)=>{const b=node(d,'button',label);b.type='button';b.addEventListener('click',fn);return b};
 const heading=node(d,'h2','Security administration'),message=node(d,'p','Load current authorization records.'),body=node(d,'div'),editor=node(d,'div');
 message.setAttribute('role','status');message.setAttribute('aria-live','polite');
 let gen=0,loaded=null,busy=false;
 const controls=node(d,'div');controls.className='actions';
 const loadButton=button('Load security settings',()=>void load());controls.append(loadButton);
 root.replaceChildren(heading,message,controls,body,editor);
 const clear=()=>{gen++;client.invalidate();loaded=null;body.replaceChildren();editor.replaceChildren();};
 const status=s=>{message.textContent=({DENIED:'Administrator authorization required.',UNAVAILABLE:'Security administration is not connected.',STALE:'The record changed. Reload before trying again.',LAST_STORE_DEVICE:'The last authorized store computer cannot be revoked.',EXPIRED:'This request or preview expired.',UNKNOWN:'Outcome unknown. Inspect the change status before another attempt.',READBACK_UNVERIFIED:'A receipt was found, but current records could not be verified.',RECEIPT_VERIFIED:'Change receipt verified; current records reloaded.'})[s]??s};
 function field(parent,label,type='text',value=''){const l=node(d,'label',label),x=node(d,'input');x.type=type;x.value=value;l.append(x);parent.append(l);return x}
 function select(parent,label,rows){const l=node(d,'label',label),s=node(d,'select');for(const [value,title] of rows){const o=node(d,'option',title);o.value=value;s.append(o)}l.append(s);parent.append(l);return s}
 const closeEditor=()=>{client.invalidate();editor.replaceChildren()};
 async function inspect(){
  if(busy)return;busy=true;editor.replaceChildren(node(d,'p','Checking the recorded outcome…'));
  try{const r=await client.inspect();status(r.status);if(r.status==='RECEIPT_VERIFIED'){busy=false;await load();status('RECEIPT_VERIFIED')}else editor.append(button('Inspect change status',()=>void inspect()))}finally{busy=false}
 }
 async function stage(kind,intent){
  if(busy||client.getUncertain())return;busy=true;const g=gen;editor.replaceChildren(node(d,'p','Preparing a server-authorized preview…'));
  try{
   const p=await client.requestPreview(kind,intent);if(g!==gen)return;
   if(p.status!=='PREVIEW'){status(p.status);editor.replaceChildren();return}
   const summary=kind==='device'?p.impact:p.affectedCount+' employee session policy record(s) affected. Current permissions will be independently evaluated.';
   editor.replaceChildren(node(d,'h3','Confirm security change'),node(d,'p',summary),node(d,'p','Reason: '+intent.reason));
   const confirm=button('Confirm change',async()=>{if(busy||g!==gen)return;busy=true;confirm.disabled=true;editor.replaceChildren(node(d,'p','Submitting confirmed change…'));try{const r=await client.confirm();status(r.status);if(client.getUncertain()){editor.replaceChildren(node(d,'p','Inspect the recorded result; do not repeat the change.'),button('Inspect change status',()=>void inspect()))}else{editor.replaceChildren();if(r.status!=='COMMITTED_REPORTED'){busy=false;await load();status(r.status)}}}finally{busy=false}});
   editor.append(confirm,button('Cancel',closeEditor));
  }finally{busy=false}
 }
 function deviceIntent(kind,row){
  if(busy||client.getUncertain())return;
  closeEditor();editor.append(node(d,'h3',kind[0].toUpperCase()+kind.slice(1)+' '+row.label));
  const reason=field(editor,'Reason'),nickname=kind==='rename'?field(editor,'New nickname','text',row.label):null;
  const duration=kind==='approve'?field(editor,'Authorization duration (days, 1–365)','number','7'):null;
  if(duration){duration.min='1';duration.max='365';duration.step='1';}
  if(kind==='approve')editor.append(node(d,'p','Verify the request code shown on the requesting computer: '+row.requestId.slice(0,8).toUpperCase()));
  editor.append(button('Review change',()=>{const r=reason.value.trim(),l=nickname?.value.trim()??null;if(!r||r.length>250||nickname&&(!l||l.length>80)){status('Enter a valid reason and nickname.');return}const days=duration?Number(duration.value):null;if(duration&&(!Number.isInteger(days)||days<1||days>365)){status('Enter a whole number of days from 1 to 365.');return}void stage('device',{kind,target:row.requestId?{requestId:row.requestId}:{site:row.site,device:row.device,generation:row.generation},expectedRevision:row.revision,reason:r,label:l,...(duration?{durationDays:days}:{})})}),button('Cancel',closeEditor));
 }
 function renderDevices(v){
  const s=node(d,'section');s.id='computer-authorization';s.append(node(d,'h3','Computer authorization'));
  if(v.status!=='OK'){s.append(node(d,'p','Device records unavailable or not authorized.'));body.append(s);return}
  s.append(node(d,'h3','Pending requests'));if(!v.pending.length)s.append(node(d,'p','No current pending requests.'));
  for(const r of v.pending){const x=node(d,'article');x.append(node(d,'strong',r.label),node(d,'p',r.site+' · Request '+r.requestId.slice(0,8).toUpperCase()),button('Approve',()=>deviceIntent('approve',r)),button('Decline',()=>deviceIntent('deny',r)));s.append(x)}
  s.append(node(d,'h3','Authorized computers'));if(!v.devices.length)s.append(node(d,'p','No currently authorized computers returned.'));
  for(const r of v.devices){const x=node(d,'article');x.append(node(d,'strong',r.label),node(d,'p',r.site+' · Expires '+new Date(r.expiresAt).toLocaleString()),button('Rename',()=>deviceIntent('rename',r)),button('Revoke',()=>deviceIntent('revoke',r)));const warning=expiryWarning(r.expiresAt);if(warning)x.append(node(d,'p',warning));s.append(x)}
  body.append(s)
 }
 async function roleEditor(kind,row){
  if(busy||client.getUncertain()||loaded?.roles?.status!=='OK')return;closeEditor();const g=gen;busy=true;
  try{
   const r=loaded.roles,o=await client.roleOptions();if(g!==gen)return;
   if(o.status!=='OK'||o.revision!==r.revision){status(o.status==='OK'?'STALE':o.status);return}
   editor.replaceChildren(node(d,'h3','Role and permission change'));
   const reason=field(editor,'Reason');let target=null,value=()=>null;
   if(kind==='role.create'||kind==='role.update'){
    target=row?.id??null;
    if(row?.rules.some(x=>!o.rules.some(y=>same(x,y)))){status('Existing rule choices are no longer available; editing disabled.');return}
    const name=field(editor,'Role name','text',row?.label??''),checks=[];
    const search=field(editor,'Find operation, field or scope','search'),list=node(d,'div');editor.append(list);
    search.addEventListener('input',()=>{const term=search.value.trim().toLowerCase();for(const [,rule,l] of checks)l.hidden=!([rule.toolId??'products',rule.kind,rule.operationId,...Object.values(rule.scope)].join(' ').toLowerCase().includes(term))});
    for(const rule of o.rules){const l=node(d,'label'),c=node(d,'input');c.type='checkbox';c.checked=!!row?.rules.some(x=>same(x,rule));l.append(c,node(d,'span',(rule.toolId??'products (initial policy)')+' · '+rule.kind+' · '+rule.operationId+' · '+Object.values(rule.scope).join(' / ')));list.append(l);checks.push([c,rule,l])}
    value=()=>({label:name.value.trim(),rules:checks.filter(([c])=>c.checked).map(([,r])=>r)})
   }else if(kind==='role.retire'){target=row.id;editor.append(node(d,'p','Retire '+row.label+' and remove its memberships.'))}
   else{
    const e=select(editor,'Employee',o.employees.map(x=>[x.employeeId,x.label]));target=()=>e.value;
    if(kind.startsWith('membership.')){
     const roles=r.document.roles.filter(x=>x.active);
     const s=select(editor,'Role',[]);
     const refresh=()=>{const eligible=roles.filter(x=>r.document.memberships.some(m=>m.employeeId===e.value&&m.roleId===x.id)===(kind==='membership.revoke'));s.replaceChildren(...eligible.map(x=>{const opt=node(d,'option',x.label);opt.value=x.id;return opt}));s.value=eligible[0]?.id??''};
     e.addEventListener('change',refresh);refresh();value=()=>s.value||null
    }else{let rules=[];const s=select(editor,'Exact operation and scope',[]);const refresh=()=>{rules=o.rules.filter(x=>r.document.individual.some(m=>m.employeeId===e.value&&same(m.rule,x))===(kind==='individual.revoke'));s.replaceChildren(...rules.map((x,i)=>{const opt=node(d,'option',(x.toolId??'products (initial policy)')+' · '+x.kind+' · '+x.operationId+' · '+Object.values(x.scope).join(' / '));opt.value=String(i);return opt}));s.value=rules.length?'0':''};e.addEventListener('change',refresh);refresh();value=()=>s.value===''?null:rules[Number(s.value)]??null}
   }
   editor.append(button('Review change',()=>{const why=reason.value.trim(),t=typeof target==='function'?target():target,v=value();if(!why||why.length>250){status('Enter a reason.');return}if((kind==='role.create'||kind==='role.update')&&reservedOwner(v.label)){status('Owner is a reserved system role name. Choose another name.');return}if((kind.startsWith('membership.')||kind.startsWith('individual.'))&&(!t||v===null)){status('No eligible employee, role or exact rule selected.');return}void stage('role',{kind,target:t,value:v,expectedRevision:r.revision,reason:why})}),button('Cancel',closeEditor));
  }finally{busy=false}
 }
 function renderRoles(v){
  const s=node(d,'section');s.id='role-management';s.append(node(d,'h3','Roles and permissions'));
  if(v.status!=='OK'){s.append(node(d,'p','Role records unavailable or not authorized.'));body.append(s);return}
  for(const r of v.document.roles){const x=node(d,'article');x.append(node(d,'strong',r.label),node(d,'p',(r.active?'Active':'Retired')+' · '+r.rules.length+' exact rule(s) · '+v.document.memberships.filter(m=>m.roleId===r.id).length+' memberships'));if(r.active)x.append(button('Edit',()=>void roleEditor('role.update',r)),button('Retire',()=>void roleEditor('role.retire',r)));s.append(x)}
  s.append(button('Create role',()=>void roleEditor('role.create')),button('Assign role',()=>void roleEditor('membership.add')),button('Remove role',()=>void roleEditor('membership.revoke')),button('Add individual rule',()=>void roleEditor('individual.add')),button('Remove individual rule',()=>void roleEditor('individual.revoke')));body.append(s)
 }
 async function load(){
  if(busy)return;
  if(client.getUncertain()){editor.replaceChildren(button('Inspect change status',()=>void inspect()));return}
  clear();const g=gen;busy=true;loadButton.disabled=true;status('Loading current Security records…');
  try{const r=await client.load();if(g!==gen||!r)return;loaded=r;renderDevices(r.devices);renderRoles(r.roles);status(r.devices.status==='OK'||r.roles.status==='OK'?'Current records loaded. Changes require server approval.':'Security administration unavailable or not authorized.')}finally{busy=false;loadButton.disabled=false}
 }
 function deactivate(){clear();status('Load current authorization records.')}
 return Object.freeze({load,deactivate});
}
export function mountHcDeviceRequest({root,client=createHcSecuritySettingsClient(),documentRef=globalThis.document}={}){
 if(!root||!documentRef)throw Error('REQUEST_ROOT_REQUIRED');
 const d=documentRef,heading=node(d,'h2','Request computer authorization'),label=node(d,'label','Computer nickname'),name=node(d,'input'),loc=node(d,'label','Location'),site=node(d,'select'),send=node(d,'button','Request authorization'),check=node(d,'button','Check approval'),status=node(d,'p');
 name.maxLength=80;label.append(name);for(const v of ['store','home']){const o=node(d,'option',v);o.value=v;site.append(o)}loc.append(site);status.setAttribute('role','status');send.type=check.type='button';root.replaceChildren(heading,label,loc,send,check,status);
 let busy=false,attempted=false;
 function display(r){
  status.textContent=({PENDING:()=> 'Pending. Ask an administrator to approve code '+r.requestId.slice(0,8).toUpperCase()+'. Request expires '+new Date(r.expiresAt).toLocaleString()+'.',APPROVED:()=> 'Approved until '+new Date(r.expiresAt).toLocaleString()+'. Return to the dashboard and enter your PIN. '+expiryWarning(r.expiresAt),EXPIRED:()=> 'Authorization expired. You may request authorization again.',DENIED:()=> 'Authorization denied or not available. Contact an administrator if this persists.',NOT_FOUND:()=> 'No request found. If this is a new computer, enter a nickname and request authorization.',INVALID:()=> 'Enter a valid computer nickname.',UNAVAILABLE:()=> 'Status could not be verified. Check approval before attempting another request.'})[r.status]?.()??'Authorization status unavailable.';
  if(['PENDING','APPROVED'].includes(r.status)){attempted=true;send.disabled=true}
  else if(['EXPIRED','NOT_FOUND'].includes(r.status)){attempted=false;send.disabled=false}
  else if(r.status==='INVALID'){attempted=false;send.disabled=false}
  else if(attempted)send.disabled=true;
 }
 send.addEventListener('click',async()=>{if(busy||send.disabled)return;const l=name.value.trim();if(!l||l.length>80){display({status:'INVALID'});return}busy=true;attempted=true;send.disabled=true;try{display(await client.requestDevice(site.value,l))}finally{busy=false}});
 check.addEventListener('click',async()=>{if(busy)return;busy=true;check.disabled=true;try{display(await client.requestStatus())}finally{busy=false;check.disabled=false}});
}
