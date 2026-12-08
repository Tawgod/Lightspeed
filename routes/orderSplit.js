import express from 'express';
import { createLightspeedClient } from '../services/lightspeedApi.js';

function unwrapData(payload) {
  if (payload && Object.prototype.hasOwnProperty.call(payload, 'data')) {
    return payload.data;
  }
  return payload;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function amountFromPayment(payment) {
  const candidates = [
    payment?.amount,
    payment?.amount_including_tax,
    payment?.payment_amount
  ];

  for (const value of candidates) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }

  return 0;
}

export async function resolveExactSplitSale(client, saleRef) {
  const ref = String(saleRef ?? '').trim();
  const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
  if (!ref) fail(400, 'Sale reference required.');
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ref)) {
    return { saleId: ref, matchedBy: 'id' };
  }
  const results = unwrapData(await client.searchSalesByInvoiceNumber(ref));
  const rows = Array.isArray(results) ? results : (results?.sales ?? results?.results);
  if (!Array.isArray(rows)) fail(502, 'Sale search returned an invalid response.');
  const exact = rows.filter(s => String(s?.invoice_number ?? s?.invoiceNumber ?? '') === ref);
  if (!exact.length) fail(404, 'No exact sale reference found.');
  if (exact.some(s => typeof s.id !== 'string' || !s.id.trim())) fail(502, 'Exact sale has no valid ID.');
  const ids = new Set(exact.map(s => s.id));
  if (ids.size !== 1) fail(409, 'Ambiguous sale reference; select the exact order.');
  return { saleId: exact[0].id, matchedBy: 'invoice_number', matchedSale: exact[0] };
}

// Feature-local review model, NOT a provider client or authorization boundary.
// Fixture-only until Core/Customer-Sales admit the normalized actual-data contract.
// The caller must not supply unverified vendor records or browser authority claims.
export function buildSplitReadReview({ mode, customers, orders, credits = [], complete = false, query = '', selectedCustomerId = null, selectedSaleIds = [], baseSaleId = null } = {}) {
  if (mode !== 'fixture') throw new Error('Actual shared order evidence not admitted.');
  if (![customers, orders, credits, selectedSaleIds].every(Array.isArray)) throw new TypeError('Review collections required.');
  const exactId = value => typeof value === 'string' && value.length > 0 && value === value.trim();
  const unique = (rows, key) => {
    const map = new Map();
    for (const row of rows) {
      if (!exactId(row?.[key]) || map.has(row[key])) throw new Error('Missing or duplicate canonical identity.');
      map.set(row[key], row);
    }
    return map;
  };
  const customerMap = unique(customers, 'customerId');
  const orderMap = unique(orders, 'saleId');
  const creditMap = unique(credits, 'customerId');
  const eligible = [];
  for (const order of orderMap.values()) {
    if (!customerMap.has(order.customerId)) throw new Error('Order customer identity not established.');
    if (!['pending', 'parked'].includes(order.state)) continue;
    if (!Array.isArray(order.lines)) throw new Error('Order line evidence missing.');
    const lines = [...unique(order.lines, 'lineId').values()].map(line => {
      const values = [line.ordered, line.fulfilled, line.outstanding];
      const known = line.quantityEvidence === 'verified' && values.every(v => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) && line.fulfilled + line.outstanding === line.ordered;
      return { lineId: line.lineId, productId: exactId(line.productId) ? line.productId : null, ordered: known ? line.ordered : null, fulfilled: known ? line.fulfilled : null, outstanding: known ? line.outstanding : null, quantityStatus: known ? 'verified' : 'unknown' };
    });
    eligible.push({ saleId: order.saleId, customerId: order.customerId, invoiceNumber: exactId(order.invoiceNumber) ? order.invoiceNumber : null, state: order.state, lines });
  }
  const customerRows = [...customerMap.values()].map(customer => ({
    customerId: customer.customerId,
    displayName: typeof customer.displayName === 'string' && customer.displayName.trim() ? customer.displayName : 'Name unavailable',
    orders: eligible.filter(order => order.customerId === customer.customerId)
  }));
  const term = String(query).trim().toLowerCase();
  const visible = customerRows.filter(row => row.displayName.toLowerCase().includes(term)).sort((a,b) => a.displayName.localeCompare(b.displayName) || a.customerId.localeCompare(b.customerId));
  const customer = selectedCustomerId === null ? null : customerRows.find(row => row.customerId === selectedCustomerId);
  if (selectedCustomerId !== null && !customer) throw new Error('Selected customer identity not found.');
  if (new Set(selectedSaleIds).size !== selectedSaleIds.length) throw new Error('Duplicate selected sale.');
  if (selectedSaleIds.length && !customer) throw new Error('Select exact customer first.');
  const selected = selectedSaleIds.map(id => {
    const order = customer?.orders.find(row => row.saleId === id);
    if (!order) throw new Error('Selected sale is not an eligible order for this customer.');
    return order;
  });
  if (baseSaleId !== null && !selected.some(order => order.saleId === baseSaleId)) throw new Error('Base order must be selected.');
  const credit = customer ? creditMap.get(customer.customerId) : null;
  const creditKnown = credit?.status === 'verified' && typeof credit.amount === 'string' && /^-?\d+(?:\.\d+)?$/.test(credit.amount) && typeof credit.currency === 'string' && /^[A-Z]{3}$/.test(credit.currency);
  return {
    mode: 'fixture', readOnly: true, executionEnabled: false, complete: complete === true,
    customers: visible,
    suggestions: visible.filter(row => row.orders.length > 1).map(row => ({ customerId: row.customerId, displayName: row.displayName, orderCount: row.orders.length })),
    selectedCustomer: customer ?? null,
    credit: creditKnown ? { status: 'verified', amount: credit.amount, currency: credit.currency } : { status: 'unknown', amount: null, currency: null },
    combinePreview: { baseSaleId, selectedSaleIds: selected.map(row => row.saleId), unselectedSaleIds: customer?.orders.filter(row => !selectedSaleIds.includes(row.saleId)).map(row => row.saleId) ?? [], readyForReview: complete === true && selected.length >= 2 && baseSaleId !== null && selected.every(row => row.lines.length > 0 && row.lines.every(line => line.quantityStatus === 'verified' && line.productId !== null)), executionEnabled: false }
  };
}

// Simulated workflow only; never issues native Register navigation or mutation.
export function simulateSplitPickup(review, saleId, selections) {
  if (review?.mode !== 'fixture' || review.readOnly !== true || review.executionEnabled !== false || review.complete !== true)
    throw new Error('Complete fixture review required.');
  const order = review.selectedCustomer?.orders.find(row => row.saleId === saleId);
  if (!order || !Array.isArray(selections) || !selections.length) throw new Error('Select an eligible order and items.');
  const quantities = new Map();
  for (const item of selections) {
    if (quantities.has(item.lineId) || !Number.isSafeInteger(item.quantity) || item.quantity <= 0)
      throw new Error('Invalid or duplicate selected quantity.');
    const line = order.lines.find(row => row.lineId === item.lineId);
    if (!line || line.quantityStatus !== 'verified' || !line.productId || item.quantity > line.outstanding)
      throw new Error('Selected quantity exceeds verified outstanding quantity.');
    quantities.set(item.lineId, item.quantity);
  }
  if (order.lines.some(line => line.quantityStatus !== 'verified')) throw new Error('Unknown base order quantities.');
  const remaining = order.lines.map(line => ({...line, outstanding:line.outstanding - (quantities.get(line.lineId) || 0), ordered:line.ordered - (quantities.get(line.lineId) || 0)}));
  if (!remaining.some(line => line.outstanding > 0)) throw new Error('Recall the full remaining order instead.');
  return { simulated:true, executionEnabled:false, baseSaleId:order.saleId, customerId:order.customerId, remaining, checkoutLines:order.lines.filter(line => quantities.has(line.lineId)).map(line => ({sourceLineId:line.lineId, productId:line.productId, quantity:quantities.get(line.lineId)})), registerIntent:'HCT_PICKUP_TO_REGISTER', destinationSaleId:null };
}

// Explicit fictional embedded UI. No fetch, credentials, postMessage, storage or navigation.
export function renderSplitFixture() {
  const data = {mode:'fixture',complete:true,customers:[{customerId:'fixture-a',displayName:'Alex Example'},{customerId:'fixture-b',displayName:'Alex Example'},{customerId:'fixture-c',displayName:'Taylor Example'}],orders:[
    {saleId:'fixture-0012',customerId:'fixture-a',invoiceNumber:'0012',state:'pending',lines:[{lineId:'line-1',productId:'Model Kit',ordered:3,fulfilled:1,outstanding:2,quantityEvidence:'verified'},{lineId:'line-2',productId:'Paint Set',ordered:2,fulfilled:0,outstanding:2,quantityEvidence:'verified'}]},
    {saleId:'fixture-0013',customerId:'fixture-a',invoiceNumber:'0013',state:'parked',lines:[{lineId:'line-3',productId:'Brush Set',ordered:1,fulfilled:0,outstanding:1,quantityEvidence:'verified'}]},
    {saleId:'fixture-0020',customerId:'fixture-b',invoiceNumber:'0020',state:'pending',lines:[{lineId:'line-4',productId:'Dice Set',ordered:1,fulfilled:0,outstanding:1,quantityEvidence:'verified'}]}
  ],credits:[{customerId:'fixture-a',status:'verified',amount:'0.00',currency:'USD'}]};
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Split / Recall — fixture</title><style>body{font:16px system-ui,sans-serif;margin:20px;color:#18334c}button,input,select{font:inherit;padding:8px;margin:4px}label{display:block;margin:8px 0}pre{white-space:pre-wrap;background:#edf2f7;padding:12px}</style><h1>Split / Recall</h1><p role="status"><strong>FICTIONAL TEST — no live orders or Register navigation</strong></p><label>Customer name <input id="query" autocomplete="off"></label><label>Customer <select id="customer"></select></label><label>Order <select id="sale"></select></label><p id="credit"></p><div id="lines"></div><button id="recall">Simulate Recall</button><button id="pickup">Simulate Partial Pickup</button><pre id="result" aria-live="polite"></pre><script>' +
    buildSplitReadReview.toString() + '\n' + simulateSplitPickup.toString() + '\nconst fixture=' + JSON.stringify(data).replaceAll('<','\\u003c') + ';\n' +
    "const el=id=>document.getElementById(id);\nfunction option(select,value,label){const o=document.createElement('option');o.value=value;o.textContent=label;select.append(o);}\nfunction review(){return buildSplitReadReview({...fixture,selectedCustomerId:el('customer').value||null});}\nfunction customers(){const select=el('customer');select.replaceChildren();option(select,'','Select customer');for(const c of buildSplitReadReview({...fixture,query:el('query').value}).customers)option(select,c.customerId,c.displayName+' — '+c.customerId);sales();}\nfunction sales(){const select=el('sale');select.replaceChildren();option(select,'','Select order');const r=review();for(const o of r.selectedCustomer?.orders||[])option(select,o.saleId,o.invoiceNumber+' — '+o.state);el('credit').textContent=r.credit.status==='verified'?'Customer credit: '+r.credit.amount+' '+r.credit.currency:'Customer credit: unavailable';lines();}\nfunction lines(){el('lines').replaceChildren();el('result').textContent='';const order=review().selectedCustomer?.orders.find(o=>o.saleId===el('sale').value);el('recall').disabled=!order;el('pickup').disabled=!order;if(!order)return;for(const l of order.lines){const label=document.createElement('label');label.textContent=l.productId+' — ordered '+l.ordered+', fulfilled '+l.fulfilled+', outstanding '+l.outstanding+'; pickup quantity ';const input=document.createElement('input');input.type='number';input.min='0';input.max=String(l.outstanding);input.step='1';input.value='0';input.dataset.lineId=l.lineId;label.append(input);el('lines').append(label);}}\nel('query').addEventListener('input',customers);el('customer').addEventListener('change',sales);el('sale').addEventListener('change',lines);\nel('recall').addEventListener('click',()=>{el('result').textContent=JSON.stringify({simulated:true,registerIntent:'Recall to Register',saleId:el('sale').value,executionEnabled:false},null,2);});\nel('pickup').addEventListener('click',()=>{try{const selections=[...el('lines').querySelectorAll('input')].map(i=>({lineId:i.dataset.lineId,quantity:Number(i.value)})).filter(x=>x.quantity!==0);el('result').textContent=JSON.stringify(simulateSplitPickup(review(),el('sale').value,selections),null,2);}catch(e){el('result').textContent=e.message;}});\ncustomers();" + '</script></html>';
}

export function createSplitFixtureRouter({ enabled = false, sharedReview = false } = {}) {
  const router = express.Router();
  router.get('/fixture', (_req,res) => {
    res.set('Cache-Control', 'no-store');
    if (enabled !== true) return res.status(404).end();
    return res.type('html').send(sharedReview === true ? renderSplitSharedReviewFixture() : renderSplitFixture());
  });
  return router;
}

// Consumes the Core hc.alpha.read/1 projection through an injected, approved
// same-session GET adapter. No URL, credentials, identity or vendor transport.
// Unmounted; the caller owns actual Security admission and runtime composition.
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

// Existing isolated fixture route may explicitly render the shared review UI
// with fictional envelopes. Actual hosts must inject their own approved GET.
export function renderSplitSharedReviewFixture(){
  const observedAt='2026-12-01T12:00:00.000Z';
  const source={sourceRevision:'fixture-source',observedAt};
  const data={
    '/api/hc/v1/customers/fixture-a':{customerId:'fixture-a',name:'Alex Example'},
    '/api/hc/v1/customers/fixture-b':{customerId:'fixture-b',name:'Alex Example'},
    '/api/hc/v1/sales/search?customerId=fixture-a&limit=100':[{saleId:'fixture-0012',customerId:'fixture-a',invoiceNumber:'0012',state:'pending'},{saleId:'fixture-0013',customerId:'fixture-a',invoiceNumber:'0013',state:'parked'},{saleId:'fixture-0014',customerId:'fixture-a',invoiceNumber:'0014',state:'pending'}],
    '/api/hc/v1/sales/search?customerId=fixture-b&limit=100':[],
    '/api/hc/v1/customers/fixture-a/credit':{customerId:'fixture-a',balanceStatus:'VERIFIED',balance:{amount:'0.00',currency:'USD',basis:'balance'},...source},
    '/api/hc/v1/customers/fixture-b/credit':{customerId:'fixture-b',balanceStatus:'UNAVAILABLE',balance:null,...source},
    '/api/hc/v1/sales/fixture-0012':{saleId:'fixture-0012',customerId:'fixture-a',status:'pending',...source,lines:[{lineId:'0001',productId:'Model-Kit',variantId:null,quantity:'3',unit:'each'}]},
    '/api/hc/v1/sales/fixture-0012/fulfillments':[{fulfillmentId:'fixture-f1',saleId:'fixture-0012',status:'COMPLETE',pickedUpQuantity:'1',unit:'each',...source}],
    '/api/hc/v1/sales/fixture-0013':{saleId:'fixture-0013',customerId:'fixture-a',status:'parked',...source,lines:[{lineId:'0002',productId:'Brush-Set',variantId:null,quantity:'1',unit:'each'}]},
    '/api/hc/v1/sales/fixture-0013/fulfillments':[],
    '/api/hc/v1/sales/fixture-0014':{saleId:'fixture-0014',customerId:'fixture-a',status:'pending',...source,lines:[{lineId:'0003',productId:'Paint-Set',variantId:null,quantity:'2',unit:'each'}]},
    '/api/hc/v1/sales/fixture-0014/fulfillments':[]
  };
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Split / Recall — shared review fixture</title><style>body{font:16px system-ui,sans-serif;margin:20px;color:#18334c}button,input,select{font:inherit;padding:8px;margin:4px}label{display:block;margin:8px 0}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:8px;border-bottom:1px solid #cbd5e1}button:disabled{opacity:.65}input,select{max-width:100%;box-sizing:border-box}fieldset{min-width:0;margin:12px 0}table{overflow-wrap:anywhere}button{max-width:100%;overflow-wrap:anywhere}</style><p><strong>FICTIONAL TEST — no actual customer data or Register navigation</strong></p><main id="review"></main><script>'+
    createSplitSharedReadConsumer.toString()+'\n'+mountSplitSharedReview.toString()+'\nconst data='+JSON.stringify(data).replaceAll('<','\\u003c')+';\n'+
    "const get=async path=>{let value;if(path.startsWith('/api/hc/v1/customers/search?q=')){const term=decodeURIComponent(path.split('?q=')[1].split('&')[0]).trim().toLowerCase();value=[data['/api/hc/v1/customers/fixture-a'],data['/api/hc/v1/customers/fixture-b']].filter(c=>c.name.toLowerCase().includes(term));}else{value=data[path];}if(value===undefined)return {status:503};return {status:200,body:{version:'hc.alpha.read/1',readOnly:true,revision:'fixture-scope',observedAt:'2026-12-01T12:00:00.000Z',complete:value.balanceStatus!=='UNAVAILABLE',data:value}}};mountSplitSharedReview({root:document.getElementById('review'),get});"+'</script></html>';
}

export function createOrderSplitRouter({ domain, token }) {
  const router = express.Router();

  const resolveSaleId = resolveExactSplitSale;

  // Read-only proof of concept. This route does not modify a sale,
  // fulfillment, payment, or customer balance.
  router.get('/sales/:saleId/inspect', async (req, res) => {
    try {
      const client = createLightspeedClient({ domain, token });
      const saleRef = req.params.saleId;
      const resolved = await resolveSaleId(client, saleRef);
      const saleId = resolved.saleId;

      const [salePayload, fulfillmentPayload] = await Promise.all([
        client.getSale(saleId),
        client.getFulfillmentsForSale(saleId)
      ]);

      const sale = unwrapData(salePayload) || {};
      const fulfillments = unwrapData(fulfillmentPayload) || [];
      const payments = sale.payments || sale.register_sale_payments || [];
      const lineItems = sale.line_items || sale.register_sale_products || [];

      let customer = null;
      let storeCredit = null;
      let storeCreditStatus = 'not_checked';

      if (sale.customer_id) {
        try {
          customer = unwrapData(await client.getCustomer(sale.customer_id));
        } catch (error) {
          customer = { error: error.message, status: error.status || 500 };
        }

        try {
          storeCredit = unwrapData(await client.getStoreCredit(sale.customer_id));
          storeCreditStatus = 'available';
        } catch (error) {
          storeCreditStatus = error.status === 403 ? 'scope_missing' : 'unavailable';
          storeCredit = {
            error: error.message,
            status: error.status || 500,
            details: error.details || null
          };
        }
      }

      const totalPayments = payments.reduce((sum, payment) => sum + amountFromPayment(payment), 0);
      const currentSaleLineIds = new Set(lineItems.map(line => line.id).filter(Boolean));
      const fulfillmentList = Array.isArray(fulfillments) ? fulfillments : [];
      const orphanedFulfillmentLines = [];
      for (const fulfillment of fulfillmentList) {
        for (const fLine of (fulfillment.line_items || [])) {
          if (fLine.sale_line_item_id && !currentSaleLineIds.has(fLine.sale_line_item_id)) {
            orphanedFulfillmentLines.push({
              fulfillmentId: fulfillment.id,
              saleLineItemId: fLine.sale_line_item_id,
              productId: fLine.product_id || null,
              quantity: fLine.quantity ?? null,
              pickedQuantity: fLine.picked_quantity ?? null,
              packedQuantity: fLine.packed_quantity ?? null,
              fulfilledQuantity: fLine.fulfilled_quantity ?? null
            });
          }
        }
      }

      const state = String(sale.state || sale.status || '').toLowerCase();
      const blockedStates = new Set(['closed', 'voided', 'completed', 'return']);

      res.json({
        readOnly: true,
        requestedSaleRef: saleRef,
        saleId,
        matchedBy: resolved.matchedBy,
        eligibleForSplitPreview: Boolean(
          sale.id &&
          sale.customer_id &&
          lineItems.length > 0 &&
          !blockedStates.has(state)
        ),
        blockers: [
          ...(!sale.customer_id ? ['Sale has no customer attached.'] : []),
          ...(lineItems.length === 0 ? ['Sale has no line items.'] : []),
          ...(blockedStates.has(state) ? [`Sale state "${state}" is blocked from splitting.`] : [])
        ],
        sale: {
          id: sale.id || saleId,
          state: sale.state || null,
          status: sale.status || null,
          invoiceNumber: sale.invoice_number || null,
          customerId: sale.customer_id || null,
          total: sale.total_price || sale.total || null,
          balance: sale.balance || null,
          paymentsTotal: totalPayments,
          payments,
          lineItems
        },
        customer,
        fulfillment: {
          count: fulfillmentList.length,
          records: fulfillmentList,
          integrity: {
            orphanedLineCount: orphanedFulfillmentLines.length,
            orphanedLines: orphanedFulfillmentLines,
            consistentWithCurrentSaleLines: orphanedFulfillmentLines.length === 0
          }
        },
        depositPlan: {
          proposedAction: totalPayments > 0
            ? 'Review existing payment/deposit in Lightspeed Register before splitting; no credit conversion is performed here.'
            : 'No existing payment/deposit detected.',
          detectedPaymentAmount: totalPayments,
          storeCreditStatus,
          currentStoreCredit: storeCredit
        }
      });
    } catch (error) {
      console.error('Order split inspection failed:', error);
      res.status(error.status || 500).json({
        error: error.message,
        details: error.details || null,
        readOnly: true
      });
    }
  });



  // Simple browser test harness.
  router.get('/sales/:saleId/test', async (req, res) => {
    try {
      const client = createLightspeedClient({ domain, token });
      const saleRef = req.params.saleId;
      const resolved = await resolveSaleId(client, saleRef);
      const sale = unwrapData(await client.getSale(resolved.saleId)) || {};
      const lines = sale.line_items || [];
      const payments = sale.payments || [];

      const uniqueProductIds = [...new Set(lines.map(line => line.product_id).filter(Boolean))];
      const productEntries = await Promise.all(uniqueProductIds.map(async (productId) => {
        try {
          const product = unwrapData(await client.getProduct(productId)) || {};
          return [productId, product];
        } catch {
          return [productId, {}];
        }
      }));
      const productsById = Object.fromEntries(productEntries);
      const paymentTotal = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);

      let storeCreditBalance = null;
      if (sale.customer_id) {
        try {
          const credit = unwrapData(await client.getStoreCredit(sale.customer_id)) || {};
          storeCreditBalance = Number(credit.balance || 0);
        } catch {
          storeCreditBalance = null;
        }
      }

      const storeCreditDisplay = storeCreditBalance == null
        ? 'Unavailable'
        : 'USD ' + storeCreditBalance.toFixed(2);
      const paymentTotalDisplay = 'USD ' + paymentTotal.toFixed(2);

      const rows = lines.map((line) => {
        const price = line.unit_price ?? line.price ?? 0;
        const qty = Number(line.quantity || 1);
        const product = productsById[line.product_id] || {};
        const productName = product.name || 'Unknown Product';
        const sku = product.sku || product.code || 'No SKU';
        return `
          <tr>
            <td style="padding:8px;border-bottom:1px solid #ddd;"><input type="checkbox" class="split-select" data-line-id="${line.id}"></td>
            <td style="padding:8px;border-bottom:1px solid #ddd;"><strong>${escapeHtml(productName)}</strong></td>
            <td style="padding:8px;border-bottom:1px solid #ddd;">${escapeHtml(sku)}</td>
            <td style="padding:8px;border-bottom:1px solid #ddd;">${qty}</td>
            <td style="padding:8px;border-bottom:1px solid #ddd;"><input type="number" min="1" max="${qty}" value="1" class="split-qty" data-line-id="${line.id}" style="width:70px;padding:4px;"></td>
            <td style="padding:8px;border-bottom:1px solid #ddd;">${Number(price).toFixed(2)}</td>

          </tr>`;
      }).join('');

      res.type('html').send(`<!doctype html>
<html>
<head><meta charset="utf-8"><title>Order Split Test</title></head>
<body style="font-family:Arial,sans-serif;max-width:1100px;margin:30px auto;padding:0 20px;">
<h1>Order Split Test — Sale ${sale.invoice_number || saleRef}</h1>
<p><strong>Use the actions below only for test orders.</strong></p>
<div style="margin:16px 0;padding:12px;border:1px solid #ddd;background:#fafafa;">
  <div><strong>Current store credit:</strong> ${storeCreditDisplay}</div>
  <div><strong>Current payment/deposit total:</strong> ${paymentTotalDisplay}</div>
  <p>Payments and customer credit are handled in Lightspeed Register. Payment and credit amounts shown here are read-only.</p>
  <div style="margin-top:10px;">
    <label><strong>Destination:</strong>
      <select id="split-destination" style="padding:5px;margin-left:6px;min-width:260px;">
        <option value="">Create a new parked order</option>
      </select>
    </label>
    <div id="destination-note" style="font-size:12px;color:#666;margin-top:4px;">Loading other open orders for this customer...</div>
  </div>
</div>
<table style="border-collapse:collapse;width:100%;">
<thead><tr><th>Select</th><th>Product</th><th>SKU</th><th>Qty</th><th>Split Qty</th><th>Price</th></tr></thead>
<tbody>${rows}</tbody>
</table>
<button id="pickup-selected-btn" onclick="splitSelected(true)" style="margin-top:16px;padding:11px 18px;font-weight:800;background:#16a34a;color:#fff;border:2px solid #14532d;border-radius:6px;">Pick Up Selected → Register</button>
<button id="split-selected-btn" onclick="splitSelected(false)" style="margin-top:16px;margin-left:8px;padding:10px 16px;font-weight:bold;">Split Selected Only</button>
<pre id="result" style="margin-top:20px;background:#f5f5f5;padding:15px;white-space:pre-wrap;"></pre>
<script>
async function loadDestinations() {
  const select = document.getElementById('split-destination');
  const note = document.getElementById('destination-note');
  if (!select || !note) return;
  try {
    const response = await fetch('/api/work-orders/sales/${encodeURIComponent(saleRef)}/combine-preview');
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not load destinations.');
    const orders = data.otherOpenWorkOrders || [];
    for (const order of orders) {
      const option = document.createElement('option');
      option.value = String(order.id || '');
      option.textContent = 'Add to existing order ' + String(order.invoiceNumber || '') +
        ' (' + String(order.state || '') + ', ' + String(order.lineCount || 0) + ' lines)';
      select.appendChild(option);
    }
    note.textContent = orders.length
      ? 'Split Only may use an existing order. Partial Pickup always creates a new checkout order.'
      : 'No other open work orders found. A new parked order will be created.';
  } catch (error) {
    note.textContent = 'Could not load existing-order destinations: ' + error.message;
  }
}

let splitSubmitted = false;
async function splitSelected(loadRegister = false) {
  if (splitSubmitted) return;
  const selected = [...document.querySelectorAll('.split-select:checked')];
  if (!selected.length) {
    alert('Select at least one item to split.');
    return;
  }
  const items = [];
  const seen = new Set();
  const qtyInputs = [...document.querySelectorAll('.split-qty')];
  for (const box of selected) {
    const lineItemId = box.dataset.lineId;
    const matches = qtyInputs.filter(input => input.dataset.lineId === lineItemId);
    const qtyInput = matches[0];
    const raw = qtyInput?.value;
    const quantity = Number(raw);
    const maximum = Number(qtyInput?.max);
    if (typeof lineItemId !== 'string' || !lineItemId || seen.has(lineItemId) ||
        matches.length !== 1 || typeof raw !== 'string' || !/^[0-9]+$/.test(raw) ||
        !Number.isSafeInteger(quantity) || quantity < 1 ||
        !Number.isFinite(maximum) || maximum < 1 || quantity > maximum ||
        qtyInput.validity?.valid === false) {
      document.getElementById('result').textContent = 'Enter a valid whole quantity within the available amount for every selected line.';
      return;
    }
    seen.add(lineItemId);
    items.push({ lineItemId, quantity });
  }
  const destinationSaleRef = loadRegister ? '' : (document.getElementById('split-destination')?.value || '');
  const destinationMessage = destinationSaleRef
    ? (loadRegister
        ? 'Create a new pickup order and keep the original order?'
        : 'Add the selected items to existing order ' + destinationSaleRef + ' and remove them from this order?')
    : (loadRegister
        ? 'Create a pickup order for the selected items, remove them from the original order, and load the pickup order into the register?'
        : 'Create a new split order for the selected items and remove them from the original sale?');
  if (!confirm(destinationMessage)) return;
  const out = document.getElementById('result');
  splitSubmitted = true;
  document.getElementById('pickup-selected-btn').disabled = true;
  document.getElementById('split-selected-btn').disabled = true;
  out.textContent = loadRegister ? 'Preparing selected pickup...' : 'Running combined split...';
  try {
    const response = await fetch('/api/order-split/sales/${encodeURIComponent(saleRef)}/split', {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({ items, destinationSaleRef: destinationSaleRef || null })
    });
    const data = await response.json();
    out.textContent = JSON.stringify(data, null, 2);
    if (response.ok && data.splitCompleted === true && data.recoveryRequired !== true && data.fulfillmentIntegrity?.consistent === true && data.paymentIntegrity?.consistent === true && (!loadRegister || Boolean(data.destinationSale?.id || data.newSale?.id))) {
      const destinationSaleId = data.destinationSale?.id || data.newSale?.id || null;
      setTimeout(() => {
        window.parent.postMessage(loadRegister ? {
          type: 'HCT_PICKUP_TO_REGISTER',
          saleId: destinationSaleId,
          originalInvoiceNumber: data.originalSale?.invoiceNumber || null,
          destinationInvoiceNumber: data.destinationSale?.invoiceNumber || data.newSale?.invoiceNumber || null
        } : {
          type: 'HCT_SPLIT_COMPLETE',
          originalInvoiceNumber: data.originalSale?.invoiceNumber || null,
          destinationInvoiceNumber: data.destinationSale?.invoiceNumber || data.newSale?.invoiceNumber || null
        }, '*');
      }, loadRegister ? 300 : 900);
    } else {
      out.textContent = 'Split not verified. Check the original and destination orders before attempting another split. ' + JSON.stringify(data, null, 2);
    }
  } catch (error) {
    out.textContent = 'Split outcome unknown. Check both orders before retrying. ' + String(error);
  }
}

loadDestinations();

</script>
</body></html>`);
    } catch (error) {
      res.status(error.status || 500).send('Unable to load split test page: ' + error.message);
    }
  });

  // Controlled write test: create a NEW parked sale from selected quantities.
  // The original sale is never updated by this endpoint.
  router.post('/sales/:saleId/create-test-copy', async (req, res) => {
    try {
      const client = createLightspeedClient({ domain, token });
      const saleRef = req.params.saleId;
      const { lineItemId, quantity = 1 } = req.body || {};

      if (!lineItemId) {
        return res.status(400).json({ error: 'lineItemId is required.' });
      }

      const requestedQty = Number(quantity);
      if (!Number.isFinite(requestedQty) || requestedQty <= 0) {
        return res.status(400).json({ error: 'quantity must be greater than zero.' });
      }

      const resolved = await resolveSaleId(client, saleRef);
      const original = unwrapData(await client.getSale(resolved.saleId)) || {};
      const originalLines = original.line_items || [];
      const selected = originalLines.find(line => line.id === lineItemId);

      if (!selected) {
        return res.status(404).json({ error: 'Selected line item was not found on the original sale.' });
      }

      const availableQty = Number(selected.quantity || 0);
      if (requestedQty > availableQty) {
        return res.status(400).json({
          error: 'Requested quantity exceeds the quantity on the original line.',
          requestedQty,
          availableQty
        });
      }

      if (!original.customer_id) {
        return res.status(400).json({ error: 'Original sale must have a customer before it can be split.' });
      }

      const state = String(original.state || '').toLowerCase();
      if (['closed', 'voided'].includes(state)) {
        return res.status(409).json({ error: `Original sale state "${state}" cannot be used for this test.` });
      }

      const source = original.source || {};
      const authorId =
        source.author_id ||
        original.user_id ||
        original.salesperson_id;

      if (!authorId) {
        return res.status(422).json({
          error: 'Could not determine the source author/cashier ID required to create the parked sale.',
          hint: 'Inspect the original sale source/user fields before retrying.'
        });
      }

      const payload = {
        source: {
          author_id: authorId,
          ...(source.register_id || original.register_id
            ? { register_id: source.register_id || original.register_id }
            : {}),
          type: 'HobbyCornerOrderSplitPOC'
        },
        state: 'parked',
        customer_id: original.customer_id,
        note: `TEST SPLIT from sale ${original.invoice_number || resolved.saleId}. Original sale unchanged.`,
        line_items: [
          {
            product: { id: selected.product_id },
            quantity: requestedQty,
            pricing: {
              price: String(selected.unit_price ?? selected.price ?? 0)
            },
            tax: {
              id: selected.tax_id,
              amount: String((selected.unit_tax ?? selected.tax ?? 0) * requestedQty)
            }
          }
        ]
      };

      const createdPayload = await client.createSale(payload);
      const created = unwrapData(createdPayload) || createdPayload;

      res.status(201).json({
        created: true,
        originalSaleId: resolved.saleId,
        originalInvoiceNumber: original.invoice_number || null,
        originalSaleModified: false,
        selectedLineItemId: lineItemId,
        quantity: requestedQty,
        newSale: created
      });
    } catch (error) {
      console.error('Test split copy failed:', error);
      res.status(error.status || 500).json({
        error: error.message,
        details: error.details || null,
        originalSaleModified: false
      });
    }
  });


  // Controlled write test: remove one selected line from the ORIGINAL sale by
  // resubmitting all remaining lines. This endpoint never touches the copied sale.
  router.post('/sales/:saleId/remove-from-original', async (req, res) => {
    try {
      const client = createLightspeedClient({ domain, token });
      const saleRef = req.params.saleId;
      const { lineItemId } = req.body || {};

      if (!lineItemId) {
        return res.status(400).json({ error: 'lineItemId is required.' });
      }

      const resolved = await resolveSaleId(client, saleRef);
      const original = unwrapData(await client.getSale(resolved.saleId)) || {};
      const originalLines = original.line_items || [];
      const selected = originalLines.find(line => line.id === lineItemId);

      if (!selected) {
        return res.status(404).json({ error: 'Selected line item was not found on the original sale.' });
      }

      const remainingLines = originalLines.filter(line => line.id !== lineItemId);
      if (remainingLines.length === 0) {
        return res.status(409).json({ error: 'Refusing to remove the final line item from the original sale.' });
      }

      const state = String(original.state || '').toLowerCase();
      if (['closed', 'voided'].includes(state)) {
        return res.status(409).json({ error: `Original sale state "${state}" cannot be changed by this test.` });
      }

      const source = original.source || {};
      const authorId = source.author?.id || source.author_id || original.user_id || original.salesperson_id;
      const registerId = source.register_id || original.register_id;

      if (!authorId) {
        return res.status(422).json({ error: 'Could not determine source author/cashier ID.' });
      }

      const mapExistingLine = (line) => ({
        id: line.id,
        product: { id: line.product_id || line.product?.id },
        quantity: Number(line.quantity),
        pricing: {
          price: String(line.unit_price ?? line.price ?? line.pricing?.price ?? 0),
          ...(line.unit_cost ?? line.cost ?? line.pricing?.cost) !== undefined
            ? { cost: String(line.unit_cost ?? line.cost ?? line.pricing?.cost) }
            : {},
          discount: String(line.unit_discount ?? line.discount ?? line.pricing?.discount ?? 0),
          loyalty_amount: String(line.unit_loyalty_value ?? line.loyalty_value ?? line.pricing?.loyalty_amount ?? 0)
        },
        tax: {
          id: line.tax_id || line.tax?.id,
          amount: String(line.unit_tax ?? line.tax ?? line.tax?.amount ?? 0)
        },
        status: line.status || 'CONFIRMED',
        ...(line.note ? { note: line.note } : {})
      });

      const payload = {
        source: {
          author_id: authorId,
          ...(registerId ? { register_id: registerId } : {}),
          type: source.type || 'HobbyCornerOrderSplitPOC',
          ...(source.id ? { id: source.id } : {})
        },
        state: original.state || 'pending',
        customer_id: original.customer_id || null,
        note: original.note || null,
        line_items: remainingLines.map(mapExistingLine),
        payments: (original.payments || []).map(payment => ({
          id: payment.id,
          ...(payment.type ? { type: payment.type } : {}),
          ...(payment.date ? { date: payment.date } : {}),
          amount: String(payment.amount ?? 0)
        }))
      };

      const updatedPayload = await client.updateSale(resolved.saleId, payload);
      const updated = unwrapData(updatedPayload) || updatedPayload;

      res.json({
        updated: true,
        originalSaleId: resolved.saleId,
        originalInvoiceNumber: original.invoice_number || null,
        removedLineItemId: lineItemId,
        removedProductId: selected.product_id || selected.product?.id || null,
        remainingLineCount: remainingLines.length,
        sale: updated
      });
    } catch (error) {
      console.error('Original sale line removal test failed:', error);
      res.status(error.status || 500).json({
        updated: false,
        error: error.message,
        details: error.details || null
      });
    }
  });

  return router;
}
