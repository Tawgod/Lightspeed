// WEB-01: isolated, fictional-data portal. Never mount this as employee authority.
import http from 'node:http';
import {routeDirectory,summaryEndpoint} from './route-directory.mjs';
import {dashboardPresentation} from './dashboard-presentation.mjs';
import {validateInteractiveMounts,validateDownloadHistory} from './interactive-mount.mjs';
import {validateFixtureMounts} from './fixture-mount.mjs';
import {pathToFileURL} from 'node:url';
import {normalizePublicBasePath, stripPublicBasePath, publicUrl} from '../services/publicBasePath.js';

// Registry is server-owned; fixture visibility is NOT an employee permission.
export const routes = Object.freeze([
 ['home','/','Store Operations Dashboard','Portal','Shared Web','fixture'],
 ['employee','/employee/','Employee Home','Employee','Shared Web','fixture'],
 ['schedule','/employee/schedule/','My Schedule','Employee','Timeclock + Admin','pending'],
 ['pto','/employee/pto/','My PTO','Employee','Timeclock + Admin','pending'],
 ['pay-history','/employee/pay-history/','My Pay History','Employee','Admin','pending'],
 ['downloads','/downloads/','Downloads','Resources','Shared Web + Chrome','fixture'],
 ['timeclock','/timeclock/','Timeclock','Employee','Timeclock','fixture'],
 ['inventory','/tools/inventory-counting/','Inventory Counting','Store tools','Count','fixture'],
 ['products','/tools/product-manager/','Product Manager','Store tools','Product Manager','fixture'],
 ['orders','/tools/special-orders/','Special Orders','Orders & purchasing','Unified Orders','pending'],
 ['preorders','/tools/preorders/','Preorders','Orders & purchasing','Unified Orders','pending'],
 ['receiving','/tools/receiving/','Receiving','Orders & purchasing','Unified Orders','pending'],
 ['gw-preorders','/tools/gw-preorders/','GW Preorders','Orders & purchasing','Unified Orders','pending'],
 ['scanner','/tools/product-scanner/','Product Scanner','Store tools','Scanner','pending'],
 ['labels','/tools/labels/','Avery & Shelf Labels','Store tools','Avery','pending'],
 ['ordering','/tools/ordering/','Ordering / PO','Orders & purchasing','Ordering','pending'],
 ['rewards','/tools/rewards/','Rewards','Store tools','Rewards','pending'],
 ['split','/tools/split-recall/','Split / Recall','Store tools','Split / Recall','pending'],
 ['admin','/admin/','Administration','Administration','Admin','pending'],
 ['employees','/admin/employees/','Employees','Administration','Admin','pending'],
 ['permissions','/admin/permissions/','Permissions','Administration','Security Operations','pending'],
 ['attendance','/admin/timeclock/','Timeclock Administration','Administration','Timeclock + Admin','fixture'],
 ['payroll','/admin/payroll/','Payroll','Administration','Timeclock + Admin','pending'],
 ['settings','/admin/settings/','Settings','Administration','Admin','pending'],
 ['system','/admin/system-status/','System Status','Administration','Admin','pending']
].map(([id,path,label,group,owner,status])=>Object.freeze({id,path,label,group,owner,status})));
const escape = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function portalConfig({basePath='', publicOrigin, fixtureOnly=false}={}) {
 if(fixtureOnly!==true) throw new Error('Explicit fictional-only mode required');
 const origin=new URL(publicOrigin);
 if(origin.protocol!=='https:' || origin.username || origin.password || origin.pathname!=='/' || origin.search || origin.hash || origin.href!==origin.origin+'/') throw new Error('Exact HTTPS public origin required');
 return Object.freeze({basePath:normalizePublicBasePath(basePath),publicOrigin:origin.origin,fixtureOnly:true});
}
const stylesheet = `*{box-sizing:border-box}html{color-scheme:light}body{margin:0;font:15px system-ui,sans-serif;color:#14283e;background:#edf4fc}a{color:#174b91}button,input{font:inherit;padding:9px;border:1px solid #9eafc2;border-radius:7px}button:disabled{color:#637487;background:#e7eef6;cursor:not-allowed}a:focus-visible,button:focus-visible,input:focus-visible{outline:3px solid #3489e9;outline-offset:3px}.topbar{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px 24px;background:#102c49;color:#fff;border-bottom:1px solid #294e70}.brand{font-size:21px;font-weight:750;color:#fff;text-decoration:none}.account{display:flex;align-items:center;gap:12px;flex-wrap:wrap;font-size:13px}.account button{background:#254762;color:#dbe5ef;border-color:#54718b}.layout{display:grid;grid-template-columns:244px minmax(0,1fr);min-height:calc(100vh - 64px)}nav{background:linear-gradient(160deg,#112e4c,#0c2339);color:#ecf4fc;padding:16px 12px}nav section{border-bottom:1px solid #36516c;padding:10px 0 14px}nav section:last-child{border:0}nav h2{font-size:12px;text-transform:uppercase;letter-spacing:.07em;color:#a8c4df;padding:0 10px;margin:10px 0 6px}nav a,nav .nav-pending{display:flex;align-items:center;gap:8px;padding:9px 11px;margin:3px 0;text-decoration:none;border-radius:7px;color:#edf5ff;line-height:1.3;font-size:14px}nav a:hover{background:#254b73}nav a[aria-current=page]{background:linear-gradient(110deg,#347fd0,#2258a1);box-shadow:0 2px 6px #081d3280;font-weight:650}nav .nav-pending{color:#b3c4d4;font-size:13px}nav .nav-pending small{margin-left:auto;color:#a8c4df;font-size:10px}main{min-width:0;width:100%;max-width:1540px;margin:0 auto;padding:24px 28px 32px}h1{font-size:clamp(24px,3vw,34px);line-height:1.15;margin:5px 0 8px;color:#102b48}h2{font-size:18px;margin:0 0 12px}h3{font-size:15px;margin:0 0 8px}p{line-height:1.5}.eyebrow{color:#245eaf;font-size:12px;font-weight:750;letter-spacing:.06em;text-transform:uppercase}.intro{margin:0 0 20px;color:#435c73}.notice{background:#fff6dc;border:1px solid #d8bb76;padding:10px 13px;border-radius:8px;font-size:12px;color:#694b19;margin:0 0 18px}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr));gap:12px}.card,.panel,.metric{border:1px solid #ccdced;background:linear-gradient(#fff,#f3f8fd);padding:16px;border-radius:12px;min-width:0;box-shadow:0 2px 6px #294a6d0b}.card a{font-weight:700;color:#1856a2}.pending,.muted{color:#586e83}.metrics{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px;margin:18px 0}.metric{border-left:5px solid #367fd3;padding:14px 12px}.metric:nth-child(2){border-left-color:#d4a11f}.metric:nth-child(3){border-left-color:#8663d3}.metric:nth-child(4){border-left-color:#2d9a83}.metric:nth-child(5){border-left-color:#68a14e}.metric strong{display:block;font-size:31px;line-height:1.2;margin:8px 0;color:#102b48}.metric p{font-size:12px;margin:0;color:#536b80}.dashboard-grid{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:14px}.panel{padding:0;overflow:hidden}.panel>h2{padding:14px 16px;margin:0;border-bottom:1px solid #d2e0ef;background:#e6f0fb}.panel-body{padding:14px 16px}.panel.alert>h2{background:#fce9e9;color:#792d32}.quick{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(110px,100%),1fr));gap:9px}.quick a,.quick button{display:flex;min-height:68px;align-items:center;justify-content:center;text-align:center;text-decoration:none;font-weight:650;font-size:13px;padding:10px;border-radius:8px;border:1px solid #c3d5ea;background:#eaf3ff;color:#24558b}.quick button:disabled{background:#eff3f7;color:#65788a}.review-row{display:flex;justify-content:space-between;gap:12px;border-bottom:1px solid #dce5ef;padding:11px 0}.review-row:last-child{border-bottom:0}.review-row strong{display:block;font-size:14px}.review-row span{font-size:12px;color:#586e83}.review-row .count{font-size:17px;font-weight:750;white-space:nowrap;color:#23486d}.employee-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:14px}.employee-cards .card{padding:20px}.employee-cards .card p{margin:6px 0}.employee-cards .card a{display:inline-block;margin-top:12px}dd{overflow-wrap:anywhere}iframe{border:1px solid #bdd0e7;max-width:100%}table{width:100%;border-collapse:collapse;background:#fff}th,td{text-align:left;border-bottom:1px solid #d5e0eb;padding:10px}form{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:16px 0}.table-wrap{overflow:auto}footer{margin-top:24px;color:#607487;font-size:12px;overflow-wrap:anywhere}@media(max-width:1050px){.metrics{grid-template-columns:repeat(auto-fit,minmax(145px,1fr))}.dashboard-grid{grid-template-columns:1fr}}@media(max-width:700px){.topbar{align-items:flex-start;flex-direction:column;padding:13px 15px;gap:8px}.brand{font-size:18px}.layout{grid-template-columns:minmax(0,1fr)}nav{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 8px;padding:8px 10px}nav section{border-bottom:0;padding:3px 0}nav h2{margin:6px 0 2px}nav a,nav .nav-pending{padding:6px 8px;font-size:12px}nav .nav-pending small{display:none}main{padding:17px 12px}.metrics{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.metric{padding:12px 10px}.metric strong{font-size:25px}.panel-body{padding:12px}.quick{grid-template-columns:repeat(2,minmax(0,1fr))}}/* Contain long configured origins and sidebar labels without clipping content. */body{overflow-wrap:anywhere}.topbar>* ,.layout>* ,nav section,nav a,nav .nav-pending,.employee-content,.employee-cards,.employee-cards>*{min-width:0;max-width:100%}.account{min-width:0;max-width:100%}.employee-cards .card a{max-width:100%}form input{min-width:0;max-width:100%}@media(max-width:700px){.layout{display:block;min-width:0;width:100%}.topbar,nav,main{width:100%;max-width:100%;min-width:0}.employee-cards{grid-template-columns:minmax(0,1fr)}.account{width:100%}.brand{max-width:100%}nav a,nav .nav-pending{display:block;overflow-wrap:anywhere}.employee-content footer{word-break:break-word}}`;
const samples = Object.freeze({
 timeclock:{columns:['Employee','Date','Clock in','Clock out'],rows:[['Fictional Employee A','2026-12-01','10:00','14:00'],['Fictional Employee A','2026-11-30','10:00','17:00']],controls:['Clock in','Clock out'],hint:'Example recorded shifts. No employee is signed in.'},
 attendance:{columns:['Employee','Date','Clock in','Clock out','Review'],rows:[['Fictional Employee A','2026-12-01','10:00','14:00','Example complete'],['Fictional Employee B','2026-12-01','12:00','—','Example missing clock-out']],controls:['Add attendance record','Edit selected record','Generate payroll report'],hint:'Review example attendance before connecting the owner-supplied administration page.'},
 inventory:{columns:['Example product','SKU','Expected','Counted'],rows:[['Demo paint','000123','5','4'],['Demo dice','000124','12','12']],controls:['Scan / add item','Correct quantity','Finalize count'],hint:'Example count review only. No inventory adjustments or finalization.'},
 products:{columns:['Example product','SKU','Retail price','Cost'],rows:[['Demo paint','000123','$4.50','$2.25'],['Demo dice','000124','$8.00','$4.00']],controls:['Edit product','Stage change','Bulk edit'],hint:'Example catalog only. No provider requests or staged writes.'}
});
function renderPage(config,route,search='',mounted={},interactive={},metrics=dashboardPresentation(),directory=routeDirectory(routes,interactive,config.basePath,config.publicOrigin),settingsTab='live') {
 const link = path => escape(publicUrl(config.basePath,path));
 const status=id=>directory.find(r=>r.id===id);
 const canOpen=r=>status(r.id).navigable;
 const nav=['Portal','Employee','Orders & purchasing','Store tools','Administration','Resources'].map(group=>'<section><h2>'+escape(group==='Portal'?'Workspace':group)+'</h2>'+routes.filter(r=>r.group===group).map(r=>canOpen(r)?'<a href="'+link(r.path)+'"'+(r.id===route.id?' aria-current="page"':'')+'>'+escape(r.label)+'</a>':'<span class="nav-pending" aria-disabled="true">'+escape(r.label)+'<small>Pending</small></span>').join('')+'</section>').join('');
 const metric=(m)=>'<article class="metric" data-state="'+escape(m.status)+'"><h3>'+escape(m.label)+'</h3><strong>'+escape(m.value)+'</strong><p>'+escape(m.detail)+'</p></article>';
 const glance=id=>{const m=metrics.find(x=>x.id===id);return row(m.label,m.detail,m.value);};
 const panel=(title,body,cls='')=>'<section class="panel '+cls+'"><h2>'+escape(title)+'</h2><div class="panel-body">'+body+'</div></section>';
 const row=(title,detail,value='')=>'<div class="review-row"><div><strong>'+escape(title)+'</strong><span>'+escape(detail)+'</span></div><span class="count">'+escape(value)+'</span></div>';
 const quick=(label,id)=>status(id)?.navigable?'<a href="'+link(status(id).path)+'">'+escape(label)+'</a>':'<button disabled>'+escape(label)+'</button>';
 const dashboard=()=>'<div class="dashboard-content"><p class="intro">A unified workspace for special orders, preorders, purchasing and store tools. Example metrics below are fictional, not current store data.</p><section class="metrics" aria-label="Fictional operational summaries">'+metrics.map(metric).join('')+'</section><div class="dashboard-grid">'+
 panel('Quick Actions','<div class="quick">'+quick('Special Orders','orders')+quick('Purchase Orders','ordering')+quick('Manage Preorders','preorders')+quick('Product Manager','products')+quick('Inventory Counting','inventory')+'</div><p class="muted">Actions connect to their owning tools as they become available.</p>')+
 panel('Special Orders at a Glance',glance('needs-ordering')+glance('on-the-way')+glance('held')+glance('preorders'))+
 panel('Recent Activity',row('Purchase order updated','Fictional supplier order','10:24 AM')+row('Special order status changed','Fictional order marked ordered','9:57 AM')+row('Preorder campaign updated','Fictional campaign','9:15 AM'))+
 panel('Priority Review',row('Aging Special Orders','Example follow-up','3')+row('Bugs / Errors','Example integration issue','1')+row('Ordering Exceptions','Example supplier confirmation','1')+row('Data / Attention Needed','Example supplier mapping','1'),'alert')+
 '</div><section><h2>Store tools</h2><div class="cards">'+routes.filter(r=>['Store tools','Orders & purchasing'].includes(r.group)).map(r=>'<article class="card"><h3>'+(canOpen(r)?'<a href="'+link(r.path)+'">'+escape(r.label)+'</a>':escape(r.label))+'</h3><p class="pending">'+(status(r.id).state==='interactive-preview'?'Interactive preview available':canOpen(r)?'Shell preview available':'Owner integration pending')+'</p></article>').join('')+'</div></section></div>';
 const employee=()=>'<div class="employee-content"><p class="intro">Your personal work information. Sign-in will connect your own records only; no employee record is currently connected.</p><div class="employee-cards">'+[
 ['My Timeclock','Review your recorded shifts and report a correction.','/timeclock/','Open Timeclock'],
 ['My Schedule','View assigned shifts and available shift pickups.',status('schedule').navigable?'/employee/schedule/':'',status('schedule').navigable?'Open schedule':'Future employee feature'],
 ['My PTO','Request time off and check your available PTO.',status('pto').navigable?'/employee/pto/':'',status('pto').navigable?'Open PTO':'Future employee feature'],
 ['My Pay History','View your own finalized pay summaries when available.','','Future employee feature']].map(([title,detail,path,action])=>'<article class="card"><h2>'+escape(title)+'</h2><p>'+escape(detail)+'</p>'+(path?'<a href="'+link(path)+'">'+escape(action)+'</a>':'<p class="pending">'+escape(action)+'</p>')+'</article>').join('')+'</div></div>';
 const sample=mounted[route.id]||samples[route.id];
 const frame=interactive[route.id]?'<section><p>Reviewed offline fixture · no live access · isolated browser frame.</p><iframe title="'+escape(route.label)+' fictional interactive preview" sandbox="allow-scripts" src="'+link('/portal-assets/'+route.id+'/frame.html')+(route.id==='settings'&&settingsTab==='test'?'#test':'')+'" width="100%" height="760"></iframe></section>':null;
 const downloads='<section class="card"><h2>Hobby Corner Chrome Addon</h2><p>Employee PIN sign-in required.</p><p>The Downloads library is locked until shared employee sign-in is available.</p><p>No approved installation package is available in this preview.</p><button disabled>Download Chrome Addon</button></section>';
 const table=sample?'<p>'+escape(sample.hint)+'</p><form action="'+link(route.path)+'" method="get"><label for="q">Filter sample records</label><input id="q" name="q" maxlength="80" value="'+escape(search)+'"><button type="submit">Filter</button><a href="'+link(route.path)+'">Clear</a></form><div class="table-wrap"><table><thead><tr>'+sample.columns.map(c=>'<th scope="col">'+escape(c)+'</th>').join('')+'</tr></thead><tbody>'+sample.rows.filter(row=>row.join(' ').toLowerCase().includes(search.toLowerCase())).map(row=>'<tr>'+row.map(c=>'<td>'+escape(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div><p>Actions unavailable until approved owner integration:</p><div class="cards">'+sample.controls.map(c=>'<button disabled>'+escape(c)+'</button>').join('')+'</div>':'';
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+escape(route.label)+' | Hobby Corner</title><link rel="stylesheet" href="'+link('/portal-assets/portal.css')+'"></head><body><header class="topbar"><a class="brand" href="'+link('/')+'">Hobby Corner — Store Operations</a><div class="account"><span>Signed out · Shared Security not connected</span><button disabled>Sign in unavailable</button></div></header><div class="layout"><nav aria-label="Fictional preview navigation">'+nav+'</nav><main><p class="notice"><strong>FICTIONAL DATA ONLY — ISOLATED PREVIEW.</strong> No employee authentication, permissions, live records or operational actions. Administration examples are not actual grants.</p><div class="eyebrow">'+(route.id==='employee'?'Your employee workspace':'Hobby Corner workspace')+'</div><h1>'+escape(route.label)+'</h1>'+(route.id==='home'?dashboard():route.id==='employee'?employee():route.id==='downloads'?downloads:frame||table)+'<footer>January portal development · '+escape(config.publicOrigin+publicUrl(config.basePath,'/'))+'</footer></main></div></body></html>';
}
export function createPortalServer(options) {
 const config=portalConfig(options);
 const mounted=validateFixtureMounts(options.fixtureMounts||[],routes);
 const metrics=dashboardPresentation(options.dashboardFixture);
 const interactive=validateInteractiveMounts(options.interactiveMounts||[],routes);
 const directory=routeDirectory(routes,interactive,config.basePath,config.publicOrigin);
 // Validate offline fixture metadata but never disclose it before Security integration.
 validateDownloadHistory(options.downloadHistory??(options.downloadPreview?[options.downloadPreview]:[]));
 return http.createServer((req,res)=>{
  const send=(status,body,type='text/plain; charset=utf-8',extra={})=>{res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'self'; frame-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",...extra});res.end(req.method==='HEAD'?undefined:body);};
  const raw=req.url||'/';
  const path=raw.split('?')[0];
  // Reject ambiguous encoded, backslash, dot and repeated-segment paths.
  if(!path.startsWith('/')||path.includes('//')||path.includes('%')||path.includes('\\')||path.split('/').some(s=>s==='.'||s==='..')) return send(404,'Not found');
  if(config.basePath&&path!==config.basePath&&!path.startsWith(config.basePath+'/')) return send(404,'Not found');
  if(!['GET','HEAD'].includes(req.method)) return send(405,'No mutations in fictional preview','text/plain; charset=utf-8',{'Allow':'GET, HEAD'});
  const relative=stripPublicBasePath(raw,config.basePath);
  const parsed=new URL(relative,config.publicOrigin);
  const routePath=parsed.pathname;
  if(path===config.basePath&&config.basePath) return send(308,'Portal home','text/plain; charset=utf-8',{Location:publicUrl(config.basePath,'/')+parsed.search});
  if(routePath==='/store-operations'||routePath==='/store-operations/') return send(308,'Portal home','text/plain; charset=utf-8',{Location:publicUrl(config.basePath,'/')+parsed.search});
  if(routePath==='/portal-assets/portal.css') return send(200,stylesheet,'text/css; charset=utf-8');
  const asset=/^\/portal-assets\/([a-z-]+)\/frame\.html$/.exec(routePath);
  if(asset){const m=interactive[asset[1]];if(!m)return send(404,'Not found');return send(200,m.html,'text/html; charset=utf-8',{'Content-Security-Policy':m.csp});}
  if(routePath==='/portal-api/v1/settings/contract') return send(200,JSON.stringify({schema:'hc.settings/1',mode:'fictional-only',operational:false,previewSendAllowed:false,settingsPath:publicUrl(config.basePath,'/admin/settings/'),testPath:publicUrl(config.basePath,'/admin/settings/')+'?tab=test',resolver:{module:'admin-settings/notification-preview.mjs',sourceRevision:'e4ba6dc5c70132f33be3490ba03a5b3498ae5dc9',export:'resolveNotificationPreview',parameters:['snapshot','tool','event','expectedRevision'],snapshotFields:['revision','mode','testDefaults','toolOverrides','eventOverrides'],destinationFields:['guildId','channelId','userId','roleId'],precedence:['event','tool','global']},configurationEndpoint:null,reason:'Private authorized persistent configuration not commissioned; public preview edits remain local'}),'application/json; charset=utf-8');
  if(routePath==='/portal-api/v1/routes') return send(200,JSON.stringify({schemaVersion:1,mode:'fictional-only',routes:directory}),'application/json; charset=utf-8');
  const summary=/^\/portal-api\/v1\/dashboard\/summary\/([a-z-]+)$/.exec(routePath);
  if(summary){const s=summaryEndpoint(summary[1],metrics,options.dashboardFixture!==undefined);return s?send(s.status,JSON.stringify(s.body),'application/json; charset=utf-8'):send(404,'Unknown summary source');}
  if(routePath==='/health') return send(200,'fictional-preview-only');
  if(['/login','/login/','/logout','/logout/'].includes(routePath)||routePath==='/api/hc/v1'||routePath.startsWith('/api/hc/v1/')) return send(503,'Shared Security or Core API not connected');
  if(routePath.startsWith('/downloads/chrome-addon/')) return send(503,'No approved package or download authority connected');
  const route=routes.find(r=>r.path===routePath||r.path===routePath+'/');
  if(!route) return send(404,'Not found');
  if(route.path!==routePath) return send(308,'Canonical route','text/plain; charset=utf-8',{Location:publicUrl(config.basePath,route.path)+parsed.search});
  if(!directory.find(x=>x.id===route.id).navigable) return send(503,'Owner integration pending; no operational page available');
  return send(200,renderPage(config,route,(parsed.searchParams.get('q')||'').slice(0,80),mounted,interactive,metrics,directory,parsed.searchParams.get('tab')==='test'?'test':'live'),'text/html; charset=utf-8');
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const server=createPortalServer({basePath:process.env.HC_PUBLIC_BASE_PATH,publicOrigin:process.env.HC_PUBLIC_ORIGIN,fixtureOnly:process.env.HC_WEB_FIXTURE_ONLY==='1'});
 server.listen(Number(process.env.PORT||8080),process.env.HOST||'127.0.0.1');
}

export {stylesheet as sharedPortalStylesheet};
