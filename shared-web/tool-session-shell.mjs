// Shared Web owns one navigation, visual frame, and session-to-tool bridge.
// Owner page markup remains intact; server authorization is never inferred from UI.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {sharedToolPaths} from './tool-session-client.mjs';
import {sharedFrameStart,sharedFrameEnd,sharedFrameStyle,sharedHeaderScript,frameStyleHash,headerScriptHash} from './shared-page-frame.mjs';
const client=readFileSync(new URL('./tool-session-client.mjs',import.meta.url),'utf8');
const entry=String.raw`const banner=document.querySelector('[data-hc-tool-session]');
if(banner){
 const tool=banner.getAttribute('data-hc-tool-session'),message=banner.querySelector('[role=status]');
 let active=null,epoch=0;
 const run=async event=>{const e=++epoch;active?.invalidate();active=null;const {status,body}=event.detail??{};
  if(status!==200){message.textContent=status===401?(location.pathname.endsWith('/tools/labels/')?'Label settings are available. Sign in only to retrieve protected PO/product records.':'Sign in using the PIN in the header.'):'Shared employee sign-in unavailable.';return}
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
   window.dispatchEvent(new CustomEvent('hc:tool-session-ready',{detail:Object.freeze({tool,get:c.get,mutate:c.mutate,mutationStatus:c.mutationStatus,onSessionInvalidated:c.onSessionInvalidated})}));
  }
 };
 addEventListener('hc:header-session',run);
 addEventListener('pagehide',()=>{epoch++;active?.invalidate();active=null});
}`;
export const sharedToolSessionScript=client+'\n'+entry+'\n'+sharedHeaderScript;
// A temporary business-service 503 does not prove that the employee session ended.
// Keep the existing 401/403 invalidation and revalidation unchanged.
const ordersClient=client.replace("if([401,403,503].includes(r.status)){invalidate();throw Error('SESSION_REQUIRED')}","if([401,403].includes(r.status)){invalidate();throw Error('SESSION_REQUIRED')}if(r.status===503)throw Error('SERVICE_UNAVAILABLE');");
if(ordersClient===client)throw Error('ORDERS_SESSION_SEAM_CHANGED');
const ordersSessionScript=ordersClient+'\n'+entry+'\n'+sharedHeaderScript;
const hash=s=>"'sha256-"+createHash('sha256').update(s).digest('base64')+"'";
export const sharedToolSessionHash=hash(sharedToolSessionScript);
export const sharedToolUiStyle=sharedFrameStyle;
export const sharedToolUiStyleHash=hash(sharedToolUiStyle);
const sessionConnect="https://timcorp-projects.com/HobbyCorner/private/session";
const alphaTools=new Set(['products','scanner','count','receiving']);
const writeTools=new Set(['products','scanner','orders']);
const alphaConnect=tool=>'https://timcorp-projects.com/HobbyCorner'+sharedToolPaths[tool]+'/api/hc/v1/';
const tools=new Map(Object.entries(sharedToolPaths).map(([id,p])=>[p+'/',id]));
export function decorateSharedToolShell(path,html,csp){
 const orderSettings=path==='/tools/special-orders/settings/',labels=path==='/tools/labels/',tool=orderSettings?'orders':labels?'receiving':tools.get(path),admin=tool==='settings';
 if(!tool&&!labels)return {html,csp};
 if(typeof html!=='string'||typeof csp!=='string'||!csp.includes("connect-src 'none'")||!/<body(?:\s[^>]*)?>/i.test(html)||!/<\/body>/i.test(html)||!/<\/head>/i.test(html))throw Error('REVIEWED_TOOL_SHELL_REQUIRED');
 const privateView=['schedule','pto','payroll'].includes(tool);
 const session=!!tool&&!admin&&!privateView&&!orderSettings;
 const toolScript=(tool==='orders'||tool==='products')?ordersSessionScript:sharedToolSessionScript;
 const sessionHash=session?(tool==='orders'||tool==='products'?hash(toolScript):sharedToolSessionHash):headerScriptHash;
 const extend=p=>{
  if(!p.includes("connect-src 'none'")||!/(?:^|; )script-src [^;]+/.test(p)||!/(?:^|; )style-src [^;]+/.test(p))throw Error('REVIEWED_TOOL_CSP_REQUIRED');
  let out=p.replace(/((?:^|; )style-src )([^;]+)/,(_m,prefix,value)=>prefix+(value==="'none'"?sharedToolUiStyleHash:value+' '+sharedToolUiStyleHash));
  out=out.replace(/((?:^|; )script-src )([^;]+)/,(_m,prefix,value)=>prefix+(value==="'none'"?sessionHash:value+' '+sessionHash)).replace("connect-src 'none'","connect-src "+sessionConnect+' '+sessionConnect+'/login '+sessionConnect+'/logout'+(!orderSettings&&(alphaTools.has(tool)||writeTools.has(tool))?' '+alphaConnect(tool):''));
  return out;
 };
 let seen=0;
 html=html.replace(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)">/gi,(_m,p)=>{seen++;return '<meta http-equiv="Content-Security-Policy" content="'+extend(p)+'">'});
 if(seen>1||(/http-equiv\s*=\s*["']?content-security-policy/i.test(html)&&seen!==1))throw Error('UNKNOWN_TOOL_META_CSP');
 const banner=orderSettings?'<p class="hc-tool-access">Order settings · Assigned configuration permission required</p>':privateView?'<p class="hc-tool-access">'+(tool==='payroll'?'Owner payroll access · reporting connection pending':'Personal employee access · return to Employee Home and re-enter your existing Timeclock PIN')+'</p>':session?'<p class="hc-tool-access" data-hc-tool-session="'+tool+'" role="group"><span role="status" aria-live="polite">Checking assigned tool access…</span></p>':labels?'<p class="hc-tool-access">Label tools · Employee PIN is optional</p>':'<p class="hc-tool-access">Owner administration · Employee sign-in does not grant Owner access</p>';
 // Remove only the original outer page header; inner workflow headers/tabs remain intact.
 html=html.replace(/(<body(?:\s[^>]*)?>)\s*<header\b[^>]*>[\s\S]*?<\/header>/i,'$1');
 html=html.replace(/<\/head>/i,'<style>'+sharedToolUiStyle+'</style></head>').replace(/<body(?:\s[^>]*)?>/i,'<body class="hc-framed">'+sharedFrameStart(path)+banner);
 html=html.replace(/<\/body>/i,sharedFrameEnd+'<script'+(session?' type="module"':'')+'>'+(session?toolScript:sharedHeaderScript)+'</script></body>');
 return {html,csp:extend(csp)};
}
