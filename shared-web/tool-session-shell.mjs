// Shared Web owns one navigation, visual frame, and session-to-tool bridge.
// Owner page markup remains intact; server authorization is never inferred from UI.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {sharedToolPaths} from './tool-session-client.mjs';
const client=readFileSync(new URL('./tool-session-client.mjs',import.meta.url),'utf8');
const entry=String.raw`const banner=document.querySelector('[data-hc-tool-session]');
if(banner){
 const tool=banner.getAttribute('data-hc-tool-session'),message=banner.querySelector('[role=status]');
 const logout=banner.querySelector('[data-hc-signout]');
 let active=null,epoch=0;
 const run=async()=>{const e=++epoch;active?.invalidate();message.textContent='Checking shared employee sign-in…';
  const c=createSharedToolSession({tool,basePath:'/HobbyCorner'});active=c;if(logout)logout.hidden=true;
  c.onSessionInvalidated(()=>{if(e===epoch){message.textContent=({TOOL_DENIED:'Signed in. Tool access is not assigned.',DEVICE_DENIED:'Shared sign-in denied.',UNAVAILABLE:'Shared sign-in or tool connection temporarily unavailable.',SESSION_REQUIRED:'Sign in on the Hobby Corner dashboard.'})[c.getStatus()]??'Shared session unavailable.';if(logout)logout.hidden=c.getStatus()!=='TOOL_DENIED';}});
  if(await c.check()&&e===epoch){message.textContent='Signed in · Tool access assigned';if(logout)logout.hidden=false;
   if(tool==='products')window.dispatchEvent(new CustomEvent('hc:tool-session-ready',{detail:Object.freeze({get:c.get,onSessionInvalidated:c.onSessionInvalidated})}));
  }
 };
 if(logout)logout.addEventListener('click',async()=>{const c=active;logout.disabled=true;try{if(c)await c.logout();message.textContent='Signed out. Sign in on the Hobby Corner dashboard.';logout.hidden=true}catch{message.textContent='Sign-out could not be confirmed.'}finally{logout.disabled=false}});
 run();addEventListener('pagehide',()=>{epoch++;active?.invalidate()});
 addEventListener('pageshow',e=>{if(e.persisted)run()});
}`;
export const sharedToolSessionScript=client+'\n'+entry;
const hash=s=>"'sha256-"+createHash('sha256').update(s).digest('base64')+"'";
export const sharedToolSessionHash=hash(sharedToolSessionScript);
export const sharedToolUiStyle=`body{margin:0;min-width:0;background:#f3f6fa;color:#14283e;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif} .hc-shared-frame{display:flex;flex-direction:column;background:#102b48;color:white;padding:12px 18px;gap:8px;box-sizing:border-box;max-width:100%;font:14px system-ui,sans-serif} .hc-shared-frame a{color:inherit;text-decoration:none} .hc-shared-frame a:hover,.hc-shared-frame a:focus-visible{text-decoration:underline} .hc-shared-frame .hc-shared-brand{font-size:19px;font-weight:700;letter-spacing:.01em} .hc-shared-frame nav{display:flex;align-items:center;gap:6px 16px;flex-wrap:wrap} .hc-shared-frame nav a[aria-current=page]{font-weight:700;text-decoration:underline;text-underline-offset:4px} .hc-shared-session{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:10px 18px;background:#e6f0fb;border-bottom:1px solid #ccdced;font:14px system-ui,sans-serif;color:#14283e} .hc-shared-session p{margin:0} .hc-shared-session a{color:#1856a2} .hc-shared-session button{font:inherit;padding:6px 12px;border:1px solid #ccdced;border-radius:6px;background:#fff;color:#14283e;cursor:pointer} .hc-shared-session button[hidden]{display:none!important} .hc-shared-session .hc-shared-actions{display:flex;gap:12px;align-items:center} @media(max-width:600px){.hc-shared-frame,.hc-shared-session{padding:10px}.hc-shared-frame nav{gap:8px}.hc-shared-session{align-items:flex-start}}`;
export const sharedToolUiStyleHash=hash(sharedToolUiStyle);
const sessionConnect="https://timcorp-projects.com/HobbyCorner/private/session";
const productConnect="https://timcorp-projects.com/HobbyCorner/tools/product-manager/api/hc/v1/";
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
  if(session)out=out.replace(/((?:^|; )script-src )([^;]+)/,(_m,prefix,value)=>prefix+(value==="'none'"?sharedToolSessionHash:value+' '+sharedToolSessionHash)).replace("connect-src 'none'","connect-src "+sessionConnect+(tool==='products'?' '+productConnect:''));
  return out;
 };
 let seen=0;
 html=html.replace(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)">/gi,(_m,p)=>{seen++;return '<meta http-equiv="Content-Security-Policy" content="'+extend(p)+'">'});
 if(seen>1||(/http-equiv\s*=\s*["']?content-security-policy/i.test(html)&&seen!==1))throw Error('UNKNOWN_TOOL_META_CSP');
 const frame='<header class="hc-shared-frame" data-hc-shared-ui="1"><a class="hc-shared-brand" href="/HobbyCorner/">Hobby Corner</a><nav aria-label="Hobby Corner shared navigation">'+nav.map(([p,l])=>'<a href="/HobbyCorner'+p+'"'+(path===p?' aria-current="page"':'')+'>'+l+'</a>').join('')+'</nav></header>';
 const banner=session?'<aside class="hc-shared-session" data-hc-tool-session="'+tool+'"><p role="status" aria-live="polite">Checking shared employee sign-in…</p><div class="hc-shared-actions"><a href="/HobbyCorner/">Sign-in dashboard</a><button type="button" data-hc-signout hidden>Sign out</button></div></aside>':labels?'<aside class="hc-shared-session"><p>Label tools · No employee PIN required</p></aside>':'<aside class="hc-shared-session"><p>Owner administration · Separate Owner login not yet enabled</p></aside>';
 html=html.replace(/<\/head>/i,'<style>'+sharedToolUiStyle+'</style></head>').replace(/<body(?:\s[^>]*)?>/i,m=>m+frame+banner);
 if(session)html=html.replace(/<\/body>/i,'<script type="module">'+sharedToolSessionScript+'</script></body>');
 return {html,csp:extend(csp)};
}
