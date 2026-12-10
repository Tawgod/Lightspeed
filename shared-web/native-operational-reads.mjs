import {createCountEntryController} from './count-entry-controller.mjs';
// Shared PO item reads are bounded and stop scheduling when the session or
// selected PO changes. Failed batches remain unavailable rather than guessed.
export async function fetchPoItemBatches({ids,get,isCurrent,isValid}){
 const byId=new Map();
 for(let offset=0;offset<ids.length;offset+=80){
  if(!isCurrent())return null;
  const chunks=[];for(let i=offset;i<Math.min(offset+80,ids.length);i+=20)chunks.push(ids.slice(i,i+20));
  const results=await Promise.all(chunks.map(async slice=>{
   try{const r=await get('/api/hc/v1/catalog/items?'+new URLSearchParams({ids:slice.join(',')}));
    if(!isValid(r)||!Array.isArray(r.body.data))return [];
    return r.body.data.filter(d=>slice.includes(d?.productId));
   }catch{return []}
  }));
  if(!isCurrent())return null;
  for(const result of results)for(const d of result)byId.set(d.productId,d);
 }
 return byId;
}
// Reuse shared PIN session for protected store data. Label settings/manual
// work have no separate PIN or account. No browser-side vendor credentials.
function bindPoReader({labels=false,fetchBatches}={}){
 const $=id=>document.getElementById(id),root=labels?document.querySelector('.hc-page'):$('specialOrderReceivingReview');
 if(!root)return;
 const ref=$(labels?'sourceRef':'receivingPoId'),load=$(labels?'loadSource':'receivingLoad'),status=$(labels?'loading':'receivingNotice'),rows=$(labels?'itemsBody':'receiptRows'),selector=$('hc-po-options'),list=$('hc-po-list'),next=$('hc-po-next'),mode=$('sourceMode');
 if(!ref||!load||!status||!rows||!selector||!list||!next)return;
 const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x),fmt=x=>x===null||x===undefined?'Unknown':String(x);
 let session=null,epoch=0,listEpoch=0,cursor=null,options=new Map(),printRows=[],printPort=null;
 const canPrint=()=>!!printPort&&printRows.length>0&&(mode.value==='po'?typeof printPort.preparePdf==='function':mode.value==='products'&&typeof printPort.prepareProductsPdf==='function');
 const valid=r=>r?.status===200&&r.body?.version==='hc.alpha.read/1'&&r.body.readOnly===true;
 const reset=()=>{epoch++;printRows=[];rows.replaceChildren();if(labels)$('generateBtn').disabled=true;status.textContent='No records loaded.'};
 const update=()=>{const po=!labels||mode.value==='po';for(const el of [selector,list])el.disabled=!session||!po;next.disabled=!session||!po||!cursor;ref.disabled=!session;load.disabled=!session;};
 function clearList(){listEpoch++;options.clear();cursor=null;selector.replaceChildren(new Option('Select a purchase order',''));}
 function stop(){session=null;printPort=null;clearList();reset();ref.value='';status.textContent='Use the shared employee sign-in to retrieve protected store records. No separate label login.';update();}
 async function getList(append=false){
  if(!session||append&&!cursor||labels&&mode.value!=='po')return;
  const s=session,n=++listEpoch;if(!append){options.clear();cursor=null;selector.replaceChildren(new Option('Select a purchase order',''));}
  list.disabled=next.disabled=true;status.textContent='Retrieving purchase orders…';
  try{const r=await s.get('/api/hc/v1/purchase-orders'+(append?'?after='+encodeURIComponent(cursor):''));if(session!==s||n!==listEpoch)return;
   const d=r.body?.data;if(!valid(r)||!Array.isArray(d?.items)||d.items.some(p=>!id(p.poId)))throw Error();
   for(const p of d.items)if(!options.has(p.poId)){options.set(p.poId,p);selector.append(new Option([p.number??p.name??p.poId,p.supplierName??p.supplierId,p.date,p.status].filter(Boolean).join(' · '),p.poId));}
   cursor=d.next??null;status.textContent=options.size+' purchase orders loaded.'+(cursor?' Select one or load the next page.':' Select a PO or enter its ID.');
  }catch{if(session===s&&n===listEpoch)status.textContent='Purchase order list unavailable. Enter a known PO ID or try again.'}
  finally{if(session===s&&n===listEpoch)update()}
 }
 selector.onchange=()=>{if(selector.value){ref.value=selector.value;void retrieve()}};
 list.onclick=()=>getList(false);next.onclick=()=>getList(true);
 function addLine(l,p){
  const tr=rows.insertRow(),name=p?.name??l.name??l.productId,sku=p?.sku??l.sku??'Not supplied';
  if(labels){
   for(const value of [name,sku])tr.insertCell().textContent=value;
   // Review label quantities explicitly; received zero must not silently become ordered.
   const cell=tr.insertCell(),input=document.createElement('input');input.type='number';input.min='0';input.max='10000';input.step='1';input.setAttribute('aria-label','Label quantity for '+name);
   input.value=l.received!==null&&l.received!==undefined&&Number.isSafeInteger(Number(l.received))?String(l.received):'';cell.append(input);printRows.push({lineId:l.lineId??null,productId:l.productId,input});const hint=document.createElement('div');hint.textContent='Ordered '+fmt(l.ordered)+' · Received '+fmt(l.received);cell.append(hint);
   tr.insertCell().textContent='Not verified';tr.insertCell().textContent='Not retrieved';
   const action=tr.insertCell(),skip=document.createElement('button');skip.type='button';skip.textContent='Skip';skip.onclick=()=>{input.value='0'};action.append(skip);
   if(p?.retailIncludingTax!==undefined){const price=document.createElement('div');price.textContent='Retail $'+p.retailIncludingTax;tr.cells[1].append(price);}
  }else for(const v of [l.lineId,name,'Not resolved',fmt(l.ordered),fmt(l.received),'Units',p?'Product retrieved · PO line observed':'PO line observed · product details unavailable'])tr.insertCell().textContent=v;
 }
 async function retrieve(){
  if(!session)return;
  const value=ref.value.trim();reset();if(!value){status.textContent='Choose a purchase order or enter its exact ID.';return}
  const s=session,n=epoch;load.disabled=true;status.textContent='Retrieving current records…';
  try{
   if(labels&&mode.value==='products'){
    const ids=value.split(',').map(v=>v.trim()).filter(Boolean);
    if(!ids.length||ids.length>20||!ids.every(id)||new Set(ids).size!==ids.length)throw Error('Enter up to 20 unique exact product IDs.');
    const r=await s.get('/api/hc/v1/catalog/items?'+new URLSearchParams({ids:ids.join(',')}));if(session!==s||n!==epoch)return;if(!valid(r)||!Array.isArray(r.body.data))throw Error();
    for(const p of r.body.data)addLine({productId:p.productId,ordered:null,received:null},p);
    status.textContent=r.body.data.length+' selected product records retrieved. Enter label quantities.'+(printPort?.prepareProductsPdf?' The print service verifies current product details.':' Product label printing is unavailable.');
    return;
   }
   if(!id(value))throw Error('Choose a purchase order or enter its exact ID.');
   const r=await s.get('/api/hc/v1/purchase-orders/'+encodeURIComponent(value));if(session!==s||n!==epoch)return;
   const p=r.body?.data;if(!valid(r)||p?.poId!==value||!Array.isArray(p.lines))throw Error();
   const ids=[...new Set(p.lines.map(l=>l.productId))];
   const byId=await fetchBatches({ids,get:path=>s.get(path),isCurrent:()=>session===s&&n===epoch,isValid:valid});
   if(!byId||session!==s||n!==epoch)return;
   for(const l of p.lines)addLine(l,byId.get(l.productId));
   status.textContent='PO '+(p.number??p.name??p.poId)+' · '+p.lines.length+' lines · '+byId.size+' of '+ids.length+' unique item details retrieved. Quantities are source observations; no stock or allocation was changed.'+(labels?(printPort?' Review quantities; the print service verifies special-order allocations.':' PDF and special-order allocation remain unavailable.'):' Delivery-level and allocation review remain unavailable.');
  }catch(e){if(session===s&&n===epoch){rows.replaceChildren();status.textContent=e.message&&e.message.startsWith('Choose')?e.message:'Records unavailable. Confirm the PO or product ID and try again.'}}
  finally{if(session===s&&n===epoch){update();if(labels)$('generateBtn').disabled=!canPrint()}}
 }
 load.onclick=retrieve;ref.addEventListener('input',reset);ref.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();void retrieve()}});
 if(mode)mode.addEventListener('change',()=>{ref.value='';clearList();reset();update();ref.placeholder=mode.value==='po'?'Exact purchase order ID':'Comma-separated exact product IDs';if(mode.value==='po'&&session)void getList(false)});
 if(!labels)$('receivingClear')?.addEventListener('click',()=>{ref.value='';selector.value='';reset()});
 if(labels){
  $('generateBtn').onclick=async()=>{
   if(!session||!printPort)return;const source=ref.value.trim(),current=session,n=epoch;
   const row=Number($('startRow').value),col=Number($('startCol').value),template=$('templateSelect').value,text=$('customText').value;
   if(!['po','products'].includes(mode.value)||(mode.value==='po'&&!id(source))||$('startRow').value==='' ||$('startCol').value===''||!Number.isInteger(row)||row<1||row>10||!Number.isInteger(col)||col<1||col>3||template!=='Avery_5960'||typeof text!=='string'||text.length>256){status.textContent='Select a purchase order and valid sheet settings.';return}
   let total=0;const selections=[];
   for(const p of printRows){const raw=p.input.value,quantity=raw===''?NaN:Number(raw);if(!Number.isSafeInteger(quantity)||quantity<0||quantity>1000){status.textContent='Enter a whole label quantity from 0 to 1,000 for each line.';return}if(!quantity)continue;
    if(!id(p.productId)||(mode.value==='po'&&!id(p.lineId))){status.textContent='A selected line lacks a verified product or purchase order line ID. Review it before printing.';return}total+=quantity;if(total>1000){status.textContent='Choose no more than 1,000 labels.';return}selections.push(mode.value==='po'?{lineId:p.lineId,productId:p.productId,quantity}:{productId:p.productId,quantity});
   }
   if(!selections.length){status.textContent='Choose at least one label.';return}
   const popup=window.open('about:blank','_blank');if(!popup){status.textContent='Allow pop-ups for this site to open the PDF.';return}popup.opener=null;$('generateBtn').disabled=true;status.textContent='Preparing verified labels…';
   try{const settings={selections,templateId:template,startRow:row,startCol:col,customText:text};const pdf=mode.value==='po'?await printPort.preparePdf({poId:source,...settings}):await printPort.prepareProductsPdf(settings);if(session!==current||n!==epoch){popup.close();return}if(!(pdf instanceof Blob)||pdf.type!=='application/pdf'||pdf.size===0||pdf.size>50000000)throw Error();const url=URL.createObjectURL(pdf);popup.location.href=url;setTimeout(()=>URL.revokeObjectURL(url),60000);status.textContent='PDF ready. Check the labels before printing.'}
   catch{popup.close();if(session===current&&n===epoch)status.textContent='Labels unavailable. Confirm PO, product prices, and special-order allocations, then try again.'}
   finally{if(session===current&&n===epoch)$('generateBtn').disabled=!canPrint()}
  };
 }
 window.addEventListener('hc:tool-session-ready',e=>{if(e.detail.tool!=='receiving')return;session=e.detail;printPort=labels&&e.detail.labels&&(typeof e.detail.labels.preparePdf==='function'||typeof e.detail.labels.prepareProductsPdf==='function')?e.detail.labels:null;update();session.onSessionInvalidated(stop);if(!labels||mode.value==='po')void getList(false)});
 stop();
}
function bindCountCatalog({createController}){
 const $=id=>document.getElementById(id),code=$('code'),name=$('name'),matches=$('matches'),status=$('scan-status'),find=$('hc-count-name'),lookup=$('hc-count-lookup'),kind=$('hc-count-kind'),count=$('count'),qty=$('qty'),inspect=$('hc-count-inspect');
 if(!code||!name||!matches||!status||!find||!lookup||!kind)return;
 let session=null,epoch=0,controller=null;
 function reset(){epoch++;controller?.clearSelection();matches.replaceChildren();status.textContent='No product selected. Count submission remains disconnected.';}
 function update(){find.disabled=lookup.disabled=kind.disabled=!session}
 function stop(){session=null;controller?.dispose();controller=null;reset();count.disabled=true;inspect.disabled=true;code.value=name.value='';update()}
 async function search(byName){
  if(!session)return;const query=(byName?name:code).value.trim();reset();if(!query)return;
  const s=session,n=epoch;status.textContent='Searching Lightspeed…';
  try{const r=await s.get('/api/hc/v1/catalog/'+(byName?'search?'+new URLSearchParams({q:query,limit:'100'}):'lookup?'+new URLSearchParams({kind:kind.value,value:query})));
   if(session!==s||n!==epoch)return;const d=r.body?.data;if(r.status!==200||r.body.version!=='hc.alpha.read/1'||!Array.isArray(d?.candidates))throw Error();
   status.textContent=d.candidates.length?'Select a matching product to review stock. Counting and saving remain disconnected.':'No candidate returned. Search coverage may be incomplete.';
   for(const p of d.candidates){const tr=matches.insertRow();tr.insertCell().textContent=p.name;tr.insertCell().textContent=p.variantId??'Standard';tr.insertCell().textContent=p.active===undefined?'Unknown':p.active?'Active':'Inactive';const b=document.createElement('button');b.type='button';b.textContent='Review stock';tr.insertCell().append(b);
    b.onclick=async()=>{if(session!==s||n!==epoch)return;try{const v=await s.get('/api/hc/v1/inventory/'+encodeURIComponent(p.productId));if(session!==s||n!==epoch)return;if(v.status!==200||!Array.isArray(v.body?.data))throw Error();controller?.select({productId:p.productId,variantId:p.variantId,active:p.active});status.textContent=p.name+' · '+(v.body.data.map(x=>x.outletId+': '+(x.onHand??'Unknown')).join(' · ')||'No outlet quantities returned')+(controller?'. Review the selected product and enter quantity.':'. No count saved.');}catch{if(session===s&&n===epoch)status.textContent=p.name+' · Current stock unavailable.'}};
   }
  }catch{if(session===s&&n===epoch)status.textContent='Product lookup unavailable.'}
 }
 lookup.onclick=()=>search(false);find.onclick=()=>search(true);code.oninput=name.oninput=reset;code.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();void search(false)}});name.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();void search(true)}});
 count.onclick=()=>controller?.submit(qty.value);qty.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing&&!e.repeat&&controller&&!count.disabled){e.preventDefault();e.stopImmediatePropagation();void controller.submit(qty.value)}},true);inspect.onclick=()=>controller?.inspect();$('clear').addEventListener('click',()=>controller?.clearSelection());
 window.addEventListener('hc:tool-session-ready',e=>{if(e.detail.tool!=='count')return;stop();session=e.detail;update();const activeSession=session;session.onSessionInvalidated(()=>{if(session===activeSession)stop()});const port=session.countEntry;if(port&&['getOpenCount','assertNoUnresolved','newRequestId','addEntry','inspect'].every(k=>typeof port[k]==='function')){controller=createController({port,onChange:x=>{count.disabled=!x.canSubmit;inspect.disabled=!x.canInspect;status.textContent=x.message}});void controller.refresh()}else status.textContent='Catalog connected. Search products; durable count saving remains unavailable.'});stop();
}
export function connectOperationalReadPage(file,html){
 const replace=(from,to)=>{if(html.split(from).length!==2)throw Error('OPERATIONAL_READ_SEAM_CHANGED '+file);html=html.replace(from,()=>to)};
 const picker='<label for="hc-po-options">Purchase orders</label><select id="hc-po-options" disabled><option>Select a purchase order</option></select><button type="button" id="hc-po-list" disabled>Refresh POs</button><button type="button" id="hc-po-next" disabled>Next page</button>';
 if(file==='labels.html'){
  replace('<div class="setting-group"><label for="sourceRef"','<div class="setting-group">'+picker+'</div><div class="setting-group"><label for="sourceRef"');
  replace('Product and purchase-order connections are not available yet. You can prepare sheet settings; data retrieval and printing remain disabled.','Purchase orders and selected product data use the existing shared employee session. No separate label login is required. PDF rendering and automatic special-order allocation are not yet connected.');
  replace('Connection unavailable','Live source review');replace('Awaiting shared data connection','Exact purchase order ID');
  replace('</body>','<script>('+bindPoReader.toString()+')({labels:true,fetchBatches:'+fetchPoItemBatches.toString()+'});</script></body>');
 }else if(file==='receiving.html'){
  replace('<label class="field">Purchase order ID','<div class="field">'+picker+'</div><label class="field">Purchase order ID');
  replace('Purchase order and delivery connections are unavailable. Allocation and stock changes are disabled.','Select a real purchase order to review line quantities. Delivery allocation and stock changes remain disabled.');
  replace('</body>','<script>('+bindPoReader.toString()+')({fetchBatches:'+fetchPoItemBatches.toString()+'});</script></body>');
 }else if(file==='inventory.html'){
  replace('<button type="button" class="primary" disabled id="count">Count</button>','<label>Identifier type<select id="hc-count-kind" disabled><option>SKU</option><option>UPC</option><option>EAN</option><option>ISBN</option><option>CUSTOM</option><option>ITF</option><option>JAN</option></select></label><button type="button" id="hc-count-lookup" disabled>Find identifier</button><button type="button" class="primary" disabled id="count">Count</button><button type="button" disabled id="hc-count-inspect">Inspect pending count</button>');
  replace('<button disabled>Find product</button>','<button type="button" id="hc-count-name" disabled>Find product</button>');
  replace('</body>','<script>('+bindCountCatalog.toString()+')({createController:'+createCountEntryController.toString()+'});</script></body>');
 }
 return html;
}
