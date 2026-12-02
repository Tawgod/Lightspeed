// Feature-local DOM binding. No network, session issuer, or writer.
// A commissioned host must inject the approved Core consumer and clear on session change.
export function bindCoreAlphaView(root,consumer){
 const el=id=>{const x=root.querySelector('#'+id);if(!x)throw Error('Missing view element '+id);return x;};
 const doc=root.ownerDocument;const nodes=Object.fromEntries(['alphaQuery','alphaExact','alphaName','alphaStatus','alphaRows','alphaDetails','alphaField','alphaAmount','alphaStage','alphaUndo','alphaReview','alphaClear','alphaNamespace','alphaFilter','alphaSort','alphaActiveOnly','alphaCount'].map(id=>[id,el(id)]));
 let epoch=0,searchGeneration=0,detail=null,disposed=false,result=null;
 const allowedNamespaces=new Set(['STORE_TAG','SKU','UPC','EAN','ISBN','GTIN','ALIAS','CUSTOM','ITF','JAN']);
 const status=s=>nodes.alphaStatus.textContent=s;
 const clearDetails=()=>{detail=null;nodes.alphaDetails.textContent='Select an explicitly verified product.';nodes.alphaReview.textContent='';nodes.alphaAmount.value='';nodes.alphaStage.disabled=true;nodes.alphaUndo.disabled=true;};
 const clear=()=>{epoch++;searchGeneration++;consumer.clear();result=null;nodes.alphaRows.replaceChildren();nodes.alphaCount.textContent='';clearDetails();status('No product selected.');};
 const error=e=>({DENIED:'Access denied or session no longer valid.',SESSION_REQUIRED:'Shared sign-in required.',STALE_REVISION:'Product revision changed. Search again.',STALE_REQUEST:'Request superseded.',INVALID_QUERY:'Enter a nonblank identifier or name.',PREVIEW_NOT_AVAILABLE:'Use a nonnegative amount with up to two decimals; verified complete price required.',NO_CHANGE:'Amount is unchanged.'}[e?.message]||'Product data unavailable or invalid. Search again.');
 const text=(tag,value,parent)=>{const x=doc.createElement(tag);x.textContent=String(value);parent.append(x);return x;};
 const value=v=>v===undefined?'Not supplied':v===null?'Unknown':String(v);
 const money=v=>v===undefined?'Not supplied':v===null?'Unknown':`${v.currency} ${v.amount} (${v.basis})`;
 function show(d){detail=d;nodes.alphaDetails.replaceChildren();for(const [k,v] of [['Name',value(d.name)],['Primary SKU',value(d.sku)],['Product ID',d.productId],['Variant ID',d.variantId===null?'Verified nonvariant':d.variantId],['Revision',d.revision],['Observed at',d.observedAt],['Coverage',d.complete?'Complete envelope':'Incomplete envelope'],['Retail',money(d.retail)],['Wholesale',money(d.wholesale)],['Category ID',value(d.categoryId)],['Brand ID',value(d.brandId)],['Description',value(d.description)],['Tag IDs',d.tagIds===undefined?'Not supplied':d.tagIds.join(', ')||'None returned']]){const row=text('div','',nodes.alphaDetails);row.className='detail-row';text('label',k,row);text('span',v,row);}
 text('h3','Product identifiers (read only)',nodes.alphaDetails);if(d.identifiers===undefined)text('p','Not supplied',nodes.alphaDetails);else if(!d.identifiers.length)text('p','No codes in returned projection',nodes.alphaDetails);else for(const c of d.identifiers)text('p',`${c.kind}: ${c.value}`,nodes.alphaDetails);
 text('h3','Supplier links',nodes.alphaDetails);if(d.supplierLinks===undefined)text('p','Not supplied',nodes.alphaDetails);else if(!d.supplierLinks.length)text('p','No supplier links in returned projection',nodes.alphaDetails);else for(const s of d.supplierLinks)text('p',`${s.supplierId} · ${value(s.supplierCode)} · ${money(s.cost)}`,nodes.alphaDetails);
 syncAmount();}
 function syncAmount(){const m=detail?.[nodes.alphaField.value];nodes.alphaAmount.value=m?.amount??'';nodes.alphaStage.disabled=!detail?.complete||!m;}
 async function choose(t){const n=++epoch;clearDetails();renderRows();status('Verifying product selection…');try{const d=await consumer.select(t);if(disposed||n!==epoch)return;if(d.productId!==t.productId||d.variantId!==t.variantId||d.revision!==result?.revision)throw Error('TARGET_MISMATCH');show(d);renderRows();status('Verified selection — preview only.');}catch(e){if(!disposed&&n===epoch){clear();status(error(e));}}}
 function renderRows(){
  nodes.alphaRows.replaceChildren();if(!result){nodes.alphaCount.textContent='';return;}
  const r=result,searchId=searchGeneration,q=nodes.alphaFilter.value.toLowerCase();
  const visible=r.candidates.filter(t=>(!nodes.alphaActiveOnly.checked||t.active===true)&&[t.name,t.productId,t.variantId??''].some(v=>v.toLowerCase().includes(q)));
  const sort=nodes.alphaSort.value;
  if(sort==='nameAsc'||sort==='nameDesc')visible.sort((a,b)=>(sort==='nameDesc'?-1:1)*a.name.localeCompare(b.name));
  if(sort==='idAsc')visible.sort((a,b)=>a.productId.localeCompare(b.productId));
  nodes.alphaCount.textContent=`${visible.length} of ${r.candidates.length} returned candidates${r.complete?'':' (incomplete evidence)'}`;
  for(const t of visible){
   const row=text('tr','',nodes.alphaRows);
   // Search candidates are not detail records. Only the currently verified exact pair may
   // show its on-demand projection; never reuse a SKU, name or productId-only match.
   const d=detail?.productId===t.productId&&detail?.variantId===t.variantId&&detail?.revision===r.revision?detail:null;
   if(d)row.className='selected';
   for(const v of [t.name,t.productId,t.variantId===null?'Nonvariant':t.variantId,t.active===undefined?'Unknown':t.active?'Active':'Inactive'])text('td',v,row);
   const cell=text('td','',row);const b=text('button',d?'Refresh selection':'Select',cell);b.disabled=!['EXACT_UNIQUE','AMBIGUOUS','CANDIDATES'].includes(r.status);b.onclick=()=>{if(!disposed&&searchId===searchGeneration&&!b.disabled&&result===r)return choose(t);};
   // Withheld != null != known zero. No demo inventory/cost/name fallback and no extra
   // provider reads on sorting/filtering. All rows except the current projection stay unverified.
   for(const v of d?[value(d.sku),money(d.retail),money(d.wholesale),value(d.categoryId),value(d.brandId),d.identifiers===undefined?'Not supplied':d.identifiers.map(c=>`${c.kind}: ${c.value}`).join(' · ')||'None returned',d.complete?'Verified detail':'Incomplete detail']:[...Array(6).fill('Not loaded'),'Select to verify'])text('td',v,row);
  }
 }
 async function search(kind){const query=nodes.alphaQuery.value,namespace=nodes.alphaNamespace.value;clear();const n=epoch; if(kind==='exact'&&!allowedNamespaces.has(namespace)){status('Choose an identifier type before exact lookup.');return;}status('Searching shared catalog…');try{const r=await consumer.lookup({kind,value:query,...(kind==='exact'?{namespace}:{})});if(disposed||n!==epoch)return;result=r;status(`${r.status} · ${r.candidates.length} candidate(s)${r.complete?'':' · incomplete evidence'}`);renderRows();}catch(e){if(!disposed&&n===epoch){clear();status(error(e));}}}
 function stage(){try{const p=consumer.stage(nodes.alphaField.value,nodes.alphaAmount.value);nodes.alphaReview.textContent=`PREVIEW ONLY — ${p.field}: ${money(p.original)} → ${money(p.proposed)}. Product ${p.productId}, variant ${p.variantId??'nonvariant'}, revision ${p.revision}. Capability and authorization unverified. Restore ${p.restoration.amount} only with separate approval.`;nodes.alphaUndo.disabled=false;status('Proposal staged. No change executed.');}catch(e){status(error(e));}}
 function undo(){consumer.undo();nodes.alphaReview.textContent='';nodes.alphaUndo.disabled=true;syncAmount();status('Proposal discarded.');}
 nodes.alphaExact.onclick=()=>search('exact');nodes.alphaName.onclick=()=>search('name');nodes.alphaQuery.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();return search('exact');}};nodes.alphaFilter.oninput=renderRows;nodes.alphaSort.onchange=renderRows;nodes.alphaActiveOnly.onchange=renderRows;nodes.alphaField.onchange=syncAmount;nodes.alphaStage.onclick=stage;nodes.alphaUndo.onclick=undo;nodes.alphaClear.onclick=clear;nodes.alphaAmount.onkeydown=e=>{if(e.isComposing)return;if(e.key==='Enter'){e.preventDefault();stage();}if(e.key==='Escape'){e.preventDefault();syncAmount();status('Uncommitted input cancelled.');}};
 clear();return Object.freeze({clear,dispose(){disposed=true;clear();for(const n of Object.values(nodes)){n.onclick=n.onkeydown=n.onchange=n.oninput=null;}}});
}
