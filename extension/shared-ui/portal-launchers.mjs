// Shared Web owns the permanent website and every tool route. Navigation is not authorization.
export const WEBSITE_BASE='https://timcorp-projects.com/HobbyCorner';
// Only currently admitted public routes are enabled. Web must release a current
// route-availability contract before adding tool destinations; no preview fallback.
export const destinations=Object.freeze([
 ['home','Tool Dashboard','/',true],['employee','Employee Home','/employee/',true],
 ['split','Split / Recall','/tools/split-recall/'],['scanner','Product Scanner','/tools/product-scanner/'],
 ['labels','Avery Labels','/tools/labels/'],['timeclock','Timeclock','/timeclock/'],
 ['orders','Special Orders','/tools/special-orders/'],['preorders','Preorders','/tools/preorders/'],
 ['gw-preorders','GW Preorders','/tools/gw-preorders/'],['receiving','Receiving','/tools/receiving/'],
 ['products','Product Manager','/tools/product-manager/'],['inventory','Inventory Counting','/tools/inventory-counting/'],
 ['ordering','Ordering','/tools/ordering/'],['rewards','Rewards','/tools/rewards/'],
 ['settings','Administration Settings','/admin/settings/'],['downloads','Downloads','/downloads/'],
 ['po-companion','PO Companion',null],['address','Address helpers',null],['consignment','Consignment Manager',null]
].map(([id,label,path,available=false])=>Object.freeze({id,label,path,available})));
export function renderPortalNavigation(nav){
 nav.replaceChildren();nav.setAttribute('aria-label','Hobby Corner website and tools');
 for(const d of destinations){
  const node=nav.ownerDocument.createElement(d.available?'a':'button');
  if(d.available){
   node.href=WEBSITE_BASE+d.path;node.target='_blank';node.rel='noopener noreferrer';node.textContent=d.label;
  }else{node.type='button';node.disabled=true;node.textContent=d.label+' — unavailable';}
  nav.append(node);
 }
}
