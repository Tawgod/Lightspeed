// Feature-local DOM binding. Caller supplies admitted shared operations; no network or session implementation.
import {createScannerLookup} from './scanner-lookup.mjs';
import {createPublicScannerLookup} from './scanner-public-lookup.mjs';
export function mountScannerLookup(root,operations){
 const form=root.querySelector('#identifier-lookup'), input=root.querySelector('#scan-identifier'), status=root.querySelector('#lookup-status'), results=root.querySelector('#lookup-results'), mode=root.querySelector('#lookup-mode'), submit=form?.querySelector('button');
 if(!form||!input||!status||!results||!mode||!submit)return null;
 const publicMode=typeof operations?.request==='function';
 if(!publicMode && (!operations || operations.fixture!==true || typeof operations.resolve!=='function'||typeof operations.verifySelection!=='function'))return null;
 const lookup=publicMode?createPublicScannerLookup(operations):createScannerLookup(operations);
 const searchMode=root.querySelector('#scan-search-mode');
 if(searchMode)searchMode.disabled=!publicMode;
 let epoch=0, disposed=false;
 const messages={INVALID:'Enter a valid search value.',DENIED:'Shared access denied. Check employee access.',ACTIVE_UNKNOWN:'Product identity verified, but active status is unavailable.',NO_MATCH:'No matching product.',INCOMPLETE:'Lookup could not be verified.',UNAVAILABLE:'Shared lookup unavailable. Try again after checking access.',AMBIGUOUS:'Choose the exact product from the results.',INACTIVE:'Product is inactive.',SELECTED:'Verified product selected.'};
 const render=(state)=>{
  if(!state||disposed)return;
  results.replaceChildren();status.textContent=messages[state.status]||'Lookup unavailable.';
  if(state.status==='AMBIGUOUS')for(const item of state.candidates){
   const button=root.createElement('button');button.type='button';button.className='hc-button hc-button--secondary';
   button.textContent=item.name+' — '+item.productId+(item.variantId===null?'':' / '+item.variantId)+(item.active===false?' (inactive)':item.active===undefined?' (active status unknown)':'');
   const renderedEpoch=epoch;
   button.addEventListener('click',async()=>{if(disposed||renderedEpoch!==epoch)return;const g=++epoch;results.replaceChildren();status.textContent='Verifying selection…';const next=await lookup.select(item);if(g===epoch)render(next);});
   results.append(button);
  }
  if(state.status==='SELECTED'){
   const item=state.selected, p=root.createElement('p');p.textContent=item.name+' — '+item.productId+(item.variantId===null?'':' / '+item.variantId);results.append(p);
   if(publicMode){
    const detail=root.createElement('button');detail.type='button';detail.className='hc-button hc-button--secondary';detail.textContent='Product details';
    const panel=root.createElement('div'),g=epoch;
    detail.addEventListener('click',async()=>{if(disposed||g!==epoch||detail.disabled)return;detail.disabled=true;panel.textContent='Loading product details…';try{
     const response=await lookup.details();if(disposed||g!==epoch)return;
     panel.replaceChildren();
     if(!['DETAIL','DETAIL_PARTIAL'].includes(response?.status)){panel.textContent='Product details '+(response?.status==='DENIED'?'denied.':'unavailable or changed; rescan.');return;}
     if(response.status==='DETAIL_PARTIAL'){const note=root.createElement('p');note.textContent='Incomplete product details — read only. Unlisted fields are unknown or unavailable; do not use this view to stage changes.';panel.append(note);}
     for(const [key,value] of Object.entries(response.fields)){
      const line=root.createElement('p');line.textContent=key+': '+(Array.isArray(value)?value.map(x=>x.kind+' '+x.value).join(', '):typeof value==='object'?value.currency+' '+value.amount+' ('+value.basis+')':value);panel.append(line);
     }
     if(!Object.keys(response.fields).length)panel.textContent='No additional fields disclosed.';
    }finally{if(!disposed&&g===epoch)detail.disabled=false;}});
    results.append(detail);results.append(panel);
   }
   if(typeof operations.openProductManager==='function'){
    const button=root.createElement('button');button.type='button';button.className='hc-button';button.textContent='Open Product Manager';
    const g=epoch;button.addEventListener('click',async()=>{if(g!==epoch||disposed||button.disabled)return;button.disabled=true;try{await operations.openProductManager({productId:item.productId,variantId:item.variantId});}catch{if(g===epoch&&!disposed)status.textContent='Product Manager unavailable.';}finally{if(g===epoch&&!disposed)button.disabled=false;}});results.append(button);
   }
  }
 };
 const clear=()=>{epoch++;lookup.reset();results.replaceChildren();status.textContent='Ready to scan.';};
 const onSubmit=async e=>{e.preventDefault();const g=++epoch;results.replaceChildren();status.textContent='Checking identifier…';const next=publicMode?await lookup.search(input.value,{mode:['name','ranked'].includes(searchMode?.value)?'name':'identifier',...(searchMode?.value==='ranked'?{matchFields:['name','description','supplierDescription','brand','manufacturer','identifier']}:{})}):await lookup.search(input.value);if(g===epoch&&!disposed){render(next);input.focus();input.select();}};
 const onKey=e=>{if(e.key==='Enter'){e.preventDefault();onSubmit(e);return;}if(e.key==='Escape'){e.preventDefault();input.value='';clear();input.focus();}};
 searchMode?.addEventListener('change',clear);
 form.addEventListener('submit',onSubmit);if(submit.type==='button')submit.addEventListener('click',onSubmit);input.addEventListener('input',clear);input.addEventListener('keydown',onKey);
 input.disabled=false;submit.disabled=false;mode.textContent=operations.fixture===true?'FICTIONAL TEST DATA — no live access':'Shared Catalog lookup';status.textContent='Ready to scan.';
 return ()=>{disposed=true;clear();searchMode?.removeEventListener('change',clear);if(searchMode)searchMode.disabled=true;form.removeEventListener('submit',onSubmit);submit.removeEventListener('click',onSubmit);input.removeEventListener('input',clear);input.removeEventListener('keydown',onKey);input.disabled=true;submit.disabled=true;mode.textContent='Shared Catalog connection unavailable.';status.textContent='Lookup disabled.';};
}
