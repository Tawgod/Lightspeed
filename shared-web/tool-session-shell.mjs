// Shared Web-owned, data-free presentation adapter for disconnected tool shells.
// The existing exact owner page bytes are retained except for the reviewed
// status component and its CSP. No provider or business route is activated.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {sharedToolPaths} from './tool-session-client.mjs';
const client=readFileSync(new URL('./tool-session-client.mjs',import.meta.url),'utf8');
const entry=String.raw`const banner=document.querySelector('[data-hc-tool-session]');
if(banner){
 const tool=banner.getAttribute('data-hc-tool-session'),message=banner.querySelector('[role=status]');
 let active=null,epoch=0;
 const run=async()=>{const e=++epoch;active?.invalidate();message.textContent='Checking shared employee sign-in…';
  const c=createSharedToolSession({tool,basePath:'/HobbyCorner'});active=c;
  c.onSessionInvalidated(()=>{if(e===epoch)message.textContent=({TOOL_DENIED:'Signed in. Tool access is not assigned.',DEVICE_DENIED:'This computer is not authorized.',UNAVAILABLE:'Shared sign-in temporarily unavailable.',SESSION_REQUIRED:'Sign in on the Hobby Corner dashboard.'})[c.getStatus()]??'Shared session unavailable.'});
  if(await c.check()&&e===epoch)message.textContent='Shared PIN session active. Tool access assigned; live business connections remain separate.';
 };
 run();addEventListener('pagehide',()=>{epoch++;active?.invalidate()});
 addEventListener('pageshow',e=>{if(e.persisted)run()});
}`;
export const sharedToolSessionScript=client+'\n'+entry;
export const sharedToolSessionHash="'sha256-"+createHash('sha256').update(sharedToolSessionScript).digest('base64')+"'";
const connect="https://timcorp-projects.com/HobbyCorner/private/session";
const tools=new Map(Object.entries(sharedToolPaths).map(([id,p])=>[p+'/',id]));
export function decorateSharedToolShell(path,html,csp){
 const tool=tools.get(path);
 if(!tool)return {html,csp};
 if(typeof html!=='string'||typeof csp!=='string'||!csp.includes("connect-src 'none'")||!/<body(?:\s[^>]*)?>/i.test(html)||!/<\/body>/i.test(html))throw Error('REVIEWED_TOOL_SHELL_REQUIRED');
 const extend=p=>{
  if(!p.includes("connect-src 'none'")||!/(?:^|; )script-src [^;]+/.test(p))throw Error('REVIEWED_TOOL_CSP_REQUIRED');
  return p.replace(/((?:^|; )script-src )([^;]+)/,(_m,prefix,value)=>prefix+(value==="'none'"?sharedToolSessionHash:value+' '+sharedToolSessionHash)).replace("connect-src 'none'","connect-src "+connect)
 };
 // Existing owner meta policy must be kept in sync with the exact header.
 // Only the script and connect directives change; no unsafe-inline or wildcard.
 let seen=0;
 html=html.replace(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)">/gi,(_m,p)=>{seen++;return '<meta http-equiv="Content-Security-Policy" content="'+extend(p)+'">'});
 if(seen>1||(/http-equiv\s*=\s*["']?content-security-policy/i.test(html)&&seen!==1))throw Error('UNKNOWN_TOOL_META_CSP');
 const banner='<aside data-hc-tool-session="'+tool+'"><p role="status" aria-live="polite">Checking shared employee sign-in…</p><p><a href="/HobbyCorner/">Hobby Corner sign-in</a></p></aside>';
 html=html.replace(/<body(?:\s[^>]*)?>/i,m=>m+banner).replace(/<\/body>/i,'<script type="module">'+sharedToolSessionScript+'</script></body>');
 return {html,csp:extend(csp)};
}
