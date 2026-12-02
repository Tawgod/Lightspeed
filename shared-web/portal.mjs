// WEB-01: isolated, fictional-data portal. Never mount this as employee authority.
import http from 'node:http';
import {validateInteractiveMounts,validateDownloadPreview} from './interactive-mount.mjs';
import {validateFixtureMounts} from './fixture-mount.mjs';
import {pathToFileURL} from 'node:url';
import {normalizePublicBasePath, stripPublicBasePath, publicUrl} from '../services/publicBasePath.js';

// Registry is server-owned; fixture visibility is NOT an employee permission.
export const routes = Object.freeze([
 ['home','/','Employee home','Portal','Shared Web','fixture'],
 ['downloads','/downloads/','Downloads','Employee','Shared Web + Chrome','fixture'],
 ['timeclock','/timeclock/','Timeclock','Employee','Timeclock','fixture'],
 ['inventory','/tools/inventory-counting/','Inventory Counting','Store tools','Count','fixture'],
 ['products','/tools/product-manager/','Product Manager','Store tools','Product Manager','fixture'],
 ['orders','/tools/special-orders/','Special Orders','Store tools','Unified Orders','pending'],
 ['preorders','/tools/preorders/','Preorders','Store tools','Unified Orders','pending'],
 ['receiving','/tools/receiving/','Receiving','Store tools','Unified Orders','pending'],
 ['scanner','/tools/product-scanner/','Product Scanner','Store tools','Scanner','pending'],
 ['labels','/tools/labels/','Avery & Shelf Labels','Store tools','Avery','pending'],
 ['ordering','/tools/ordering/','Ordering / PO','Store tools','Ordering','pending'],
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
const stylesheet = `*{box-sizing:border-box}body{margin:0;font:16px system-ui,sans-serif;color:#102c48;background:#f3f7fb}header{background:#102c48;color:white;padding:18px 24px}header a{color:white;font-weight:700}header p{margin:6px 0 0}main{max-width:1160px;margin:auto;padding:24px}nav{display:flex;flex-wrap:wrap;gap:8px;padding:16px 24px;background:#dce9fa}nav a{color:#134675;text-decoration:none;padding:9px;border:1px solid #9bb9d7;border-radius:7px;background:#fff}nav a[aria-current=page]{background:#134675;color:white}.notice{background:#fff4d8;border:1px solid #c09b45;padding:12px;border-radius:8px}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}.card{border:1px solid #bdd0e7;background:white;padding:16px;border-radius:10px;min-width:0}.card a{font-weight:700;color:#1451aa}.pending{color:#53677b}dd{overflow-wrap:anywhere}iframe{border:1px solid #bdd0e7;max-width:100%}button,input{font:inherit;padding:8px;border-radius:5px;border:1px solid #879bb1}button:disabled{opacity:.6}table{width:100%;border-collapse:collapse;background:white}th,td{text-align:left;border-bottom:1px solid #d5e0eb;padding:10px}form{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:16px 0}.table-wrap{overflow:auto}footer{padding:24px;color:#52657b}a:focus-visible,button:focus-visible,input:focus-visible{outline:3px solid #1a72d6;outline-offset:3px}@media(max-width:500px){main{padding:14px}nav,header{padding:12px}}`;
const samples = Object.freeze({
 timeclock:{columns:['Employee','Date','Clock in','Clock out'],rows:[['Fictional Employee A','2026-12-01','10:00','14:00'],['Fictional Employee A','2026-11-30','10:00','17:00']],controls:['Clock in','Clock out'],hint:'Example recorded shifts. No employee is signed in.'},
 attendance:{columns:['Employee','Date','Clock in','Clock out','Review'],rows:[['Fictional Employee A','2026-12-01','10:00','14:00','Example complete'],['Fictional Employee B','2026-12-01','12:00','—','Example missing clock-out']],controls:['Add attendance record','Edit selected record','Generate payroll report'],hint:'Review example attendance before connecting the owner-supplied administration page.'},
 inventory:{columns:['Example product','SKU','Expected','Counted'],rows:[['Demo paint','000123','5','4'],['Demo dice','000124','12','12']],controls:['Scan / add item','Correct quantity','Finalize count'],hint:'Example count review only. No inventory adjustments or finalization.'},
 products:{columns:['Example product','SKU','Retail price','Cost'],rows:[['Demo paint','000123','$4.50','$2.25'],['Demo dice','000124','$8.00','$4.00']],controls:['Edit product','Stage change','Bulk edit'],hint:'Example catalog only. No provider requests or staged writes.'}
});
function renderPage(config,route,search='',mounted={},interactive={},release=null) {
 const link = path => escape(publicUrl(config.basePath,path));
 const nav=routes.filter(r=>r.status==='fixture').map(r=>'<a href="'+link(r.path)+'"'+(r.id===route.id?' aria-current="page"':'')+'>'+escape(r.label)+'</a>').join('');
 const dashboard=()=>['Employee','Store tools','Administration'].map(group=>'<section><h2>'+escape(group)+'</h2><div class="cards">'+routes.filter(r=>r.group===group).map(r=>'<article class="card"><h3>'+(r.status==='fixture'?'<a href="'+link(r.path)+'">'+escape(r.label)+'</a>':escape(r.label))+'</h3><p>'+escape(r.owner)+'</p><p class="pending">'+(r.status==='fixture'?'Fictional preview available':'Not connected — owner integration pending')+'</p></article>').join('')+'</div></section>').join('');
 const sample=mounted[route.id]||samples[route.id];
 const preview=release?'<p><strong>Fictional release metadata — not an approved package.</strong></p><dl>'+[['Release',release.releaseId],['Version',release.version],['Source revision',release.sourceRevision],['SHA-256',release.sha256],['Bytes',release.sizeBytes],['Compatibility',release.compatibility],['Installation notes',release.instructions]].map(([k,v])=>'<dt>'+escape(k)+'</dt><dd>'+escape(v)+'</dd>').join('')+'</dl>':'';
 const frame=interactive[route.id]?'<section><p>Reviewed offline fixture · no live access · isolated browser frame.</p><iframe title="'+escape(route.label)+' fictional interactive preview" sandbox="allow-scripts" src="'+link('/portal-assets/'+route.id+'/frame.html')+'" width="100%" height="760"></iframe></section>':null;
 const downloads='<section class="card"><h2>Hobby Corner Chrome Addon</h2><p>No approved installation package is available in this preview.</p><p>Release version, compatibility, checksum and installation instructions will appear when the Chrome owner publishes an approved package.</p><p>Employee sign-in and download authorization are pending shared Security integration.</p>'+preview+'<button disabled>Download Chrome Addon</button></section>';
 const table=sample?'<p>'+escape(sample.hint)+'</p><form action="'+link(route.path)+'" method="get"><label for="q">Filter sample records</label><input id="q" name="q" maxlength="80" value="'+escape(search)+'"><button type="submit">Filter</button><a href="'+link(route.path)+'">Clear</a></form><div class="table-wrap"><table><thead><tr>'+sample.columns.map(c=>'<th scope="col">'+escape(c)+'</th>').join('')+'</tr></thead><tbody>'+sample.rows.filter(row=>row.join(' ').toLowerCase().includes(search.toLowerCase())).map(row=>'<tr>'+row.map(c=>'<td>'+escape(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div><p>Actions unavailable until approved owner integration:</p><div class="cards">'+sample.controls.map(c=>'<button disabled>'+escape(c)+'</button>').join('')+'</div>':'';
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+escape(route.label)+' | Hobby Corner</title><link rel="stylesheet" href="'+link('/portal-assets/portal.css')+'"></head><body><header><a href="'+link('/')+'">Hobby Corner | Employee Portal</a><p>Signed out · Shared Security not connected</p><button disabled>Sign in unavailable</button></header><nav aria-label="Fictional preview navigation">'+nav+'</nav><main><p class="notice"><strong>FICTIONAL DATA ONLY — ISOLATED PREVIEW.</strong> No employee authentication, permissions, live records or operational actions. Administration examples are not actual grants.</p><h1>'+escape(route.label)+'</h1>'+(route.id==='home'?dashboard():route.id==='downloads'?downloads:frame||table)+'</main><footer>January portal development · '+escape(config.publicOrigin+publicUrl(config.basePath,'/'))+'</footer></body></html>';
}
export function createPortalServer(options) {
 const config=portalConfig(options);
 const mounted=validateFixtureMounts(options.fixtureMounts||[],routes);
 const interactive=validateInteractiveMounts(options.interactiveMounts||[],routes);
 const release=validateDownloadPreview(options.downloadPreview);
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
  const asset=/^\/portal-assets\/([a-z]+)\/frame\.html$/.exec(routePath);
  if(asset){const m=interactive[asset[1]];if(!m)return send(404,'Not found');return send(200,m.html,'text/html; charset=utf-8',{'Content-Security-Policy':m.csp});}
  if(routePath==='/health') return send(200,'fictional-preview-only');
  if(['/login','/login/','/logout','/logout/'].includes(routePath)||routePath==='/api/hc/v1'||routePath.startsWith('/api/hc/v1/')) return send(503,'Shared Security or Core API not connected');
  if(routePath.startsWith('/downloads/chrome-addon/')) return send(503,'No approved package or download authority connected');
  const route=routes.find(r=>r.path===routePath||r.path===routePath+'/');
  if(!route) return send(404,'Not found');
  if(route.path!==routePath) return send(308,'Canonical route','text/plain; charset=utf-8',{Location:publicUrl(config.basePath,route.path)+parsed.search});
  if(route.status!=='fixture') return send(503,'Owner integration pending; no operational page available');
  return send(200,renderPage(config,route,(parsed.searchParams.get('q')||'').slice(0,80),mounted,interactive,release),'text/html; charset=utf-8');
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const server=createPortalServer({basePath:process.env.HC_PUBLIC_BASE_PATH,publicOrigin:process.env.HC_PUBLIC_ORIGIN,fixtureOnly:process.env.HC_WEB_FIXTURE_ONLY==='1'});
 server.listen(Number(process.env.PORT||8080),process.env.HOST||'127.0.0.1');
}
