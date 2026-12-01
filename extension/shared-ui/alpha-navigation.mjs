import {testDestination} from './isolated-test-config.mjs';
// Shared navigation adapted from PR26/31. No implicit service or auth fallback.
export const destinations=Object.freeze([
 ['orders','Special Orders / Preorders'],['scanner','Product Scanner'],['split','Split / Recall'],
 ['labels','Avery Labels'],['timeclock','Timeclock'],['product-manager','Product Manager'],
 ['inventory','Inventory Counting'],['po-companion','PO Companion'],['address','Address helpers'],
 ['consignment','Consignment Manager']
].map(([id,label])=>Object.freeze({id,label})));
export function installAlphaNavigation(nav,{resolve=testDestination,admitted=()=>false}={}){
 nav.replaceChildren();nav.setAttribute('aria-label','Hobby Corner tools');
 for(const {id,label} of destinations){
   const url=admitted(id)?resolve(id):null;
   const node=document.createElement(url?'a':'button');
   node.textContent=url?label:label+' — unavailable';
   if(url){node.href=url;node.target='_blank';node.rel='noopener noreferrer';}
   else {node.type='button';node.disabled=true;}
   nav.append(node);
 }
}
