// First actual shared dashboard release: presentation only, no fixture data,
// session engine, credentials, provider connection or database. Deny all
// protected routes until separately reviewed owner ports are commissioned.
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pinBrowserScript,pinPanel} from './gateway-pin-browser.mjs';
import {routes,sharedPortalStylesheet} from './portal.mjs';
import {intendedOrigin,intendedBase} from './route-directory.mjs';
const target=Object.freeze({project:'bb6eb74e-5990-44d0-abb5-d65ed89e4154',environment:'64f32196-52c6-4f42-a299-406e181adde8'});
const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const head={'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow, noarchive, nosnippet','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"};
const styles=sharedPortalStylesheet+'\n#employee-pin-form[hidden],#employee-signout[hidden]{display:none!important}.dashboard-links{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr))}.dashboard-links .card{display:flex;flex-direction:column;gap:8px}.dashboard-links .card button{width:100%;text-align:left}.status-pill{font-size:12px;color:#596c80}.dashboard-nav a[aria-current=page]{font-weight:bold}.dashboard-links h2{margin:0}.metric strong{font-size:20px}.dashboard-nav{display:block}.dashboard-nav a{display:block}';
const scannerPath='/tools/product-scanner/';
const scannerDigest='30c5b868bda10d7106139e2a2d94ad30cc0de7aab9ee71a3a1dd5b11afe32e';
const scannerCsp="default-src 'none'; script-src 'none'; style-src 'sha256-x8V/+8zDr8K54sFaktYRWC36RPu6P7JW/7DjjwJaOlg='; connect-src 'none'; img-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'";
export function createCommissioningDashboard({basePath='/HobbyCorner',pinRuntime=null,scannerShell=null}={}){
 // Presentation-only optional asset. This is never selected after an admitted
 // protected handler responds, and cannot provide a session or data operation.
 if(scannerShell!==null&&(basePath!==intendedBase||typeof scannerShell!=='string'||createHash('sha256').update(scannerShell).digest('hex')!==scannerDigest))throw Error('Exact reviewed Scanner shell required');
 if(pinRuntime!==null&&(basePath!==intendedBase||typeof pinRuntime.handle!=='function'||typeof pinRuntime.close!=='function'))throw TypeError('Reviewed PIN runtime required');
 if(!['','/HobbyCorner'].includes(basePath))throw TypeError('Exact dashboard base path required');
 const url=p=>basePath+p;
 const pinEnabled=pinRuntime!==null;
 const pageHead=pinEnabled?{...head,'Content-Security-Policy':head['Content-Security-Policy']+"; script-src 'sha256-"+createHash('sha256').update(pinBrowserScript).digest('base64')+"'; connect-src 'self'"}:head;
 const canonical=p=>intendedOrigin+intendedBase+p;
 const groups=['Store tools','Orders & purchasing','Administration','Resources'];
 const cards=(ids)=>ids.map(r=>scannerShell!==null&&r.id==='scanner'&&r.path===scannerPath?'<article class="card"><h2>'+esc(r.label)+'</h2><span class="status-pill">Interface available · business connection unavailable</span><a href="'+url(scannerPath)+'">Open Product Scanner</a></article>':'<article class="card"><h2>'+esc(r.label)+'</h2><span class="status-pill">Connection not enabled</span><button disabled type="button">Unavailable</button></article>').join('');
 const navigation=active=>'<nav class="dashboard-nav" aria-label="Shared navigation">'+[['/','Tool Dashboard'],['/employee/','Employee Home']].map(([p,l])=>'<a href="'+url(p)+'"'+(active===p?' aria-current="page"':'')+'>'+l+'</a>').join('')+'</nav>';
 const header='<header class="topbar"><a class="brand" href="'+url('/')+'">Hobby Corner</a><span class="account">Shared tools · '+(pinEnabled?'Employee sign-in':'Sign-in unavailable')+'</span></header>';
 const notice='<p class="notice" role="status">Hobby Corner’s shared website is online. '+(pinEnabled?'Employee sign-in is available on authorized devices. Business connections are not enabled yet.':'Employee sign-in and business connections are not enabled yet.')+' No live data is displayed.</p>';
 const page=(active,title,body)=>'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+' | Hobby Corner</title><meta name="robots" content="noindex, nofollow, noarchive, nosnippet"><link rel="canonical" href="'+canonical(active)+'"><link rel="stylesheet" href="'+url('/portal-assets/portal.css')+'"></head><body>'+header+'<div class="layout">'+navigation(active)+'<main><h1>'+title+'</h1>'+notice+(pinEnabled?pinPanel:'')+body+'</main></div>'+(pinEnabled?'<script>'+pinBrowserScript+'</script>':'')+'</body></html>';
 const home=page('/','Tool Dashboard','<p class="intro">Shared workspace for Hobby Corner store operations.</p><section class="dashboard-grid"><article class="panel"><h2>Operational status</h2><div class="panel-body"><p>Employee sign-in: '+(pinEnabled?'authorized devices only':'unavailable')+'</p><p>Product and inventory connection: unavailable</p><p>Order and receiving connection: unavailable</p></div></article><article class="panel"><h2>Store activity</h2><div class="panel-body"><p>Order counts, inventory totals and employee activity will appear only after their authorized services are connected.</p></div></article></section>'+groups.map(g=>'<section><h2>'+g+'</h2><div class="dashboard-links">'+cards(routes.filter(r=>r.group===g))+'</div></section>').join(''));
 const employee=page('/employee/','Employee Home','<p class="intro">Employee services are separate from the store tool dashboard.</p><div class="dashboard-links">'+cards(routes.filter(r=>r.group==='Employee'&&r.id!=='employee'))+'</div>');
 const publicHandler=(req,res)=>{
  const send=(status,body,type='text/plain; charset=utf-8',extra={})=>{res.writeHead(status,{...pageHead,'Content-Type':type,...extra});res.end(req.method==='HEAD'?undefined:body)};
  const path=req.url;
  if(typeof path!=='string'||path.length>2048||!path.startsWith('/')||/[?#%\\\x00-\x20\x7f]/.test(path)||path.includes('//')||path.split('/').some(x=>x==='.'||x==='..'))return send(404,'Not found');
  if(req.method!=='GET'&&req.method!=='HEAD')return send(405,'Method not allowed','text/plain; charset=utf-8',{Allow:'GET, HEAD'});
  if(path==='/healthz')return send(200,'{"status":"dashboard-ready","businessOperations":false}','application/json');
  if(path==='/readyz')return send(503,'{"status":"unavailable","businessOperations":false}','application/json');
  if(basePath&&path===basePath)return send(308,'','text/plain; charset=utf-8',{Location:url('/')});
  if(path===url('/'))return send(200,home,'text/html; charset=utf-8');
  if(path===url('/employee'))return send(308,'','text/plain; charset=utf-8',{Location:url('/employee/')});
  if(path===url('/employee/'))return send(200,employee,'text/html; charset=utf-8');
  if(path===url('/portal-assets/portal.css'))return send(200,styles,'text/css; charset=utf-8');
  if(scannerShell!==null&&path===url(scannerPath.slice(0,-1)))return send(308,'','text/plain; charset=utf-8',{Location:url(scannerPath)});
  if(scannerShell!==null&&path===url(scannerPath))return send(200,scannerShell,'text/html; charset=utf-8',{'Content-Security-Policy':scannerCsp});
  if(!path.startsWith(basePath+'/'))return send(404,'Not found');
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
 let scannerShell=null;
 try{const body=readFileSync(new URL('./scanner-shell.html',import.meta.url),'utf8');if(createHash('sha256').update(body).digest('hex')===scannerDigest)scannerShell=body;else console.error('HC_SCANNER_SHELL_DIGEST_MISMATCH')}catch{console.error('HC_SCANNER_SHELL_UNAVAILABLE')}
 const server=createCommissioningDashboard({basePath:intendedBase,scannerShell});
 server.listen(port,'0.0.0.0',()=>console.log('HC_DASHBOARD_READY_NO_BUSINESS_OPERATIONS'));
 return server;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{startCommissioningDashboard()}catch{console.error('HC_DASHBOARD_UNAVAILABLE');process.exitCode=1}}
