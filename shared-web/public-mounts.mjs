// Owner-reviewed public, disconnected pages ONLY. Literal routes, pinned blobs,
// no protected-denial fallback, arbitrary file serving, archives or data.
import {readFileSync} from 'node:fs';
import {decorateSecuritySettingsShell} from './security-settings-shell.mjs';
import {patchPmReviewInterface} from '../product-manager/operational/demo-review-interface.mjs';
import {createHash} from 'node:crypto';
import {connectOperationalReadPage} from './native-operational-reads.mjs';
import {patchProductManagerWrites} from './native-pm-writes.mjs';
import {connectNativeWorkflow,scannerProductIntent} from './native-tool-connections.mjs';
import {decorateSharedToolShell} from './tool-session-shell.mjs';
const assets=new URL('./public-mount-assets/',import.meta.url);
const pins={
 'downloads.html':'8dcb05e52e57c28c28c6029c6286eb3f4445a32d',
 'products.html':'d8f0e8878891cda7b5fad8833e35c0a5a2063e4e',
 'inventory.html':'dd4c01c224b068784ebfd50cb3b106a84ed7ce62',
 'scanner.html':'bc8d2a13e2084a7c1f0e8be58c2757ed9f9c5997',
 'labels.html':'388a443dc7f58632637d983b8f07031ff7c5d9fb',
 'employee-schedule.html':'88b5953736ae74a5eb0ac046f38d7e880974d743',
 'employee-pto.html':'d48279a6780ee4756f28af3b64cae642a8747b04',
 'payroll.html':'8ff3b42de97cb735ffff289dd24f337dee75619e',
 'settings.html':'9d01ff435c4de95e45620708d48d854542f52bd8',
 'orders-settings.html':'bb43a6dafbb9afadc299671e2b6fbb8229f38a0f',
 'orders.html':'c127d0b673161c6b6ed707c4ceba3c1f6b948b11',
 'preorders.html':'6aaac23aa61343b1358c8b28e1ddf2506d450d0a',
 'gw-preorders.html':'77732a7cd24b08415c78c5d88e81ffd966bea161',
 'receiving.html':'d38d418dddada361794e019c15e965986fda8db7',
 'rewards/shell.html':'90eacb5066d37366603a521e0f1894ebf0b1144f',
 'rewards/shell.css':'a3abea8899d89883f51f0101805996ce27812aaf',
 'rewards/shell.js':'a896c2d030398b4e8d06f4be403aef64a2149c07',
 'split/shell-entry.mjs':'b4c1005d8ab15e31be53f05de6fb14a3f84096f6',
 'split/shell.mjs':'59d8f83965c545130e880fa0e03246b72c59d930',
 'split/shared-review.generated.mjs':'bd0b55418afba761f8c604900553b924946c3d22',
 'split/shell.css':'f54a1c144c23c4c20ab419713cbe08a61e0838ac'
};
const pageFiles={
 '/tools/product-manager/':'products.html','/tools/inventory-counting/':'inventory.html','/tools/product-scanner/':'scanner.html',
 '/tools/labels/':'labels.html','/admin/settings/':'settings.html','/admin/payroll/':'payroll.html','/employee/schedule/':'employee-schedule.html','/employee/pto/':'employee-pto.html','/tools/special-orders/':'orders.html','/tools/special-orders/settings/':'orders-settings.html',
 '/tools/preorders/':'preorders.html','/tools/gw-preorders/':'gw-preorders.html','/tools/receiving/':'receiving.html',
 '/tools/rewards/':'rewards/shell.html'
};
const files=Object.freeze({
 '/tools/rewards/assets/shell.css':'rewards/shell.css','/tools/rewards/assets/shell.js':'rewards/shell.js',
 '/tools/split-recall/assets/operational/shell-entry.mjs':'split/shell-entry.mjs',
 '/tools/split-recall/assets/operational/shell.mjs':'split/shell.mjs',
 '/tools/split-recall/assets/operational/shared-review.generated.mjs':'split/shared-review.generated.mjs',
 '/tools/split-recall/assets/operational/shell.css':'split/shell.css'
});
export const publicPagePaths=Object.freeze([...Object.keys(pageFiles),'/downloads/','/tools/split-recall/']);
const policy=(script="'none'",style="'none'")=>"default-src 'none'; script-src "+script+"; style-src "+style+"; connect-src 'none'; img-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'";
const hashes=(html,tag)=>[...html.matchAll(new RegExp('<'+tag+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+tag+'>','gi'))].filter(m=>!/^<script\b[^>]*\bsrc\s*=/i.test(m[0])&&m[1].length).map(m=>"'sha256-"+createHash('sha256').update(m[1]).digest('base64')+"'");
// Preserve owner source pin; compose only its existing reviewed host seam.
// This is a browser consumer, not the server grant. All GETs remain protected.
function connectProductManager(html){
 const old="return Object.freeze({mountProductManagerShell});";
 const tail="const shell=mountProductManagerShell({root});\naddEventListener('pagehide',()=>shell.dispose(),{once:true});";
 if(html.split(old).length!==2||html.split(tail).length!==2)throw Error('PRODUCT_MANAGER_HOST_SEAM_CHANGED');
 const before=hashes(html,'script');if(before.length!==1)throw Error('PRODUCT_MANAGER_SCRIPT_CHANGED');
 html=html.replace(old,"return Object.freeze({mountProductManagerShell,mountProductManager});").replace(tail,
 "let current=mountProductManagerShell({root});\n"+
 "const restore=()=>{current?.dispose();current=mountProductManagerShell({root});};\n"+
 "addEventListener('hc:tool-session-ready',e=>{const session=e.detail;if(typeof session?.get!=='function'||typeof session?.onSessionInvalidated!=='function')return;current?.dispose();try{current=mount.mountProductManager({root,get:session.get,mutate:session.mutate,mutationStatus:session.mutationStatus,onSessionInvalidated:session.onSessionInvalidated});session.onSessionInvalidated(restore);}catch{restore();}});\n"+
 "addEventListener('pagehide',()=>{current?.dispose();current=null;});\n"+
 "addEventListener('pageshow',e=>{if(e.persisted&&!current)restore();});");
 html=patchProductManagerWrites(html,scannerProductIntent);
 html=patchPmReviewInterface(html,{hashStyle:s=>"'sha256-"+createHash('sha256').update(s,'utf8').digest('base64')+"'"});
 const after=hashes(html,'script');if(after.length!==1||before[0]===after[0]||!html.includes(before[0]))throw Error('PRODUCT_MANAGER_CSP_CHANGED');
 return html.replace(before[0],after[0]);
}

export function createPublicMounts(){
 const data=Object.fromEntries(Object.entries(pins).map(([file,sha])=>{
  const b=readFileSync(new URL(file,assets));if(b.length>512*1024||createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')!==sha)throw Error('PUBLIC_MOUNT_ASSET_MISMATCH '+file);
  return [file,b.toString('utf8')];
 }));
 const result=new Map();
 const add=(path,body,type,csp)=>{if(type==='text/html'){const decorated=decorateSharedToolShell(path,body,csp);body=decorated.html;csp=decorated.csp;if(path==='/admin/settings/'){const owner=decorateSecuritySettingsShell(body,csp);body=owner.html;csp=owner.csp}}result.set(path,Object.freeze({body,type,csp}))};
 const page=(path,title,body,extra='')=>'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><link rel="canonical" href="https://timcorp-projects.com/HobbyCorner'+path+'"><title>'+title+' | Hobby Corner</title><link rel="stylesheet" href="/HobbyCorner/portal-assets/portal.css">'+extra+'</head><body><main><h1>'+title+'</h1>'+body+'</main></body></html>';
 for(const [path,file] of Object.entries(pageFiles)){
  let html=file==='products.html'?connectProductManager(data[file]):connectOperationalReadPage(file,connectNativeWorkflow(file,data[file]));if(file==='orders.html'){const nav=/<nav class="tabs" aria-label="Orders tools">[\s\S]*?<\/nav>/;if(!nav.test(html))throw Error('ORDERS_SETTINGS_NAV_SEAM');html=html.replace(nav,m=>m.replace('</nav>','<a href="/HobbyCorner/tools/special-orders/settings/">Settings</a></nav>'));}const scripts=hashes(html,'script'),styles=hashes(html,'style');
  if(file==='scanner.html')html=html.replace("script-src 'none'; style-src","script-src "+scripts.join(' ')+"; style-src");
  // Standalone owner workflow content is retained; shared frame supplies global navigation.
  const sameOrigin=file==='rewards/shell.html';
  add(path,html,'text/html',policy(sameOrigin?"'self'":scripts.join(' ')||"'none'",sameOrigin?"'self'":styles.join(' ')||"'none'"));
 }
 add('/downloads/',page('/downloads/','Downloads',data['downloads.html']),'text/html',policy("'none'","'self'"));
 add('/tools/split-recall/',page('/tools/split-recall/','Split / Recall','<div id="hc-split-root" class="hc-split-shell"></div>','<link rel="stylesheet" href="./assets/operational/shell.css"><script type="module" src="./assets/operational/shell-entry.mjs"></script>'),'text/html',policy("'self'","'self'"));
 for(const [path,file] of Object.entries(files))add(path,data[file],file.endsWith('.css')?'text/css':'application/javascript',policy());
 return result;
}
