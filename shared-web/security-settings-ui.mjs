// Real Settings consumer. Mount only on explicit Security tab entry; never
// use fictional records, implicit permission grants or browser role evaluation.
import {createHcSecuritySettingsClient} from './security-settings-client.mjs';
const node=(d,tag,text)=>{const el=d.createElement(tag);if(text!==undefined)el.textContent=text;return el};
const same=(a,b)=>a===b||a&&b&&typeof a==='object'&&typeof b==='object'&&Array.isArray(a)===Array.isArray(b)&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
export function mountHcSecuritySettings({root,client=createHcSecuritySettingsClient(),documentRef=globalThis.document}={}){
 if(!root||!documentRef)throw Error('SETTINGS_ROOT_REQUIRED');
 const d=documentRef,button=(label,fn)=>{const b=node(d,'button',label);b.type='button';b.addEventListener('click',fn);return b};
 const heading=node(d,'h2','Owner security administration'),message=node(d,'p','Owner session required. Employee PIN sign-in does not grant Owner access.'),body=node(d,'div'),editor=node(d,'div'),authPanel=node(d,'section'),authMessage=node(d,'p','Enter the separate Owner password to manage roles.'),loginForm=node(d,'form'),passwordLabel=node(d,'label','Owner password'),password=node(d,'input'),loginButton=node(d,'button','Sign in as Owner'),logoutButton=node(d,'button','Sign out Owner');
 message.setAttribute('role','status');message.setAttribute('aria-live','polite');
 authMessage.setAttribute('role','status');authMessage.setAttribute('aria-live','polite');
 password.type='password';password.autocomplete='current-password';password.required=true;password.maxLength=1800;
 loginButton.type='submit';logoutButton.type='button';logoutButton.hidden=true;
 passwordLabel.append(password);loginForm.append(passwordLabel,loginButton);authPanel.append(authMessage,loginForm,logoutButton);
 let gen=0,loaded=null,busy=false,expiryTimer=null;
 const cancelExpiry=()=>{if(expiryTimer!==null)clearTimeout(expiryTimer);expiryTimer=null};
 const controls=node(d,'div');controls.className='actions';
 const loadButton=button('Check Owner session and reload roles',()=>void load());controls.append(loadButton);
 root.replaceChildren(heading,message,authPanel,controls,body,editor);
 const clear=()=>{gen++;client.invalidate();loaded=null;body.replaceChildren();editor.replaceChildren();};
 const status=s=>{message.textContent=({DENIED:'Owner authorization required.',SESSION_REQUIRED:'Owner session required. Sign in with the separate Owner password.',RATE_LIMITED:'Too many Owner password attempts. Try again after the security limit resets.',ALREADY_SIGNED_IN:'An Owner session is already active in this browser. Check its status and reload.',UNAVAILABLE:'Security administration is not connected.',STALE:'The record changed. Reload before trying again.',EXPIRED:'This preview expired.',UNKNOWN:'Outcome unknown. Inspect the recorded change status before another attempt.',READBACK_UNVERIFIED:'A receipt was found, but current role records could not be verified.',RECEIPT_VERIFIED:'Change receipt verified; current roles reloaded.',LOGGED_OUT:'Owner signed out.'})[s]??s};
 const explainAuth=s=>authMessage.textContent=({SESSION_REQUIRED:'Owner-only access. Employee PIN sign-in does not grant Owner access.',RATE_LIMITED:'Too many attempts. Wait before trying again.',NOT_VERIFIED:'Owner password could not be verified.',DENIED:'Owner sign-in was denied.',UNAVAILABLE:'Owner sign-in is unavailable.',ALREADY_SIGNED_IN:'An Owner session is already active. Reload the session status.'})[s]??'Owner-only role administration.';
 function showOwner(auth){
  cancelExpiry();
  const signedIn=auth?.status==='AUTHENTICATED';
  if(signedIn){const check=()=>{const remaining=auth.expiresAt-Date.now();if(remaining>0){expiryTimer=setTimeout(check,Math.min(2147483647,remaining));return}clear();showOwner({status:'SESSION_REQUIRED'});status('SESSION_REQUIRED')};expiryTimer=setTimeout(check,Math.min(2147483647,Math.max(0,auth.expiresAt-Date.now())))}
  loginForm.hidden=signedIn;password.value='';
  logoutButton.hidden=!signedIn;
  if(signedIn){authMessage.textContent='Owner session active until '+new Date(auth.expiresAt).toLocaleString()+'. Employee PIN sign-in does not grant Owner access.';message.textContent='Load current role records when ready.'}
  else explainAuth(auth?.status??'SESSION_REQUIRED');
 }
 loginForm.addEventListener('submit',async e=>{e.preventDefault();if(busy)return;let supplied=password.value;password.value='';busy=true;loginButton.disabled=true;authMessage.textContent='Checking Owner password…';try{const r=await client.ownerLogin(supplied);supplied='';password.value='';if(r.status==='AUTHENTICATED'){showOwner(r);busy=false;await load()}else{showOwner(r);status(r.status)}}finally{supplied='';password.value='';busy=false;loginButton.disabled=false}});
 logoutButton.addEventListener('click',async()=>{if(busy)return;busy=true;logoutButton.disabled=true;try{const r=await client.ownerLogout();loaded=null;body.replaceChildren();editor.replaceChildren();showOwner({status:'SESSION_REQUIRED'});status(r.status)}finally{busy=false;logoutButton.disabled=false}});
 const toolNames={products:'Product Manager',scanner:'Product Scanner',count:'Inventory Counting',orders:'Special Orders',receiving:'Receiving and Labels',schedule:'Schedule',pto:'PTO',payroll:'Payroll'};
 const toolName=x=>toolNames[x]??x;
 const human=x=>String(x).replace(/[._-]+/g,' ').replace(/^./,s=>s.toUpperCase());
 const ruleLabel=x=>toolName(x.toolId??'products')+' · '+(x.kind==='grant'?'Allow':'Restrict')+' · '+human(x.operationId)+' · '+human(x.scope.field)+' · Live Alpha 2';
 const ruleDetail=x=>Object.entries(x.scope).map(([k,v])=>k+': '+(k==='environment'&&v==='test'?'Live Alpha 2':v)).join(' / ');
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
   const summary=p.affectedCount+' employee policy record(s) affected. Security will independently resolve permissions; the Live Alpha 2 label is presentation only and does not alter stored scope.';
   editor.replaceChildren(node(d,'h3','Confirm security change'),node(d,'p',summary),node(d,'p','Reason: '+intent.reason));
   const confirm=button('Confirm change',async()=>{if(busy||g!==gen)return;busy=true;confirm.disabled=true;editor.replaceChildren(node(d,'p','Submitting confirmed change…'));try{const r=await client.confirm();status(r.status);if(client.getUncertain()){editor.replaceChildren(node(d,'p','Inspect the recorded result; do not repeat the change.'),button('Inspect change status',()=>void inspect()))}else{editor.replaceChildren();if(r.status!=='COMMITTED_REPORTED'){busy=false;await load();status(r.status)}}}finally{busy=false}});
   editor.append(confirm,button('Cancel',closeEditor));
  }finally{busy=false}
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
    const search=field(editor,'Find operation, field or scope','search'),toolFilter=select(editor,'Tool',[['','All tools'],...Array.from(new Set(o.rules.map(r=>r.toolId??'products'))).map(t=>[t,toolName(t)])]),kindFilter=select(editor,'Rule type',[['','Allow and restrict'],['grant','Allow'],['restrict','Restrict']]),selected=node(d,'p'),list=node(d,'div');editor.append(selected,list);
    const refresh=()=>{const term=search.value.trim().toLowerCase();for(const [,rule,l] of checks)l.hidden=!((!toolFilter.value||toolFilter.value===(rule.toolId??'products'))&&(!kindFilter.value||kindFilter.value===rule.kind)&&([ruleLabel(rule),rule.operationId,...Object.values(rule.scope)].join(' ').toLowerCase().includes(term)));selected.textContent=checks.filter(([c])=>c.checked).length+' selected rule(s); filtering preserves selections.'};search.addEventListener('input',refresh);toolFilter.addEventListener('change',refresh);kindFilter.addEventListener('change',refresh);
    for(const rule of o.rules){const l=node(d,'label'),c=node(d,'input');c.type='checkbox';c.checked=!!row?.rules.some(x=>same(x,rule));l.title=ruleDetail(rule);l.append(c,node(d,'span',ruleLabel(rule)));list.append(l);checks.push([c,rule,l]);c.addEventListener('change',refresh)}refresh();
    value=()=>({label:name.value.trim(),rules:checks.filter(([c])=>c.checked).map(([,r])=>r)})
   }else if(kind==='role.retire'){target=row.id;editor.append(node(d,'p','Retire '+row.label+' and remove its memberships.'))}
   else{
    const e=select(editor,'Employee',o.employees.map(x=>[x.employeeId,x.label]));target=()=>e.value;
    if(kind.startsWith('membership.')){
     const roles=r.document.roles.filter(x=>x.active);
     const s=select(editor,'Role',[]);
     const refresh=()=>{const eligible=roles.filter(x=>r.document.memberships.some(m=>m.employeeId===e.value&&m.roleId===x.id)===(kind==='membership.revoke'));s.replaceChildren(...eligible.map(x=>{const opt=node(d,'option',x.label);opt.value=x.id;return opt}));s.value=eligible[0]?.id??''};
     e.addEventListener('change',refresh);refresh();value=()=>s.value||null
    }else{let rules=[];const s=select(editor,'Exact operation and scope',[]);const refresh=()=>{rules=o.rules.filter(x=>r.document.individual.some(m=>m.employeeId===e.value&&same(m.rule,x))===(kind==='individual.revoke'));s.replaceChildren(...rules.map((x,i)=>{const opt=node(d,'option',ruleLabel(x));opt.value=String(i);return opt}));s.value=rules.length?'0':''};e.addEventListener('change',refresh);refresh();value=()=>s.value===''?null:rules[Number(s.value)]??null}
   }
   editor.append(button('Review change',()=>{const why=reason.value.trim(),t=typeof target==='function'?target():target,v=value();if(!why||why.length>250){status('Enter a reason.');return}if((kind.startsWith('membership.')||kind.startsWith('individual.'))&&(!t||v===null)){status('No eligible employee, role or exact rule selected.');return}void stage('role',{kind,target:t,value:v,expectedRevision:r.revision,reason:why})}),button('Cancel',closeEditor));
  }finally{busy=false}
 }
 function renderRoles(v,o){
  const s=node(d,'section');s.id='role-management';s.append(node(d,'h3','Roles and permissions'));
  if(v.status!=='OK'){s.append(node(d,'p','Role records unavailable or not authorized.'));body.append(s);return}
  for(const r of v.document.roles){const x=node(d,'article');x.append(node(d,'strong',r.label),node(d,'p',(r.active?'Active':'Retired')+' · '+r.rules.length+' exact rule(s) · '+v.document.memberships.filter(m=>m.roleId===r.id).length+' memberships'));if(r.active)x.append(button('Edit',()=>void roleEditor('role.update',r)),button('Retire',()=>void roleEditor('role.retire',r)));s.append(x)}
  if(o?.status==='OK'&&o.revision===v.revision){
   const staff=node(d,'section');staff.append(node(d,'h3','Employee assignments'));
   if(!o.employees.length)staff.append(node(d,'p','No eligible employees returned by Security.'));
   for(const e of o.employees){
    const assigned=v.document.memberships.filter(m=>m.employeeId===e.employeeId).map(m=>v.document.roles.find(r=>r.id===m.roleId)?.label??'Unavailable role');
    const individual=v.document.individual.filter(m=>m.employeeId===e.employeeId);
    const article=node(d,'article');article.append(node(d,'strong',e.label),node(d,'p',assigned.length?'Assigned roles: '+assigned.join(', '):'No assigned roles'),node(d,'p',individual.length+' individual rule(s)'));
    for(const i of individual)article.append(node(d,'p',ruleLabel(i.rule)));staff.append(article)
   }s.append(staff)
  }else s.append(node(d,'p','Employee options unavailable; assignments cannot be verified.'));
  s.append(button('Create role',()=>void roleEditor('role.create')),button('Assign role',()=>void roleEditor('membership.add')),button('Remove role',()=>void roleEditor('membership.revoke')),button('Add individual rule',()=>void roleEditor('individual.add')),button('Remove individual rule',()=>void roleEditor('individual.revoke')));body.append(s)
 }
 async function load(){
  if(busy)return;
  if(client.getUncertain()){editor.replaceChildren(button('Inspect change status',()=>void inspect()));return}
  clear();const g=gen;busy=true;loadButton.disabled=true;status('Loading current Security records…');
  try{const r=await client.load();if(g!==gen||!r)return;showOwner(r.owner);if(r.owner.status!=='AUTHENTICATED'){loaded=null;body.replaceChildren();editor.replaceChildren();status(r.owner.status);return}const o=r.roles.status==='OK'?await client.roleOptions():null;if(g!==gen)return;loaded={roles:r.roles};renderRoles(r.roles,o);status(r.roles.status==='OK'?'Current roles loaded. Changes require Owner authorization and server readback.':r.roles.status)}finally{busy=false;loadButton.disabled=false}
 }
 function deactivate(){cancelExpiry();clear();showOwner({status:'SESSION_REQUIRED'});status('Owner session required. Sign in with the separate Owner password.')}
 return Object.freeze({load,deactivate});
}
