import {createCombinedPickupSelection} from './combined-pickup-selection.mjs';

// Same-document review for the existing extension shell. Host supplies only
// independently admitted evidence and owns authentication, placement and close.
// This component never writes, redirects, allocates money or contacts a service.
export function mountCombinedPickupReview({root,evidence,onPreview=()=>{}}){
 if(!root?.ownerDocument||typeof onPreview!=='function')throw Error('INVALID_PICKUP_HOST');
 const model=createCombinedPickupSelection(evidence),doc=root.ownerDocument;
 const make=(tag,text)=>{const e=doc.createElement(tag);if(text!==undefined)e.textContent=String(text);return e};
 let closed=false;
 const title=make('h2','Select items for pickup'),notice=make('p'),actions=make('div'),all=make('button','Select eligible items'),clear=make('button','Clear selection'),summary=make('p'),list=make('div');
 notice.setAttribute('role','status');summary.setAttribute('aria-live','polite');all.type=clear.type='button';actions.append(all,clear);root.replaceChildren(title,notice,actions,summary,list);
 function render(){if(closed)return;const inputs=new Map(),v=model.view();notice.textContent=v.complete?'Showing the returned verified orders.':'Coverage is incomplete; other orders or quantities may be missing.';list.replaceChildren();
  if(!v.rows.length)list.append(make('p','No outstanding items were returned.'));
  for(const row of v.rows){const section=make('div'),label=make('label'),input=make('input'),details=make('span');
   label.textContent=row.productName+' · Invoice '+row.invoiceNumber;input.type='number';input.min='0';input.step='1';input.value=String(row.selected);input.disabled=!row.pickupEligible;
   if(row.outstanding!==null)input.max=String(row.outstanding);input.setAttribute('aria-label','Quantity for '+row.productName+', invoice '+row.invoiceNumber+', line '+row.lineId);inputs.set(JSON.stringify([row.saleId,row.lineId]),input);
   details.textContent=row.quantityStatus==='verified'?'Available '+row.outstanding+' · '+row.unit:'Quantity unavailable; cannot select';
   input.addEventListener('change',()=>{if(closed)return;const raw=input.value;try{if(!/^(0|[1-9]\d*)$/.test(raw))throw Error();model.set(row.saleId,row.lineId,Number(raw));render()?.get(JSON.stringify([row.saleId,row.lineId]))?.focus()}catch{notice.textContent='Enter a whole quantity between zero and the available quantity.';input.value=String(row.selected)}});
   label.append(input);section.append(label,details);list.append(section);
  }
  try{const preview=model.preview();summary.textContent=preview.selectedQuantity+' items from '+preview.sourceCount+' order(s) selected.'+(preview.requiresOutletReview?' Multiple outlets require review.':'');onPreview(preview)}catch(e){if(e.code!=='EMPTY_PICKUP_SELECTION')throw e;summary.textContent='No items selected.';onPreview(null)}
  return inputs;
 }
 all.addEventListener('click',()=>{if(!closed){model.selectAll();render()}});clear.addEventListener('click',()=>{if(!closed){model.clear();render()}});render();
 return Object.freeze({destroy(){if(closed)return;closed=true;model.destroy();root.replaceChildren();onPreview(null)}});
}
