// First actual shared dashboard release: presentation only, no fixture data,
// session engine, credentials, provider connection or database. Deny all
// protected routes until separately reviewed owner ports are commissioned.
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {sharedFrameStart,sharedFrameEnd,sharedFrameStyle,sharedFrameScript,sharedHeaderScript,frameStyleHash,headerScriptHash,navScriptHash} from './shared-page-frame.mjs';
import {createPublicMounts,publicPagePaths} from './public-mounts.mjs';
import {routes,sharedPortalStylesheet} from './portal.mjs';
import {intendedOrigin,intendedBase} from './route-directory.mjs';
const target=Object.freeze({project:'bb6eb74e-5990-44d0-abb5-d65ed89e4154',environment:'64f32196-52c6-4f42-a299-406e181adde8'});
const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const head={'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow, noarchive, nosnippet','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"};
const styles=sharedPortalStylesheet+'\n#employee-pin-form[hidden],#employee-signout[hidden]{display:none!important}.dashboard-links{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr))}.dashboard-links .card{display:flex;flex-direction:column;gap:8px}.dashboard-links .card button{width:100%;text-align:left}.status-pill{font-size:12px;color:#596c80}.dashboard-nav a[aria-current=page]{font-weight:bold}.dashboard-links h2{margin:0}.metric strong{font-size:20px}.dashboard-nav{display:block}.dashboard-nav a{display:block}';
export function createCommissioningDashboard({basePath='/HobbyCorner',pinRuntime=null,gatewaySession=false}={}){
 if(pinRuntime!==null&&(basePath!==intendedBase||typeof pinRuntime.handle!=='function'||typeof pinRuntime.close!=='function'))throw TypeError('Reviewed PIN runtime required');
 if(!['','/HobbyCorner'].includes(basePath))throw TypeError('Exact dashboard base path required');
 const url=p=>basePath+p;
 const mounts=basePath===intendedBase?createPublicMounts():new Map();
 if(gatewaySession===true&&basePath!==intendedBase)throw TypeError('Canonical gateway session required');
 const pinEnabled=pinRuntime!==null||gatewaySession===true;
 const pageHead={...head,'Content-Security-Policy':head['Content-Security-Policy'].replace("style-src 'self'","style-src 'self' "+frameStyleHash)+"; script-src "+(pinEnabled?headerScriptHash:navScriptHash)+(pinEnabled?"; connect-src 'self'":"")};
 const canonical=p=>intendedOrigin+intendedBase+p;
 const groups=['Store tools','Orders & purchasing','Resources'];
 // Deployed capabilities, not fabricated runtime health or a permission grant.
 // Keep status aligned with actual released backend features; a session event
 // independently updates the current user's tool access using the header check.
 const capabilities=Object.freeze({inventory:['count','Catalog API connected · Count workflow pending'],products:['products','Catalog API connected · Native edits pending'],scanner:['scanner','Exact lookup connected · Creation workflow pending'],orders:['orders','Customer creation connected · Order workflow pending'],labels:['','Label page available · Data connection pending']});
 const cards=ids=>ids.map(r=>{const cap=capabilities[r.id];return '<article class="card"><h2>'+esc(r.label)+'</h2>'+(mounts.has(r.path)?'<span class="status-pill">'+esc(cap?.[1]??(r.id==='downloads'?'Downloads available':'Workflow integration pending'))+'</span>'+(cap?.[0]?'<span class="status-pill" data-hc-dashboard-tool="'+cap[0]+'"></span>':'')+'<a href="'+url(r.path)+'">Open '+esc(r.label)+'</a>':'<span class="status-pill">Not available yet</span><button disabled type="button">Unavailable</button>')+'</article>'}).join('');
 const page=(active,title,body)=>'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+' | Hobby Corner</title><meta name="robots" content="noindex, nofollow, noarchive, nosnippet"><link rel="canonical" href="'+canonical(active)+'"><link rel="stylesheet" href="'+url('/portal-assets/portal.css')+'"><style>'+sharedFrameStyle+'</style></head><body class="hc-framed">'+sharedFrameStart(active,{basePath,pinEnabled})+'<main><h1>'+title+'</h1>'+body+'</main>'+sharedFrameEnd+'<script>'+(pinEnabled?sharedHeaderScript:sharedFrameScript)+'</script></body></html>';
 const home=page('/','Tool Dashboard','<p class="intro">Shared workspace for Hobby Corner store operations.</p>'+groups.map(g=>'<section><h2>'+g+'</h2><div class="dashboard-links">'+cards(routes.filter(r=>r.group===g))+'</div></section>').join(''));
 // Personal access is distinct from the shared workstation session. No personal
 // data or action links are rendered until Security supplies a separate verified
 // employee context. Do not submit PINs to the workstation login to unlock this.
 const employee=page('/employee/','Employee Home','<section class="panel" aria-labelledby="personal-access-title"><div class="panel-body"><h2 id="personal-access-title">Personal employee access</h2><p class="intro">Locked. Your workstation sign-in does not unlock personal employee information.</p><p>Enter your own PIN separately when personal access is enabled. This will not change the shared workstation account.</p><button type="button" disabled>Unlock employee home</button><p role="status">Separate personal PIN verification is not connected yet.</p><p><a href="'+url('/')+'">Return to Tool Dashboard</a></p></div></section>');
 const publicHandler=(req,res)=>{
  const send=(status,body,type='text/plain; charset=utf-8',extra={})=>{res.writeHead(status,{...pageHead,'Content-Type':type,...extra});res.end(req.method==='HEAD'?undefined:body)};
  const path=req.url;
  if(typeof path!=='string'||path.length>2048||!path.startsWith('/')||/[?#%\\\x00-\x20\x7f]/.test(path)||path.includes('//')||path.split('/').some(x=>x==='.'||x==='..'))return send(404,'Not found');
  if(req.method!=='GET'&&req.method!=='HEAD')return send(405,'Method not allowed','text/plain; charset=utf-8',{Allow:'GET, HEAD'});
  if(path==='/healthz')return send(200,'{"status":"dashboard-ready","businessOperations":false}','application/json');
  if(path==='/readyz')return send(503,'{"status":"unavailable","businessOperations":false}','application/json');
  if(basePath&&path===basePath)return send(308,'','text/plain; charset=utf-8',{Location:url('/')});
  if(path===url('/'))return send(200,home,'text/html; charset=utf-8');
  if(path===url('/admin')||path===url('/admin/'))return send(308,'','text/plain; charset=utf-8',{Location:url('/admin/settings/')});
  if(path===url('/employee'))return send(308,'','text/plain; charset=utf-8',{Location:url('/employee/')});
  if(path===url('/employee/'))return send(200,employee,'text/html; charset=utf-8');
  if(path===url('/portal-assets/portal.css'))return send(200,styles,'text/css; charset=utf-8');
  if(!path.startsWith(basePath+'/'))return send(404,'Not found');
  const mount=mounts.get(path.slice(basePath.length));
  if(mount)return send(200,mount.body,mount.type+'; charset=utf-8',{'Content-Security-Policy':mount.csp});
  if(publicPagePaths.some(p=>mounts.has(p)&&p.slice(0,-1)===path.slice(basePath.length)))return send(308,'','text/plain; charset=utf-8',{Location:path+'/'});
  const relative=path.slice(basePath.length);
  if(/^\/(?:private|api|tools|admin|downloads|employee)\//.test(relative)||routes.some(r=>r.path===relative))return send(503,'Shared service not enabled');
  return send(404,'Not found');
 };
 const server=createServer(async(req,res)=>{
  try{if(pinRuntime&&await pinRuntime.handle(req,res))return;publicHandler(req,res)}catch{if(!res.headersSent){res.writeHead(503,{'Cache-Control':'no-store','Content-Type':'text/plain; charset=utf-8'});res.end('Shared service unavailable')}else res.destroy()}
 });
 return server;
}
export function startCommissioningDashboard(environment=process.env){
 if(environment.RAILWAY_PROJECT_ID!==target.project||environment.RAILWAY_ENVIRONMENT_ID!==target.environment||environment.HC_PRIVATE_PRODUCT_READ_ENABLED!=='false')throw Error('Exact Tools dashboard-only deployment required');
 const port=Number(environment.PORT);if(!Number.isSafeInteger(port)||port<1||port>65535)throw Error('Invalid deployment port');
 if(environment.HC_PUBLIC_BASE_PATH!==undefined&&environment.HC_PUBLIC_BASE_PATH!==intendedBase)throw Error('Permanent website prefix required');
 const server=createCommissioningDashboard({basePath:intendedBase});
 server.listen(port,'0.0.0.0',()=>console.log('HC_DASHBOARD_READY_NO_BUSINESS_OPERATIONS'));
 return server;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{startCommissioningDashboard()}catch{console.error('HC_DASHBOARD_UNAVAILABLE');process.exitCode=1}}
