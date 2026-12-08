// Generated from routes/orderSplit.js; use build-mount.mjs to refresh. No provider, credentials or direct network.
export function createSplitSharedReadConsumer({ get } = {}) {
  if (typeof get !== 'function') throw new TypeError('Shared GET adapter required.');
  const id = x => typeof x === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(x);
  const utc = x => typeof x === 'string' && Number.isFinite(Date.parse(x)) && new Date(x).toISOString() === x;
  const decimal = x => typeof x === 'string' && /^-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,8})?$/.test(x);
  const fail = code => { throw Object.assign(new Error(code), {code}); };
  const exact = x => { if (!id(x)) fail('INVALID_ID'); return x; };
  const source = x => typeof x?.sourceRevision === 'string' && x.sourceRevision.trim() && utc(x.observedAt);
  const distinct = (rows,key) => Array.isArray(rows) && rows.length <= 500 && rows.every(x=>id(x?.[key])) && new Set(rows.map(x=>x[key])).size===rows.length;
  // Local review lifetime only; every actual GET still requires server authorization.
  async function read(path, isCurrent = () => true) {
    if (!isCurrent()) fail('REVIEW_WITHDRAWN');
    const response = await get('/api/hc/v1' + path);
    if (!isCurrent()) fail('REVIEW_WITHDRAWN');
    if (response?.status === 401) fail('SESSION_REQUIRED');
    if (response?.status === 403) fail('FORBIDDEN');
    if (response?.status !== 200) fail('READ_UNAVAILABLE');
    const e = response.body;
    if (e?.version !== 'hc.alpha.read/1' || e.readOnly !== true || typeof e.revision !== 'string' || !e.revision.trim() || typeof e.complete !== 'boolean' || !utc(e.observedAt) || !Object.hasOwn(e,'data') || Object.hasOwn(e,'error')) fail('INVALID_SHARED_RESPONSE');
    return e;
  }
  const customer = x => ({customerId:x.customerId,displayName:typeof x.name==='string'&&x.name.trim()?x.name:'Name unavailable'});
  return Object.freeze({
    async searchCustomers(query) {
      if (typeof query !== 'string' || !query.trim() || query.length > 256 || /[\u0000-\u001f\u007f]/u.test(query)) fail('INVALID_QUERY');
      const e=await read('/customers/search?q='+encodeURIComponent(query)+'&limit=100');
      if (!distinct(e.data,'customerId')) fail('INVALID_SHARED_RESPONSE');
      return {revision:e.revision,observedAt:e.observedAt,complete:e.complete,customers:e.data.map(customer).sort((a,b)=>a.displayName.localeCompare(b.displayName)||a.customerId.localeCompare(b.customerId)),requiresSelection:true,executionEnabled:false};
    },
    async customerDetail(customerId,isCurrent) {
      exact(customerId);const e=await read('/customers/'+customerId,isCurrent);
      if(e.data?.customerId!==customerId)fail('IDENTITY_MISMATCH');
      return {customer:customer(e.data),revision:e.revision,observedAt:e.observedAt,complete:e.complete,orders:[],executionEnabled:false};
    },
    async customerOrders(customerId, isCurrent) {
      exact(customerId);
      const c=await read('/customers/'+customerId, isCurrent);
      if(c.data?.customerId!==customerId) fail('IDENTITY_MISMATCH');
      const e=await read('/sales/search?customerId='+customerId+'&limit=100', isCurrent);
      if(c.revision!==e.revision) fail('REVISION_CHANGED');
      if(!distinct(e.data,'saleId')||e.data.some(x=>x.customerId!==customerId)) fail('IDENTITY_MISMATCH');
      const orders=e.data.map(x=>({saleId:x.saleId,customerId,invoiceNumber:typeof x.invoiceNumber==='string'?x.invoiceNumber:null,state:typeof x.state==='string'?x.state:null,status:typeof x.status==='string'?x.status:null,eligibility:'unverified'}));
      // State labels are not evidence of action eligibility. Exclude known
      // terminal states from the candidate list without treating others as safe.
      const candidates=orders.filter(x=>![x.state,x.status].some(v=>['closed','voided','completed','cancelled','canceled','return'].includes(String(v).toLowerCase())));
      return {customer:customer(c.data),revision:e.revision,observedAt:e.observedAt,complete:c.complete&&e.complete,orders:candidates,executionEnabled:false};
    },
    async orderDetail(customerId,saleId,expectedRevision,isCurrent,includeFulfillments=true) {
      exact(customerId);exact(saleId);
      if(typeof expectedRevision!=='string'||!expectedRevision.trim())fail('REVISION_REQUIRED');
      const s=await read('/sales/'+saleId, isCurrent);
      if(s.revision!==expectedRevision)fail('REVISION_CHANGED');
      if(s.data?.saleId!==saleId||s.data?.customerId!==customerId||!source(s.data)||!distinct(s.data.lines,'lineId'))fail('IDENTITY_MISMATCH');
      const f=includeFulfillments===true?await read('/sales/'+saleId+'/fulfillments',isCurrent):null;
      if(f&&f.revision!==expectedRevision)fail('REVISION_CHANGED');
      if(f&&(!distinct(f.data,'fulfillmentId')||f.data.some(x=>x.saleId!==saleId||!source(x))))fail('IDENTITY_MISMATCH');
      const lines=s.data.lines.map(x=>{
        if(!id(x.productId)||!(x.variantId===null||id(x.variantId))||!(x.quantity===null||decimal(x.quantity)))fail('INVALID_SHARED_RESPONSE');
        return {lineId:x.lineId,productId:x.productId,variantId:x.variantId,quantity:x.quantity,unit:typeof x.unit==='string'?x.unit:null,fulfilled:null,outstanding:null,quantityStatus:'unknown'};
      });
      return {saleId,customerId,revision:s.revision,sourceRevision:s.data.sourceRevision,observedAt:s.data.observedAt,complete:s.complete&&f?.complete===true,lines,fulfillmentCount:f?f.data.length:null,eligibility:'unverified',executionEnabled:false};
    },
    async customerCredit(customerId,expectedRevision,isCurrent) {
      exact(customerId);
      if(typeof expectedRevision!=='string'||!expectedRevision.trim())fail('REVISION_REQUIRED');
      const e=await read('/customers/'+customerId+'/credit',isCurrent), x=e.data;
      if(e.revision!==expectedRevision)fail('REVISION_CHANGED');
      if(x?.customerId!==customerId||!source(x))fail('IDENTITY_MISMATCH');
      const b=x.balance;
      if(x.balanceStatus==='VERIFIED'&&e.complete&&decimal(b?.amount)&&/^[A-Z]{3}$/.test(b?.currency)&&typeof b.basis==='string'&&b.basis.trim())return {status:'VERIFIED',amount:b.amount,currency:b.currency,basis:b.basis,sourceRevision:x.sourceRevision,observedAt:x.observedAt,executionEnabled:false};
      if(['UNKNOWN','UNAVAILABLE'].includes(x.balanceStatus)&&b===null&&!e.complete)return {status:x.balanceStatus,amount:null,currency:null,executionEnabled:false};
      if(x.balanceStatus==='VERIFIED'&&!e.complete&&decimal(b?.amount)&&/^[A-Z]{3}$/.test(b?.currency)&&typeof b.basis==='string'&&b.basis.trim())return {status:'UNKNOWN',amount:null,currency:null,executionEnabled:false};
      fail('INVALID_SHARED_RESPONSE');
    }
  });
}

// Feature-owned employee read review. Host supplies the approved same-session GET
// adapter; no transport, credentials, permission decisions or Register effects.
// Kept separate from the accepted fixture simulation and legacy production routes.
export function mountSplitSharedReview({root,get,disconnected=false,releasedReads}={}) {
  if(!root?.ownerDocument||typeof root.replaceChildren!=='function')throw new TypeError('Review root required.');
  if(typeof disconnected!=='boolean'||(disconnected&&get!==undefined))throw new TypeError('Disconnected review cannot receive a data adapter.');
  const operations=['customer.search','customer.read','sale.search','sale.read','fulfillment.read','customer.credit'];
  if(releasedReads!==undefined&&(!Array.isArray(releasedReads)||releasedReads.some(op=>!operations.includes(op))||new Set(releasedReads).size!==releasedReads.length))throw new TypeError('Exact released Split read operations required.');
  const available=new Set(disconnected?[]:releasedReads??operations);
  if(!disconnected&&(!available.has('customer.search')||available.has('sale.search')&&!available.has('customer.read')||available.has('sale.read')&&!available.has('sale.search')||available.has('fulfillment.read')&&!available.has('sale.read')||available.has('customer.credit')&&!available.has('customer.read')))throw new TypeError('Split read release dependencies are incomplete.');
  const consumer=disconnected?null:createSplitSharedReadConsumer({get});
  const doc=root.ownerDocument;
  const node=(tag,text)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const heading=node('h1','Split / Recall');
  const notice=node('p','Read-only order review. Recall, pickup, combine and credit transfer are not enabled.');
  const form=node('div'), query=node('input'), searchButton=node('button','Search customers');
  query.type='search';query.autocomplete='off';query.maxLength=256;query.required=true;searchButton.type='button';
  const label=(text,control)=>{const n=node('label',text+' ');n.append(control);return n;};
  form.append(label('Customer name',query),searchButton);
  const suggestions=node('fieldset'), suggestionRows=node('div'), suggestionStatus=node('p'), sort=node('select'), discover=node('button','Find suggested combinations');
  discover.type='button';discover.disabled=true;
  for(const [value,text] of [['asc','Customer name A–Z'],['desc','Customer name Z–A']]){const o=node('option',text);o.value=value;sort.append(o);}
  sort.value='asc';
  suggestionStatus.setAttribute('role','status');
  suggestions.append(node('legend','Suggested Orders to Combine'),node('p','Search for customers first, then review up to 20 matching customers. Suggestions are not verified eligibility or a store-wide cleanup list.'),discover,label('Sort suggestions',sort),suggestionStatus,suggestionRows);
  const customer=node('select'), sale=node('select'), customerLabel=node('h2','Select a customer');
  const status=node('p'), credit=node('p','Customer credit: not reviewed'), lines=node('div');
  status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  credit.setAttribute('aria-live','polite');
  const combine=node('fieldset'), combineOptions=node('div'), base=node('select'), combineSummary=node('p');
  combine.append(node('legend','Manual combine — selection preview'),node('p','Choose only the orders to review, then identify the base order. Eligibility and transaction values are not verified.'),combineOptions,label('Base order',base),combineSummary);
  const actions=node('div');
  for(const text of ['Recall to Register','Partial Pickup','Combine selected orders','Transfer deposit to credit']){
    const b=node('button',text);b.type='button';b.disabled=true;actions.append(b);
  }
  root.replaceChildren(heading,notice,form,status,suggestions,label('Customer',customer),customerLabel,label('Order',sale),credit,lines,combine,actions);
  if(disconnected){
    heading.textContent='Split / Recall / Partial Pickup';
    notice.textContent='Employee and order connections are not enabled. No business records are loaded.';
    notice.className='hc-split-notice';form.className='hc-split-toolbar';
    suggestions.className='hc-split-panel';combine.className='hc-split-panel';lines.className='hc-split-lines';actions.className='hc-split-actions';
    query.disabled=true;searchButton.disabled=true;
    const empty=(select,text)=>{const o=node('option',text);o.value='';select.replaceChildren(o);select.disabled=true;};
    empty(customer,'No customers loaded');empty(sale,'No orders loaded');empty(base,'No base order selected');
    credit.textContent='Customer credit: unavailable';status.textContent='Search unavailable until an authorized connection is enabled.';suggestionStatus.textContent='No suggestions loaded.';combineSummary.textContent='No orders selected.';
    const table=node('table'),head=node('thead'),header=node('tr'),body=node('tbody');
    for(const title of ['Product / variant','Line ID','Order quantity','Fulfilled','Outstanding','Pickup quantity']){const th=node('th',title);th.scope='col';header.append(th);}
    head.append(header);table.append(head,body);lines.append(node('h3','Order lines'),table,node('p','No order loaded.'));
    const splitOnly=node('button','Split Only');splitOnly.type='button';splitOnly.disabled=true;actions.append(splitOnly);
    const tools=node('div');tools.className='hc-split-panel';
    const workflow=node('select');for(const [value,text] of [['review','Order review / Recall'],['pickup','Partial Pickup / Split'],['combine','Combine orders'],['credit','Deposit transfer']]){const o=node('option',text);o.value=value;workflow.append(o);}
    const guidance=node('p');guidance.setAttribute('role','status');
    const instructions={review:'Select the exact customer and order before recalling into Register.',pickup:'Choose only verified outstanding items being collected. The original order remains for uncollected items. Payment stays in Register.',combine:'Select only orders to combine and identify the base. Unselected orders remain unchanged.',credit:'Review the eligible deposit and proposed transfer amount. Credit is read-only until financial operations are enabled.'};
    const update=()=>{guidance.textContent=instructions[workflow.value]||instructions.review;};workflow.value='review';workflow.addEventListener('change',update);update();
    const amount=node('input');amount.type='text';amount.inputMode='decimal';amount.disabled=true;amount.placeholder='Not available';
    tools.append(label('Workflow',workflow),guidance,label('Deposit transfer amount',amount));root.append(tools);
    let closed=false;const unavailable=()=>undefined;
    return Object.freeze({search:unavailable,selectCustomer:unavailable,selectOrder:unavailable,discoverSuggestions:unavailable,clear(){if(!closed){workflow.value='review';sort.value='asc';update();}},destroy(){if(!closed){closed=true;root.replaceChildren();}}});
  }
  let generation=0, destroyed=false, searchResult=null, orderResult=null, selectedCustomer=null, combineIds=new Set(), baseId='', suggestionRun=0, suggested=[], suggestionBusy=false;
  const active=seq=>!destroyed&&seq===generation;
  const resetSelect=(select,text)=>{const o=node('option',text);o.value='';select.replaceChildren(o);select.value='';select.disabled=true;};
  const option=(select,value,text)=>{const o=node('option',text);o.value=value;select.append(o);};
  const clearCombine=()=>{combineIds=new Set();baseId='';combineOptions.replaceChildren();resetSelect(base,'Select base order');combineSummary.textContent='Select a customer to review candidate orders.';};
  const updateCombine=()=>{
    const orders=orderResult?.orders??[];
    if(!combineIds.has(baseId))baseId='';
    resetSelect(base,'Select base order');
    for(const o of orders.filter(o=>combineIds.has(o.saleId)))option(base,o.saleId,o.invoiceNumber??o.saleId);
    base.disabled=combineIds.size<2;
    if(base.disabled)baseId='';
    base.value=baseId;
    const selected=orders.filter(o=>combineIds.has(o.saleId)).map(o=>o.invoiceNumber??o.saleId);
    const untouched=orders.filter(o=>!combineIds.has(o.saleId)).map(o=>o.invoiceNumber??o.saleId);
    combineSummary.textContent='Selected: '+(selected.join(', ')||'none')+'. Unselected visible orders: '+(untouched.join(', ')||'none')+'. '+(baseId?'Base: '+(orders.find(o=>o.saleId===baseId)?.invoiceNumber??baseId)+'. ':'Select at least two orders and a base. ')+(orderResult?.complete?'':'Order coverage incomplete. ')+'Review only; no orders will change.';
  };
  const showCombine=r=>{
    combineOptions.replaceChildren();
    for(const o of r.orders){
      const checkbox=node('input');checkbox.type='checkbox';checkbox.value=o.saleId;
      checkbox.addEventListener('change',()=>{
        if(destroyed||orderResult!==r)return;
        if(checkbox.checked)combineIds.add(o.saleId);else combineIds.delete(o.saleId);
        updateCombine();
      });
      combineOptions.append(label((o.invoiceNumber??o.saleId)+' — '+(o.state??o.status??'Status unavailable'),checkbox));
    }
    updateCombine();
  };
  base.addEventListener('change',()=>{if(destroyed)return;baseId=combineIds.size>=2&&combineIds.has(base.value)?base.value:'';updateCombine();});
  const clearOrders=()=>{clearCombine();selectedCustomer=null;orderResult=null;customerLabel.textContent='Select a customer';resetSelect(sale,'Select order');credit.textContent='Customer credit: not reviewed';lines.replaceChildren();};
  const clearSuggestions=()=>{++suggestionRun;suggested=[];suggestionBusy=false;discover.disabled=true;suggestionRows.replaceChildren();suggestionStatus.textContent='Search for customers to find suggestions.';};
  const clearAll=()=>{searchResult=null;clearSuggestions();resetSelect(customer,'Select customer');clearOrders();};
  const renderSuggestions=()=>{
    suggestionRows.replaceChildren();
    const direction=sort.value==='desc'?-1:1;
    for(const row of [...suggested].sort((a,b)=>direction*a.displayName.localeCompare(b.displayName)||a.customerId.localeCompare(b.customerId))){
      const button=node('button',row.displayName+' — '+row.customerId+' — '+row.count+' candidate orders'+(row.complete?'':' (incomplete order coverage)'));
      button.type='button';
      button.addEventListener('click',()=>{if(!destroyed&&suggested.includes(row)&&searchResult)void selectCustomer(row.customerId);});
      suggestionRows.append(button);
    }
  };
  async function discoverSuggestions(){
    if(destroyed||!available.has('sale.search')||!searchResult||suggestionBusy)return;
    const snapshot=searchResult, run=++suggestionRun;
    const current=()=>!destroyed&&run===suggestionRun&&searchResult===snapshot;
    suggested=[];suggestionBusy=true;discover.disabled=true;renderSuggestions();
    const customers=snapshot.customers.slice(0,20);
    let checked=0, incomplete=!snapshot.complete||customers.length<snapshot.customers.length, unavailable=0;
    suggestionStatus.textContent='Reviewing matching customers…';
    try{
      for(const c of customers){
        if(!current())return;
        let r;
        try{r=await consumer.customerOrders(c.customerId,current);}
        catch(e){
          if(!current())return;
          if(e?.code!=='READ_UNAVAILABLE')throw e;
          unavailable++;incomplete=true;continue;
        }
        if(!current())return;
        if(r.revision!==snapshot.revision)throw Object.assign(new Error('REVISION_CHANGED'),{code:'REVISION_CHANGED'});
        checked++;if(!r.complete)incomplete=true;
        if(r.orders.length>=2)suggested.push({customerId:c.customerId,displayName:r.customer.displayName,count:r.orders.length,complete:r.complete});
      }
      if(!current())return;
      renderSuggestions();
      suggestionStatus.textContent=(incomplete?'Incomplete coverage. ':'Complete for returned search matches only. ')+checked+' of '+snapshot.customers.length+' matching customers reviewed; '+unavailable+' unavailable. '+suggested.length+' possible combinations. Eligibility unverified; select a customer to review orders manually.';
    }catch(e){if(current()){++generation;invalidate(e);}}
    finally{if(current()){suggestionBusy=false;discover.disabled=false;}}
  }
  discover.addEventListener('click',()=>{void discoverSuggestions();});
  sort.addEventListener('change',renderSuggestions);
  const clearPrivate=()=>{query.value='';clearAll();};
  const message=e=>({SESSION_REQUIRED:'Session required. Sign in through the shared employee session.',FORBIDDEN:'Access denied. Ask a manager if access is needed.',REVISION_CHANGED:'Order information changed. Search again.',IDENTITY_MISMATCH:'Order identity could not be verified. Search again.',INVALID_QUERY:'Enter a valid customer name.',INVALID_SHARED_RESPONSE:'Shared response could not be verified.'})[e?.code]||'Shared information unavailable. Try again when service is available.';
  const invalidate=e=>{clearPrivate();status.textContent=message(e);};
  const isAccessFailure=e=>['SESSION_REQUIRED','FORBIDDEN','REVISION_CHANGED','IDENTITY_MISMATCH','INVALID_SHARED_RESPONSE'].includes(e?.code);
  clearAll();
  async function search(value){
    if(destroyed)return;
    const seq=++generation;clearAll();status.textContent='Searching customers…';
    try{
      const r=await consumer.searchCustomers(value);
      if(!active(seq))return;
      searchResult=r;
      discover.disabled=!available.has('sale.search')||!r.customers.length;
      suggestionStatus.textContent=!available.has('sale.search')?'Order search is not released.':r.customers.length?'Find suggested combinations for these search matches.':'No returned customers to review.';
      for(const c of r.customers)option(customer,c.customerId,c.displayName+' — '+c.customerId);
      customer.disabled=!r.customers.length;
      status.textContent=r.customers.length?(r.complete?'Select the exact customer.':'Incomplete customer search; more matches may exist. Select only an exact customer.'):(r.complete?'No matching customers.':'Incomplete search; no matches returned.');
    }catch(e){if(active(seq))invalidate(e);}
  }
  async function selectCustomer(id){
    if(destroyed)return;
    if(suggestionBusy){++suggestionRun;suggestionBusy=false;suggested=[];renderSuggestions();discover.disabled=!available.has('sale.search')||!searchResult?.customers.length;suggestionStatus.textContent='Suggestion review interrupted. Run again if needed.';}
    const seq=++generation;clearOrders();
    const selected=searchResult?.customers.find(c=>c.customerId===id);
    if(!selected){customer.value='';status.textContent='Select the exact customer.';return;}
    customer.value=id;selectedCustomer=id;customerLabel.textContent=selected.displayName;
    if(!available.has('customer.read')){status.textContent='Exact customer selected. Customer details and orders are not released.';return;}
    status.textContent=available.has('sale.search')?'Loading orders…':'Loading customer…';
    try{
      const r=available.has('sale.search')?await consumer.customerOrders(id,()=>active(seq)):await consumer.customerDetail(id,()=>active(seq));
      if(!active(seq))return;
      if(r.revision!==searchResult.revision)throw Object.assign(new Error('REVISION_CHANGED'),{code:'REVISION_CHANGED'});
      orderResult=r;
      customerLabel.textContent=r.customer.displayName;
      for(const o of r.orders)option(sale,o.saleId,(o.invoiceNumber??o.saleId)+' — '+(o.state??o.status??'Status unavailable'));
      status.textContent=!available.has('sale.search')?'Customer reviewed. Order search is not released.':r.orders.length?(r.complete?(available.has('sale.read')?'Select an order for review. Eligibility not verified.':'Order list available; line details are not released.'):'Order list incomplete; eligibility not verified.'):(r.complete?'No candidate orders returned.':'Incomplete order list; no candidates returned.');
      if(available.has('customer.credit')){
      credit.textContent='Customer credit: loading…';
      try{
        const c=await consumer.customerCredit(id,r.revision,()=>active(seq));
        if(!active(seq))return;
        credit.textContent=c.status==='VERIFIED'?'Customer credit: '+c.amount+' '+c.currency:'Customer credit: '+(c.status==='UNAVAILABLE'?'unavailable':'unknown');
      }catch(e){
        if(!active(seq))return;
        if(isAccessFailure(e)){invalidate(e);return;}
        credit.textContent='Customer credit: unavailable';
      }
      }else credit.textContent='Customer credit: not released';
      sale.disabled=!available.has('sale.read')||!r.orders.length;
      if(available.has('sale.search'))showCombine(r);
    }catch(e){if(active(seq))invalidate(e);}
  }
  async function selectOrder(id){
    if(destroyed)return;
    const seq=++generation;lines.replaceChildren();
    const r=orderResult, customerId=selectedCustomer;
    if(!available.has('sale.read')||!r||!customerId||sale.disabled||!r.orders.some(o=>o.saleId===id)){sale.value='';status.textContent='Select an order for review.';return;}
    sale.value=id;status.textContent='Loading order lines…';
    try{
      const detail=await consumer.orderDetail(customerId,id,r.revision,()=>active(seq),available.has('fulfillment.read'));
      if(!active(seq))return;
      const table=node('table'),head=node('thead'),header=node('tr'),body=node('tbody');
      for(const title of ['Product / variant','Line ID','Order quantity','Fulfilled','Outstanding']){const th=node('th',title);th.scope='col';header.append(th);}
      head.append(header);table.append(head,body);
      for(const l of detail.lines){
        const tr=node('tr');
        for(const text of [l.productId+(l.variantId===null?'':' / '+l.variantId),l.lineId,l.quantity===null?'Unknown':l.quantity+(l.unit?' '+l.unit:''),'Unknown','Unknown'])tr.append(node('td',text));
        body.append(tr);
      }
      lines.append(table);
      status.textContent=(detail.complete?'Order lines reviewed.':'Order evidence incomplete.')+' Fulfilled and outstanding quantities are not verified. Actions remain disabled.';
    }catch(e){if(active(seq))invalidate(e);}
  }
  searchButton.addEventListener('click',()=>{void search(query.value);});
  query.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();void search(query.value);}});
  // Editing a query invalidates prior selections immediately, even before submit.
  query.addEventListener('input',()=>{if(destroyed)return;++generation;clearAll();status.textContent='Search for a customer.';});
  customer.addEventListener('change',()=>{void selectCustomer(customer.value);});
  sale.addEventListener('change',()=>{void selectOrder(sale.value);});
  return Object.freeze({search,selectCustomer,selectOrder,discoverSuggestions,clear(){if(destroyed)return;++generation;clearPrivate();status.textContent='Search for a customer.';},destroy(){if(destroyed)return;destroyed=true;++generation;clearPrivate();status.textContent='';root.replaceChildren();}});
}
