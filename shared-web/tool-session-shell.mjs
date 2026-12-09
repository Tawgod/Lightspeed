// Shared Web owns one navigation, visual frame, and session-to-tool bridge.
// Owner page markup remains intact; server authorization is never inferred from UI.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {sharedToolPaths} from './tool-session-client.mjs';
import {sharedFrameStart,sharedFrameEnd,sharedFrameStyle,sharedHeaderScript,frameStyleHash,headerScriptHash} from './shared-page-frame.mjs';
const client=readFileSync(new URL('./tool-session-client.mjs',import.meta.url),'utf8');
const entry=String.raw`function mountAlphaCatalogPanel(panel,c){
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
   status.textContent='Actual Lightspeed detail · Read-only · Some fields may be unavailable. Nothing saved or changed.';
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
 let active=null,epoch=0;
 const run=async event=>{const e=++epoch;active?.invalidate();active=null;const {status,body}=event.detail??{};
  if(status!==200){message.textContent=status===401?'Sign in using the PIN in the header.':'Shared employee sign-in unavailable.';return}
  message.textContent='Checking assigned tool access…';
  // Consume the actual header status response once, only within this page.
  // The normal client still validates identity, expiry and tool assignment;
  // business GETs use the existing server-authorized transport.
  let initial=true;
  const c=createSharedToolSession({tool,basePath:'/HobbyCorner',fetchImpl:(path,options)=>{
   if(initial&&path==='/HobbyCorner/private/session'&&(!options?.method||options.method==='GET')){initial=false;return Promise.resolve(new Response(JSON.stringify(body),{status:200,headers:{'Content-Type':'application/json'}}))}
   return fetch(path,options);
  }});active=c;
  c.onSessionInvalidated(()=>{if(e===epoch){message.textContent=({TOOL_DENIED:'Signed in · Tool access is not assigned.',DEVICE_DENIED:'Shared sign-in denied.',UNAVAILABLE:'Shared sign-in or tool connection temporarily unavailable.',SESSION_REQUIRED:'Shared tool access ended. Check the header to sign in.'})[c.getStatus()]??'Shared session unavailable.';}});
  if(await c.check()&&e===epoch){message.textContent='Tool access assigned';
   mountAlphaCatalogPanel(document.querySelector('[data-hc-alpha-catalog]'),c);
   if(tool==='products')window.dispatchEvent(new CustomEvent('hc:tool-session-ready',{detail:Object.freeze({get:c.get,onSessionInvalidated:c.onSessionInvalidated})}));
  }
 };
 addEventListener('hc:header-session',run);
 addEventListener('pagehide',()=>{epoch++;active?.invalidate();active=null});
}`;
export const sharedToolSessionScript=client+'\n'+entry+'\n'+sharedHeaderScript;
const hash=s=>"'sha256-"+createHash('sha256').update(s).digest('base64')+"'";
export const sharedToolSessionHash=hash(sharedToolSessionScript);
export const sharedToolUiStyle=sharedFrameStyle+`.hc-alpha-catalog{margin:12px auto;padding:14px;max-width:1200px;box-sizing:border-box;border:1px solid #ccdced;border-radius:10px;background:white;font:15px system-ui,sans-serif;color:#14283e} .hc-alpha-catalog h2{margin:0 0 8px;font-size:19px} .hc-alpha-fields{display:flex;flex-wrap:wrap;align-items:end;gap:8px} .hc-alpha-fields label{display:grid;gap:4px;flex:1;min-width:120px} .hc-alpha-catalog input,.hc-alpha-catalog select,.hc-alpha-catalog button{font:inherit;padding:8px;min-height:40px;border:1px solid #ccdced;border-radius:6px;color:#14283e;background:#fff;max-width:100%;box-sizing:border-box} .hc-alpha-catalog button{cursor:pointer;background:#1856a2;color:#fff} .hc-alpha-catalog button:disabled{opacity:.5;cursor:not-allowed} .hc-alpha-catalog [data-results]{display:flex;gap:8px;flex-wrap:wrap;overflow-wrap:anywhere} .hc-alpha-catalog dl{width:100%;margin:8px 0} .hc-alpha-catalog dt{font-weight:600} .hc-alpha-catalog dd{margin:0 0 8px} `;
export const sharedToolUiStyleHash=hash(sharedToolUiStyle);
const sessionConnect="https://timcorp-projects.com/HobbyCorner/private/session";
const alphaTools=new Set(['products','scanner','count']);
const alphaConnect=tool=>'https://timcorp-projects.com/HobbyCorner'+sharedToolPaths[tool]+'/api/hc/v1/';
const tools=new Map(Object.entries(sharedToolPaths).map(([id,p])=>[p+'/',id]));
export function decorateSharedToolShell(path,html,csp){
 const tool=tools.get(path),labels=path==='/tools/labels/',admin=tool==='settings';
 if(!tool&&!labels)return {html,csp};
 if(typeof html!=='string'||typeof csp!=='string'||!csp.includes("connect-src 'none'")||!/<body(?:\s[^>]*)?>/i.test(html)||!/<\/body>/i.test(html)||!/<\/head>/i.test(html))throw Error('REVIEWED_TOOL_SHELL_REQUIRED');
 const session=!!tool&&!admin;
 const sessionHash=session?sharedToolSessionHash:headerScriptHash;
 const extend=p=>{
  if(!p.includes("connect-src 'none'")||!/(?:^|; )script-src [^;]+/.test(p)||!/(?:^|; )style-src [^;]+/.test(p))throw Error('REVIEWED_TOOL_CSP_REQUIRED');
  let out=p.replace(/((?:^|; )style-src )([^;]+)/,(_m,prefix,value)=>prefix+(value==="'none'"?sharedToolUiStyleHash:value+' '+sharedToolUiStyleHash));
  out=out.replace(/((?:^|; )script-src )([^;]+)/,(_m,prefix,value)=>prefix+(value==="'none'"?sessionHash:value+' '+sessionHash)).replace("connect-src 'none'","connect-src "+sessionConnect+' '+sessionConnect+'/login '+sessionConnect+'/logout'+(alphaTools.has(tool)?' '+alphaConnect(tool):''));
  return out;
 };
 let seen=0;
 html=html.replace(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)">/gi,(_m,p)=>{seen++;return '<meta http-equiv="Content-Security-Policy" content="'+extend(p)+'">'});
 if(seen>1||(/http-equiv\s*=\s*["']?content-security-policy/i.test(html)&&seen!==1))throw Error('UNKNOWN_TOOL_META_CSP');
 const alphaPanel=alphaTools.has(tool)?'<section class="hc-alpha-catalog" data-hc-alpha-catalog><h2>Live catalog lookup — Alpha 2</h2><p>Read-only test. Enter an exact identifier or a known Lightspeed product member ID. Counting, creation and editing are not enabled by this test.</p><div class="hc-alpha-fields"><label>Identifier type<select data-kind disabled><option>SKU</option><option>CUSTOM</option><option>UPC</option><option>EAN</option><option>ISBN</option><option>ITF</option><option>JAN</option></select></label><label>Scan or enter code<input data-code autocomplete="off" disabled></label><button type="button" data-lookup disabled>Lookup</button></div><details><summary>Read by known Lightspeed product member ID</summary><div class="hc-alpha-fields"><label>Member ID<input data-member autocomplete="off" disabled></label><label>Member type<select data-variant disabled><option value="standard">Standard / composite</option><option value="variant">Variant member</option></select></label><button type="button" data-detail disabled>Read detail</button></div></details><p role="status" aria-live="polite" data-status>Sign in with an assigned Alpha test account.</p><div data-results></div></section>':'';
 const banner=session?'<p class="hc-tool-access" data-hc-tool-session="'+tool+'" role="group"><span role="status" aria-live="polite">Checking assigned tool access…</span></p>':labels?'<p class="hc-tool-access">Label tools · Employee PIN is optional</p>':'<p class="hc-tool-access">Owner administration · Employee sign-in does not grant Owner access</p>';
 // Remove only the original outer page header; inner workflow headers/tabs remain intact.
 html=html.replace(/(<body(?:\s[^>]*)?>)\s*<header\b[^>]*>[\s\S]*?<\/header>/i,'$1');
 html=html.replace(/<\/head>/i,'<style>'+sharedToolUiStyle+'</style></head>').replace(/<body(?:\s[^>]*)?>/i,'<body class="hc-framed">'+sharedFrameStart(path)+banner+alphaPanel);
 html=html.replace(/<\/body>/i,sharedFrameEnd+'<script'+(session?' type="module"':'')+'>'+(session?sharedToolSessionScript:sharedHeaderScript)+'</script></body>');
 return {html,csp:extend(csp)};
}
