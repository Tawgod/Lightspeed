// Chrome integration host. Shared Web owns the route directory and every tool page.
export const PREVIEW_BASE='https://hc-january-portal-fixture-preview.up.railway.app/HobbyCorner';
export const DIRECTORY_URL=PREVIEW_BASE+'/portal-api/v1/routes';
// Approved route IDs/relative paths from SHARED_WEB_ROUTE_AND_DASHBOARD_CONTRACT.md.
// Not an independent operational endpoint registry or permission list.
export const destinations=Object.freeze([
 ['split','Split / Recall','/tools/split-recall/'],['scanner','Product Scanner','/tools/product-scanner/'],
 ['labels','Avery Labels','/tools/labels/'],['timeclock','Timeclock','/timeclock/'],
 ['orders','Special Orders','/tools/special-orders/'],['preorders','Preorders','/tools/preorders/'],
 ['gw-preorders','GW Preorders','/tools/gw-preorders/'],['receiving','Receiving','/tools/receiving/'],
 ['products','Product Manager','/tools/product-manager/'],['inventory','Inventory Counting','/tools/inventory-counting/'],
 ['ordering','Ordering','/tools/ordering/'],['rewards','Rewards','/tools/rewards/'],
 ['settings','Administration Settings','/admin/settings/'],['downloads','Downloads','/downloads/'],
 ['po-companion','PO Companion',null],['address','Address helpers',null],['consignment','Consignment Manager',null]
].map(([id,label,path])=>Object.freeze({id,label,path})));
export function resolveFixtureRoutes(directory){
 const result=new Map();
 if(directory?.schemaVersion!==1||directory.mode!=='fictional-only'||!Array.isArray(directory.routes)||directory.routes.length>100)return result;
 const seen=new Set();
 for(const row of directory.routes){
  if(typeof row?.id!=='string'||seen.has(row.id))return new Map();
  seen.add(row.id);
  const d=destinations.find(x=>x.id===row.id);
  if(!d?.path||row.path!==d.path||row.previewUrl!==PREVIEW_BASE+d.path||
     row.productionActivated!==false||row.navigable!==true)continue;
  if(row.state==='interactive-preview'&&typeof row.sourceRevision==='string'&&/^[0-9a-f]{40}$/.test(row.sourceRevision))
   result.set(d.id,Object.freeze({url:PREVIEW_BASE+d.path,state:row.state,sourceRevision:row.sourceRevision}));
  else if(row.state==='shell-preview'||(d.id==='downloads'&&row.state==='locked'))
   result.set(d.id,Object.freeze({url:PREVIEW_BASE+d.path,state:row.state,sourceRevision:null}));
 }
 return result;
}
export async function readFixtureRoutes(fetchImpl=fetch){
 try{
  const response=await fetchImpl(DIRECTORY_URL,{method:'GET',credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(4000)});
  if(!response.ok||response.url!==DIRECTORY_URL||!/^application\/json(?:;|$)/i.test(response.headers.get('content-type')||''))return new Map();
  const text=await response.text();if(text.length>65536)return new Map();
  return resolveFixtureRoutes(JSON.parse(text));
 }catch{return new Map();}
}
export function renderFixtureNavigation(nav,available=new Map()){
 nav.replaceChildren();nav.setAttribute('aria-label','Hobby Corner fictional tool previews');
 for(const d of destinations){
  const entry=available.get(d.id);
  // Render only the fixed locally allocated route; never an arbitrary URL from the response.
  const valid=d.path&&entry?.url===PREVIEW_BASE+d.path&&['interactive-preview','shell-preview','locked'].includes(entry.state);
  const node=document.createElement(valid?'a':'button');
  if(valid){
   node.href=PREVIEW_BASE+d.path;node.target='_blank';node.rel='noopener noreferrer';
   node.textContent=d.label+(entry.state==='interactive-preview'?' — test preview':entry.state==='locked'?' — library locked':' — shell only');
  }else{node.type='button';node.disabled=true;node.textContent=d.label+' — unavailable';}
  nav.append(node);
 }
}
