// Shared Web owns one navigation, visual frame, and session-to-tool bridge.
// Owner page markup remains intact; server authorization is never inferred from UI.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {sharedToolPaths} from './tool-session-client.mjs';
const client=readFileSync(new URL('./tool-session-client.mjs',import.meta.url),'utf8');
const entry=String.raw`function mountAlphaWritePanel(panel,c,tool){
 if(!panel)return;
 const find=q=>panel.querySelector(q),status=find('[data-write-status]'),check=find('[data-write-check]'),receipt=find('[data-write-receipt]'),submit=find('[data-write-submit]'),form=find('form'),fields=[...form.querySelectorAll('input,select,button')];
 const key='hc-alpha-pending-'+tool;
 let pending=null,busy=false,closed=false;
 const validId=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
 try{const id=sessionStorage.getItem(key);if(validId(id))pending=id}catch{}
 const update=()=>{for(const x of fields)x.disabled=closed||busy||!!pending;check.disabled=closed||busy||!pending;receipt.textContent=pending?'Request ID: '+pending:''};
 const setPending=id=>{pending=id;try{if(id)sessionStorage.setItem(key,id);else sessionStorage.removeItem(key)}catch{}update()};
 const stop=()=>{closed=true;form.reset();update();status.textContent='Shared access ended. Sign in again to check any pending request.'};
 const result=r=>{
  if(closed)return;
  const b=r?.body;
  if(r.status===200&&b?.retryAllowed===false&&b.state==='verified'&&b.result?.requestId===pending&&validId(b.result.providerId)){
   status.textContent='Saved and independently verified in Lightspeed. Record ID: '+b.result.providerId;
   form.reset();if(tool==='products')adjust();setPending(null);return;
  }
  if(r.status===200&&b?.retryAllowed===false&&['conflict','revision_conflict'].includes(b.state)){
   status.textContent='Not applied: existing record, stale value or conflicting request. Refresh and review before starting a new action.';setPending(null);return;
  }
  status.textContent='The outcome is not confirmed. Do not submit again with a new request ID. Check the existing receipt or inspect Lightspeed.';
 };
 const readValue=n=>form.elements.namedItem(n)?.value.trim()??'';
 function command(){
  if(tool==='orders')return {operation:'customer.create',input:{first_name:readValue('first_name'),last_name:readValue('last_name'),email:readValue('email')||null,phone:readValue('phone')||null}};
  const op=tool==='scanner'?'product.create':readValue('operation');
  if(op==='product.create')return {operation:op,input:{name:readValue('name'),sku:readValue('sku'),retail:readValue('retail')}};
  const id=readValue('productId');return {operation:op,input:{productId:id,variantId:readValue('memberType')==='variant'?id:null,before:readValue('before'),value:readValue('value')}};
 }
 function adjust(){
  const op=readValue('operation');for(const el of panel.querySelectorAll('[data-operation-fields]')){const show=el.getAttribute('data-operation-fields')===(op==='product.create'?'create':'edit');el.hidden=!show;for(const x of el.querySelectorAll('input,select'))x.required=show&&x.hasAttribute('data-required')}
 }
 form.elements.namedItem('operation')?.addEventListener('change',adjust);
 if(tool==='products'){
  adjust();
  const fill=e=>{const d=e.detail;if(closed||busy||pending||!d||!validId(d.productId))return;form.elements.namedItem('productId').value=d.productId;form.elements.namedItem('memberType').value=d.variantId===null?'standard':'variant';const op=readValue('operation');if(op==='product.retail'&&typeof d.retail?.amount==='string')form.elements.namedItem('before').value=d.retail.amount;if(op==='product.name'&&typeof d.name==='string')form.elements.namedItem('before').value=d.name};
  window.addEventListener('hc:alpha-product-detail',fill);c.onSessionInvalidated(()=>window.removeEventListener('hc:alpha-product-detail',fill));
 }
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(closed||busy||pending)return;
  const cmd=command();
  if(!cmd.input||Object.values(cmd.input).some(v=>v==='')){status.textContent='Complete the required fields.';return}
  if((cmd.operation==='product.create'&&!/^(0|[1-9]\d{0,9})(\.\d{1,6})?$/.test(cmd.input.retail))||(cmd.operation==='product.retail'&&(!/^(0|[1-9]\d{0,9})(\.\d{1,6})?$/.test(cmd.input.before)||!/^(0|[1-9]\d{0,9})(\.\d{1,6})?$/.test(cmd.input.value)))||(['product.name','product.retail'].includes(cmd.operation)&&!validId(cmd.input.productId))){status.textContent='Check the exact ID and decimal values.';return}
  let requestId;try{requestId=crypto.randomUUID()}catch{status.textContent='Secure request ID unavailable.';return}
  busy=true;setPending(requestId);status.textContent='Submitting an actual Lightspeed change. The request will be verified by reading the saved record.';
  try{result(await c.mutate({...cmd,requestId}))}catch{if(!closed)status.textContent='Outcome not confirmed. Use Check saved receipt; do not create a new request.'}
  finally{busy=false;update()}
 });
 check.addEventListener('click',async()=>{if(closed||busy||!pending)return;busy=true;update();status.textContent='Checking the original saved request without repeating the write…';try{result(await c.mutationStatus(pending))}catch{if(!closed)status.textContent='Receipt not available. Do not repeat the action with a new ID.'}finally{busy=false;update()}});
 c.onSessionInvalidated(stop);status.textContent=pending?'Previous request pending. Check the existing receipt.':'Ready for live changes. This uses the actual Lightspeed store.';update();
}

function mountAlphaCatalogPanel(panel,c){
 if(!panel)return;
 const find=q=>panel.querySelector(q),code=find('[data-code]'),kind=find('[data-kind]'),lookup=find('[data-lookup]'),member=find('[data-member]'),variant=find('[data-variant]'),detail=find('[data-detail]'),status=find('[data-status]'),results=find('[data-results]'),controls=[code,kind,lookup,member,variant,detail];let generation=0,closed=false;
 const put=(tag,t,parent)=>{const n=panel.ownerDocument.createElement(tag);n.textContent=t;parent.append(n);return n};
 const live=n=>!closed&&n===generation;
 const clear=()=>{results.replaceChildren()};
 function begin(t){const n=++generation;clear();status.textContent=t;return n}
 function stop(){closed=true;generation++;clear();controls.forEach(x=>x.disabled=true);code.value='';member.value='';status.textContent='Shared access ended. Refresh after signing in.'}
 const err=n=>{if(live(n)){clear();status.textContent='Live catalog request unavailable or not authorized. No record selected.'}};
 async function load(id,v){
  if(closed||!/^[A-Za-z0-9_-]{1,100}$/.test(id))return;
  const n=begin('Reading verified member detail…');
  try{
   const r=await c.get('/api/hc/v1/products/'+id+'?variantId='+encodeURIComponent(v??''));if(!live(n))return;
   const b=r.body,d=b?.data;if(r.status!==200||b.version!=='hc.alpha.read/1'||b.readOnly!==true||d?.productId!==id||d.variantId!==v)throw Error('INVALID_RESULT');
   put('strong',d.name??'Name not returned',results);
   const dl=put('dl','',results);for(const [k,x] of [['Product member ID',d.productId],['Variant member',d.variantId??'Not a variant'],['SKU',d.sku],['Retail (excl. tax)',d.retail?d.retail.currency+' '+d.retail.amount:undefined],['Description',d.description],['Identifiers',d.identifiers?.map(i=>i.kind+': '+i.value).join(' · ')]]){
    put('dt',k,dl);put('dd',typeof x==='string'?x:'Not verified / not supplied',dl);
   }
   status.textContent='Actual Lightspeed detail · Some fields may be unavailable. Lookup has not changed the record.';window.dispatchEvent(new CustomEvent('hc:alpha-product-detail',{detail:structuredClone(d)}));
  }catch{err(n)}
 }
 async function search(){
  if(closed)return;const value=code.value.trim();if(!value||value.length>256)return;
  const n=begin('Looking up exact code candidates…');
  try{const r=await c.get('/api/hc/v1/catalog/lookup?'+new URLSearchParams({kind:kind.value,value}));if(!live(n))return;
   const b=r.body,d=b?.data;if(r.status!==200||b.version!=='hc.alpha.read/1'||b.readOnly!==true||!Array.isArray(d?.candidates))throw Error('INVALID_RESULT');
   if(!d.candidates.length){status.textContent='No verified candidate in the returned results. Catalog coverage is incomplete; this does not prove no match.';return}
   status.textContent='Select the actual item explicitly. Candidate coverage is incomplete; no automatic selection.';
   for(const item of d.candidates){if(!/^[A-Za-z0-9_-]{1,100}$/.test(item.productId)||!(item.variantId===null||item.variantId===item.productId))continue;const b=put('button',item.name+' — '+item.productId,results);b.type='button';b.addEventListener('click',()=>{if(live(n))void load(item.productId,item.variantId)})}
  }catch{err(n)}
 }
 controls.forEach(x=>x.disabled=false);status.textContent='Ready for live read-only catalog testing.';
 lookup.onclick=()=>void search();code.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();if(!e.repeat)void search()}};
 detail.onclick=()=>{const id=member.value.trim();if(!/^[A-Za-z0-9_-]{1,100}$/.test(id)){status.textContent='Enter a valid Lightspeed product member ID.';return}void load(id,variant.value==='variant'?id:null)};
 c.onSessionInvalidated(stop);
}

const banner=document.querySelector('[data-hc-tool-session]');
if(banner){
 const tool=banner.getAttribute('data-hc-tool-session'),message=banner.querySelector('[role=status]');
 const logout=banner.querySelector('[data-hc-signout]');
 let active=null,epoch=0;
 const run=async()=>{const e=++epoch;active?.invalidate();message.textContent='Checking shared employee sign-in…';
  const c=createSharedToolSession({tool,basePath:'/HobbyCorner'});active=c;if(logout)logout.hidden=true;
  c.onSessionInvalidated(()=>{if(e===epoch){message.textContent=({TOOL_DENIED:'Signed in. Tool access is not assigned.',DEVICE_DENIED:'Shared sign-in denied.',UNAVAILABLE:'Shared sign-in or tool connection temporarily unavailable.',SESSION_REQUIRED:'Sign in on the Hobby Corner dashboard.'})[c.getStatus()]??'Shared session unavailable.';if(logout)logout.hidden=c.getStatus()!=='TOOL_DENIED';}});
  if(await c.check()&&e===epoch){message.textContent='Signed in · Tool access assigned';if(logout)logout.hidden=false;
   mountAlphaCatalogPanel(document.querySelector('[data-hc-alpha-catalog]'),c);
   mountAlphaWritePanel(document.querySelector('[data-hc-alpha-write]'),c,tool);
   if(tool==='products')window.dispatchEvent(new CustomEvent('hc:tool-session-ready',{detail:Object.freeze({get:c.get,mutate:c.mutate,mutationStatus:c.mutationStatus,onSessionInvalidated:c.onSessionInvalidated})}));
  }
 };
 if(logout)logout.addEventListener('click',async()=>{const c=active;logout.disabled=true;try{if(c)await c.logout();message.textContent='Signed out. Sign in on the Hobby Corner dashboard.';logout.hidden=true}catch{message.textContent='Sign-out could not be confirmed.'}finally{logout.disabled=false}});
 run();addEventListener('pagehide',()=>{epoch++;active?.invalidate()});
 addEventListener('pageshow',e=>{if(e.persisted)run()});
}`;
export const sharedToolSessionScript=client+'\n'+entry;
const hash=s=>"'sha256-"+createHash('sha256').update(s).digest('base64')+"'";
export const sharedToolSessionHash=hash(sharedToolSessionScript);
export const sharedToolUiStyle=`body{margin:0;min-width:0;background:#f3f6fa;color:#14283e;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif} .hc-shared-frame{display:flex;flex-direction:column;background:#102b48;color:white;padding:12px 18px;gap:8px;box-sizing:border-box;max-width:100%;font:14px system-ui,sans-serif} .hc-shared-frame a{color:inherit;text-decoration:none} .hc-shared-frame a:hover,.hc-shared-frame a:focus-visible{text-decoration:underline} .hc-shared-frame .hc-shared-brand{font-size:19px;font-weight:700;letter-spacing:.01em} .hc-shared-frame nav{display:flex;align-items:center;gap:6px 16px;flex-wrap:wrap} .hc-shared-frame nav a[aria-current=page]{font-weight:700;text-decoration:underline;text-underline-offset:4px} .hc-shared-session{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:10px 18px;background:#e6f0fb;border-bottom:1px solid #ccdced;font:14px system-ui,sans-serif;color:#14283e} .hc-shared-session p{margin:0} .hc-shared-session a{color:#1856a2} .hc-shared-session button{font:inherit;padding:6px 12px;border:1px solid #ccdced;border-radius:6px;background:#fff;color:#14283e;cursor:pointer} .hc-shared-session button[hidden]{display:none!important} .hc-shared-session .hc-shared-actions{display:flex;gap:12px;align-items:center} .hc-alpha-catalog{margin:12px auto;padding:14px;max-width:1200px;box-sizing:border-box;border:1px solid #ccdced;border-radius:10px;background:white;font:15px system-ui,sans-serif;color:#14283e} .hc-alpha-catalog h2{margin:0 0 8px;font-size:19px} .hc-alpha-fields{display:flex;flex-wrap:wrap;align-items:end;gap:8px} .hc-alpha-fields label{display:grid;gap:4px;flex:1;min-width:120px} .hc-alpha-catalog input,.hc-alpha-catalog select,.hc-alpha-catalog button{font:inherit;padding:8px;min-height:40px;border:1px solid #ccdced;border-radius:6px;color:#14283e;background:#fff;max-width:100%;box-sizing:border-box} .hc-alpha-catalog button{cursor:pointer;background:#1856a2;color:#fff} .hc-alpha-catalog [hidden]{display:none!important} .hc-alpha-catalog button:disabled{opacity:.5;cursor:not-allowed} .hc-alpha-catalog [data-results]{display:flex;gap:8px;flex-wrap:wrap;overflow-wrap:anywhere} .hc-alpha-catalog dl{width:100%;margin:8px 0} .hc-alpha-catalog dt{font-weight:600} .hc-alpha-catalog dd{margin:0 0 8px} @media(max-width:600px){.hc-shared-frame,.hc-shared-session{padding:10px}.hc-shared-frame nav{gap:8px}.hc-shared-session{align-items:flex-start}}`;
export const sharedToolUiStyleHash=hash(sharedToolUiStyle);
const sessionConnect="https://timcorp-projects.com/HobbyCorner/private/session";
const alphaTools=new Set(['products','scanner','count']);
const writeTools=new Set(['products','scanner','orders']);
const alphaConnect=tool=>'https://timcorp-projects.com/HobbyCorner'+sharedToolPaths[tool]+'/api/hc/v1/';
const tools=new Map(Object.entries(sharedToolPaths).map(([id,p])=>[p+'/',id]));
const nav=[['/','Dashboard'],['/employee/','Employee Home'],['/tools/product-manager/','Products'],['/tools/product-scanner/','Scanner'],['/tools/inventory-counting/','Inventory'],['/tools/special-orders/','Orders'],['/tools/preorders/','Preorders'],['/tools/gw-preorders/','GW Preorders'],['/tools/receiving/','Receiving'],['/tools/split-recall/','Split / Recall'],['/tools/labels/','Labels'],['/tools/rewards/','Rewards'],['/downloads/','Downloads'],['/admin/settings/','Settings']];
export function decorateSharedToolShell(path,html,csp){
 const tool=tools.get(path),labels=path==='/tools/labels/',admin=tool==='settings';
 if(!tool&&!labels)return {html,csp};
 if(typeof html!=='string'||typeof csp!=='string'||!csp.includes("connect-src 'none'")||!/<body(?:\s[^>]*)?>/i.test(html)||!/<\/body>/i.test(html)||!/<\/head>/i.test(html))throw Error('REVIEWED_TOOL_SHELL_REQUIRED');
 const session=!!tool&&!admin;
 const extend=p=>{
  if(!p.includes("connect-src 'none'")||!/(?:^|; )script-src [^;]+/.test(p)||!/(?:^|; )style-src [^;]+/.test(p))throw Error('REVIEWED_TOOL_CSP_REQUIRED');
  let out=p.replace(/((?:^|; )style-src )([^;]+)/,(_m,prefix,value)=>prefix+(value==="'none'"?sharedToolUiStyleHash:value+' '+sharedToolUiStyleHash));
  if(session)out=out.replace(/((?:^|; )script-src )([^;]+)/,(_m,prefix,value)=>prefix+(value==="'none'"?sharedToolSessionHash:value+' '+sharedToolSessionHash)).replace("connect-src 'none'","connect-src "+sessionConnect+(alphaTools.has(tool)||writeTools.has(tool)?' '+alphaConnect(tool):''));
  return out;
 };
 let seen=0;
 html=html.replace(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)">/gi,(_m,p)=>{seen++;return '<meta http-equiv="Content-Security-Policy" content="'+extend(p)+'">'});
 if(seen>1||(/http-equiv\s*=\s*["']?content-security-policy/i.test(html)&&seen!==1))throw Error('UNKNOWN_TOOL_META_CSP');
 const frame='<header class="hc-shared-frame" data-hc-shared-ui="1"><a class="hc-shared-brand" href="/HobbyCorner/">Hobby Corner</a><nav aria-label="Hobby Corner shared navigation">'+nav.map(([p,l])=>'<a href="/HobbyCorner'+p+'"'+(path===p?' aria-current="page"':'')+'>'+l+'</a>').join('')+'</nav></header>';
 const alphaPanel=alphaTools.has(tool)?'<section class="hc-alpha-catalog" data-hc-alpha-catalog><h2>Live catalog lookup — Alpha 2</h2><p>Enter an exact identifier or a known Lightspeed product member ID. Lookup does not change records. Supported live changes are available in the workflow controls below.</p><div class="hc-alpha-fields"><label>Identifier type<select data-kind disabled><option>SKU</option><option>CUSTOM</option><option>UPC</option><option>EAN</option><option>ISBN</option><option>ITF</option><option>JAN</option></select></label><label>Scan or enter code<input data-code autocomplete="off" disabled></label><button type="button" data-lookup disabled>Lookup</button></div><details><summary>Read by known Lightspeed product member ID</summary><div class="hc-alpha-fields"><label>Member ID<input data-member autocomplete="off" disabled></label><label>Member type<select data-variant disabled><option value="standard">Standard / composite</option><option value="variant">Variant member</option></select></label><button type="button" data-detail disabled>Read detail</button></div></details><p role="status" aria-live="polite" data-status>Sign in with an assigned Alpha test account.</p><div data-results></div></section>':'';
 const createFields='<div class="hc-alpha-fields" data-operation-fields="create"><label>Product name<input name="name" data-required maxlength="256" disabled></label><label>Exact SKU / custom code<input name="sku" data-required maxlength="256" autocomplete="off" disabled></label><label>Retail price excluding tax<input name="retail" data-required inputmode="decimal" disabled></label></div>';
 const editFields='<div class="hc-alpha-fields" data-operation-fields="edit" hidden><label>Exact Lightspeed member ID<input name="productId" data-required disabled></label><label>Member type<select name="memberType" disabled><option value="standard">Standard</option><option value="variant">Variant member</option></select></label><label>Current value<input name="before" data-required disabled></label><label>New value<input name="value" data-required disabled></label></div>';
 const customerFields='<div class="hc-alpha-fields"><label>First name<input name="first_name" maxlength="128" required disabled></label><label>Last name<input name="last_name" maxlength="128" required disabled></label><label>Email (optional)<input name="email" type="email" maxlength="256" disabled></label><label>Phone (optional)<input name="phone" maxlength="64" disabled></label></div>';
 const writePanel=writeTools.has(tool)?'<section class="hc-alpha-catalog" data-hc-alpha-write><h2>Live Lightspeed changes — Alpha 2</h2><p>Changes are real. Use a new item/customer or an intended existing test record. One request is saved and verified before another can be submitted. No payments or account credit changes.</p><form autocomplete="off">'+(tool==='orders'?customerFields:tool==='products'?'<label>Action<select name="operation" disabled><option value="product.create">Create standard product</option><option value="product.retail">Change retail price (excl. tax)</option><option value="product.name">Rename standard product</option></select></label>'+createFields+editFields:createFields) +'<button type="submit" data-write-submit disabled>Save actual change</button></form><button type="button" data-write-check disabled>Check saved receipt</button><p data-write-receipt></p><p role="status" aria-live="polite" data-write-status>Sign in with an assigned Alpha test account.</p></section>':'';
 const banner=session?'<aside class="hc-shared-session" data-hc-tool-session="'+tool+'"><p role="status" aria-live="polite">Checking shared employee sign-in…</p><div class="hc-shared-actions"><a href="/HobbyCorner/">Sign-in dashboard</a><button type="button" data-hc-signout hidden>Sign out</button></div></aside>':labels?'<aside class="hc-shared-session"><p>Label tools · No employee PIN required</p></aside>':'<aside class="hc-shared-session"><p>Owner administration · Separate Owner login not yet enabled</p></aside>';
 html=html.replace(/<\/head>/i,'<style>'+sharedToolUiStyle+'</style></head>').replace(/<body(?:\s[^>]*)?>/i,m=>m+frame+banner+alphaPanel+writePanel);
 if(session)html=html.replace(/<\/body>/i,'<script type="module">'+sharedToolSessionScript+'</script></body>');
 return {html,csp:extend(csp)};
}
