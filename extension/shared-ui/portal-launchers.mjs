// Shared Web owns the permanent website and each tool. A link is not permission.
export const WEBSITE_BASE='https://timcorp-projects.com/HobbyCorner';
// Exact December 7 Web PR153 mount policy at 086111b8; auth-only pages do not
// promise business access. No network discovery, credentials or preview fallback.
export const destinations=Object.freeze([
 ['home','Tool Dashboard','/','live'],['employee','Employee Home','/employee/','live'],
 ['split','Split / Recall','/tools/split-recall/','shell'],['scanner','Product Scanner','/tools/product-scanner/','shell'],
 ['labels','Avery Labels','/tools/labels/','public-shell'],['timeclock','Timeclock','/timeclock/'],
 ['orders','Special Orders','/tools/special-orders/','shell'],['preorders','Preorders','/tools/preorders/','shell'],
 ['gw-preorders','GW Preorders','/tools/gw-preorders/','shell'],['receiving','Receiving','/tools/receiving/','shell'],
 ['products','Product Manager','/tools/product-manager/','shell'],['inventory','Inventory Counting','/tools/inventory-counting/','shell'],
 ['ordering','Ordering','/tools/ordering/'],['rewards','Rewards','/tools/rewards/','shell'],
 ['settings','Administration Settings','/admin/settings/','shell'],['downloads','Downloads','/downloads/','locked-library'],
 ['po-companion','PO Companion',null],['address','Address helpers',null],['consignment','Consignment Manager',null]
].map(([id,label,path,state='unavailable'])=>Object.freeze({id,label,path,state})));
const suffix=Object.freeze({live:'',shell:' — connected sign-in, tools pending', 'public-shell':' — interface only','locked-library':' — library (no package yet)'});
export function renderPortalNavigation(nav){
 nav.replaceChildren();nav.setAttribute('aria-label','Hobby Corner website and tools');
 for(const d of destinations){
  const enabled=d.state!=='unavailable';
  const node=nav.ownerDocument.createElement(enabled?'a':'button');
  if(enabled){
   node.href=WEBSITE_BASE+d.path;node.target='_blank';node.rel='noopener noreferrer';node.textContent=d.label+suffix[d.state];
  }else{node.type='button';node.disabled=true;node.textContent=d.label+' — unavailable';}
  nav.append(node);
 }
}
