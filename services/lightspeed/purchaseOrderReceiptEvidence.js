// F08 test-only receipt reconciliation and Core domain admission; no provider or allocation.
const id = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(v);
const text = v => typeof v === 'string' && v.trim().length > 0 && v.length <= 256 && !/[\x00-\x1f\x7f]/.test(v);
const utc = v => typeof v === 'string' && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
const exactScope = (a,b) => ['tenant','environment','providerAccount','outletId'].every(k => id(a?.[k]) && a[k] === b?.[k]);
const unitScale = 100000000n;
function decimal(v) {
  if (typeof v !== 'string' || !/^(?:0|[1-9]\d{0,17})(?:\.\d{1,8})?$/.test(v)) throw Error('QUANTITY_INVALID');
  const [whole,frac=''] = v.split('.');
  return BigInt(whole)*unitScale + BigInt(frac.padEnd(8,'0'));
}
function format(n) { const frac = (n%unitScale).toString().padStart(8,'0').replace(/0+$/,''); return (n/unitScale).toString()+(frac?'.'+frac:''); }
function received(row) {
  if (row.receivedState === 'UNKNOWN' && row.received === null) throw Error('RECEIPT_UNKNOWN');
  const n = decimal(row.received);
  if (row.receivedState !== (n===0n?'VERIFIED_ZERO':'VERIFIED_POSITIVE')) throw Error('QUANTITY_STATE_CONFLICT');
  return n;
}
function need(ok, reason) { if(!ok) throw Error(reason); }
function immutable(v) { if(v && typeof v === 'object') { Object.values(v).forEach(immutable); Object.freeze(v); } return v; }
// `expected` and both observations must come from trusted server admission, not a browser.
// Same source revision is deliberately conservative until a reviewed revision association is available.
// Observation references are retained, not manufactured or treated as proof by this helper.
export function reconcileReceiptReview({expected, po, deliveries} = {}) {
  const hold = reason => Object.freeze({status:'HOLD',reason,allocationEligible:false});
  try {
    need(expected?.scope?.environment==='test' && exactScope(expected.scope,expected.scope) && id(expected.poId) && id(expected.supplierId) && text(expected.sourceRevision) && utc(expected.minimumObservedAt) && utc(expected.maximumObservedAt) && expected.minimumObservedAt<=expected.maximumObservedAt,'EXPECTED_SCOPE_INVALID');
    for (const o of [po,deliveries]) {
      need(o && o.available===true,'SOURCE_UNAVAILABLE');
      need(exactScope(o.scope,expected.scope) && o.poId===expected.poId && o.supplierId===expected.supplierId,'SOURCE_SCOPE_MISMATCH');
      need(o.complete===true,'COVERAGE_INCOMPLETE');
      need(text(o.evidenceRef) && o.sourceRevision===expected.sourceRevision && utc(o.observedAt) && o.observedAt>=expected.minimumObservedAt && o.observedAt<=expected.maximumObservedAt,'SOURCE_REVISION_OR_TIME');
    }
    need(po.evidenceRef!==deliveries.evidenceRef,'SOURCE_ASSOCIATION_AMBIGUOUS');
    need(['OPEN','RECEIVED','CLOSED'].includes(po.status),'PO_STATUS_HELD');
    need(Array.isArray(po.lines)&&po.lines.length<=500&&Array.isArray(deliveries.deliveries)&&deliveries.deliveries.length<=500,'COVERAGE_INVALID');
    const lines = new Map(), headerIds=new Set(), deliveryIds=new Set(), groups=new Map();
    const evidenceRefs=new Set([po.evidenceRef,deliveries.evidenceRef]);
    function evidence(row) { need(text(row.evidenceRef)&&!evidenceRefs.has(row.evidenceRef),'SOURCE_ASSOCIATION_AMBIGUOUS'); evidenceRefs.add(row.evidenceRef); }
    function identity(row) { need(id(row.productId)&&Object.hasOwn(row,'variantId')&&(row.variantId===null||id(row.variantId))&&row.variantVerified===true&&text(row.unit),'LINE_IDENTITY_UNVERIFIED'); }
    for (const l of po.lines) {
      need(id(l.lineId)&&!lines.has(l.lineId),'PO_LINE_DUPLICATE_OR_INVALID'); identity(l); evidence(l); need(Object.hasOwn(l,'supplierSku')&&(l.supplierSku===null||text(l.supplierSku)),'SUPPLIER_SKU_INVALID');
      const ordered=decimal(l.ordered), total=received(l); need(total<=ordered,'OVERRECEIPT');
      lines.set(l.lineId,{line:l,ordered,total,sum:0n,deliveries:[]});
      const key=JSON.stringify([l.productId,l.variantId,l.unit]);
      const group=groups.get(key)??{productId:l.productId,variantId:l.variantId,unit:l.unit,received:0n,lineIds:[]};
      group.received+=total;group.lineIds.push(l.lineId);groups.set(key,group);
    }
    let deliveryCount=0;
    for (const d of deliveries.deliveries) {
      need(id(d.deliveryId)&&!headerIds.has(d.deliveryId),'DELIVERY_DUPLICATE_OR_INVALID'); headerIds.add(d.deliveryId);evidence(d);
      need(d.outletId===expected.scope.outletId&&Array.isArray(d.lines),'DELIVERY_SCOPE_MISMATCH');
      for (const l of d.lines) {
        need(++deliveryCount<=20000,'COVERAGE_INVALID');
        need(id(l.deliveryLineId)&&!deliveryIds.has(l.deliveryLineId),'DELIVERY_LINE_DUPLICATE_OR_INVALID');deliveryIds.add(l.deliveryLineId);evidence(l);identity(l);
        const p=lines.get(l.poLineId);need(p&&p.line.productId===l.productId&&p.line.variantId===l.variantId&&p.line.unit===l.unit,'DELIVERY_LINE_MISMATCH');
        const qty=received(l);p.sum+=qty;need(p.sum<=p.total,'PO_DELIVERY_TOTAL_CONFLICT');
        p.deliveries.push({deliveryId:d.deliveryId,deliveryEvidenceRef:d.evidenceRef,deliveryLineId:l.deliveryLineId,evidenceRef:l.evidenceRef,received:format(qty)});
      }
    }
    for(const p of lines.values()) need(p.sum===p.total,'PO_DELIVERY_TOTAL_CONFLICT');
    // Mixed units of the same product/variant are held pending verified conversion policy.
    const units=new Map(); for(const g of groups.values()) {const k=JSON.stringify([g.productId,g.variantId]);need(!units.has(k)||units.get(k)===g.unit,'MIXED_UNITS');units.set(k,g.unit);}
    return immutable({status:'RECONCILED_REVIEW_ONLY',contract:'HC-PO-RECEIPT-EVIDENCE/0.1',allocationEligible:false,scope:Object.fromEntries(['tenant','environment','providerAccount','outletId'].map(k=>[k,expected.scope[k]])),poId:po.poId,supplierId:po.supplierId,poStatus:po.status,sourceRevision:expected.sourceRevision,poEvidenceRef:po.evidenceRef,deliveryEvidenceRef:deliveries.evidenceRef,poObservedAt:po.observedAt,deliveryObservedAt:deliveries.observedAt,lines:[...lines.values()].map(p=>({lineId:p.line.lineId,productId:p.line.productId,variantId:p.line.variantId,unit:p.line.unit,supplierSku:p.line.supplierSku,ordered:format(p.ordered),received:format(p.total),receivedState:p.total===0n?'VERIFIED_ZERO':'VERIFIED_POSITIVE',evidenceRef:p.line.evidenceRef,deliveries:p.deliveries})),groups:[...groups.values()].map(g=>({...g,received:format(g.received)}))});
  } catch(e) { return hold(e instanceof Error?e.message:'INVALID_EVIDENCE'); }
}

// F08 isolated Core domain registration. Mapping and source observations must be
// independently issued by trusted owners. No source producer or grant is created here.
const ops = ['purchaseOrder.read','purchaseOrder.receipts'];
const scopeKeys = ['tenant','environment','location','sourceRef','revision'];
const sameAuthorityScope = (a,b) => scopeKeys.every(k=>text(a?.[k])&&a[k]===b?.[k]);
const validInput = q => q&&ops.includes(q.operation)&&id(q.canonicalId)&&text(q.authority?.binding)&&q.authority?.scope?.environment==='test'&&sameAuthorityScope(q.authority.scope,q.authority.scope);
const uniqueIds = (rows,key) => Array.isArray(rows)&&rows.length<=500&&rows.every(r=>id(r?.[key]))&&new Set(rows.map(r=>r[key])).size===rows.length;
const sameIds = (raw,normalized,key) => uniqueIds(raw,'id')&&uniqueIds(normalized,key)&&raw.length===normalized.length&&raw.every(r=>normalized.some(n=>n[key]===r.id));
const stateQuantity = l => l.receivedState==='UNKNOWN'&&l.received===null ? null : received(l);
const requireIdentity = l => need(id(l.productId)&&Object.hasOwn(l,'variantId')&&(l.variantId===null||id(l.variantId))&&l.variantVerified===true&&text(l.unit)&&text(l.evidenceRef),'LINE_IDENTITY_UNVERIFIED');

export function createPurchaseOrderReceiptEvidence({readMapping,readObservation,readListObservation,fingerprint,clock=Date.now,maxObservationAgeMs}={}) {
  if([readMapping,readObservation,fingerprint,clock].some(f=>typeof f!=='function')||!Number.isSafeInteger(maxObservationAgeMs)||maxObservationAgeMs<=0)throw TypeError('Trusted mapping, observation, fingerprint and freshness policy required');
  if(readListObservation!==undefined&&typeof readListObservation!=='function')throw TypeError('Trusted list observation reader required');
  async function mapping(q) {
    need(validInput(q),'INVALID_TARGET');
    const m=await readMapping(q);
    need(m?.verified===true&&m.operation===q.operation&&m.canonicalId===q.canonicalId&&m.revision===q.authority.scope.revision&&sameAuthorityScope(m.scope,q.authority.scope)&&id(m.providerId)&&id(m.providerAccount)&&id(m.supplierId)&&text(m.sourceRevision)&&text(m.evidenceRef),'MAPPING_UNAVAILABLE');
    return immutable({verified:true,operation:m.operation,canonicalId:m.canonicalId,revision:m.revision,providerId:m.providerId,providerAccount:m.providerAccount,supplierId:m.supplierId,sourceRevision:m.sourceRevision,evidenceRef:m.evidenceRef,scope:Object.fromEntries(scopeKeys.map(k=>[k,m.scope[k]]))});
  }
  async function admit({operation,input,raw,authority}={}) {
    need(input&&Object.keys(input).length===1&&id(input.id),'INVALID_TARGET');
    const m=await mapping({operation,canonicalId:input.id,authority});
    const detail=operation==='purchaseOrder.read';
    need((detail?raw?.header?.id:raw?.poId)===m.providerId,'RAW_TARGET_MISMATCH');
    const digest=await fingerprint(raw);need(text(digest),'RAW_FINGERPRINT_INVALID');
    const o=await readObservation({operation,canonicalId:input.id,providerId:m.providerId,rawDigest:digest,authority,mapping:m});
    need(o?.verified===true&&o.operation===operation&&o.canonicalId===input.id&&o.providerId===m.providerId&&o.rawDigest===digest&&o.binding===authority.binding&&sameAuthorityScope(o.scope,authority.scope)&&o.mappingEvidenceRef===m.evidenceRef,'OBSERVATION_UNAVAILABLE');
    const v=o.observation, now=clock();
    need(Number.isSafeInteger(now)&&v?.available===true&&typeof v.complete==='boolean'&&v.poId===input.id&&v.supplierId===m.supplierId&&exactScope(v.scope,{tenant:authority.scope.tenant,environment:'test',providerAccount:m.providerAccount,outletId:authority.scope.location})&&v.sourceRevision===m.sourceRevision&&text(v.evidenceRef)&&utc(v.observedAt)&&Date.parse(v.observedAt)<=now&&now-Date.parse(v.observedAt)<=maxObservationAgeMs,'OBSERVATION_SCOPE_OR_TIME');
    const refs=new Set([v.evidenceRef]);
    const ref=r=>{need(text(r.evidenceRef)&&!refs.has(r.evidenceRef),'SOURCE_ASSOCIATION_AMBIGUOUS');refs.add(r.evidenceRef);};
    const line=l=>{requireIdentity(l);ref(l);stateQuantity(l);return {productId:l.productId,variantId:l.variantId,unit:l.unit,received:l.received,receivedState:l.receivedState};};
    const common={poId:v.poId,sourceRevision:v.sourceRevision,observedAt:v.observedAt};
    let data;
    if(detail){
      need(['OPEN','RECEIVED','CLOSED'].includes(v.status)&&sameIds(raw.lines,v.lines,'lineId'),'PO_COVERAGE_OR_STATUS');
      data={...common,supplierId:v.supplierId,outletId:v.scope.outletId,status:v.status,lines:v.lines.map(l=>{
        const projected=line(l),ordered=decimal(l.ordered),qty=stateQuantity(l);
        need(qty===null||qty<=ordered,'OVERRECEIPT');
        need(Object.hasOwn(l,'supplierSku')&&(l.supplierSku===null||text(l.supplierSku)),'SUPPLIER_SKU_INVALID');
        return {...projected,lineId:l.lineId,ordered:l.ordered,supplierSku:l.supplierSku};
      })};
    } else {
      need(Array.isArray(raw.deliveries)&&sameIds(raw.deliveries.map(d=>d.raw),v.deliveries,'deliveryId'),'DELIVERY_COVERAGE');
      const global=new Set();let count=0;
      data={...common,deliveries:v.deliveries.map(d=>{
        ref(d);need(d.outletId===v.scope.outletId,'DELIVERY_SCOPE_MISMATCH');
        const source=raw.deliveries.find(x=>x.raw.id===d.deliveryId);
        need(sameIds(source.lines,d.lines,'deliveryLineId'),'DELIVERY_COVERAGE');
        return {deliveryId:d.deliveryId,outletId:d.outletId,lines:d.lines.map(l=>{
          need(++count<=20000&&id(l.poLineId)&&!global.has(l.deliveryLineId),'DELIVERY_LINE_DUPLICATE_OR_INVALID');global.add(l.deliveryLineId);
          return {...line(l),deliveryLineId:l.deliveryLineId,poLineId:l.poLineId};
        })};
      })};
    }
    // Coverage is not quantity verification or available allocation capacity.
    // Core owns final scoped disclosure; internal evidence never crosses its schema.
    return immutable({verified:true,revision:authority.scope.revision,complete:v.complete,observedAt:v.observedAt,data});
  }
  // List admission is opt-in. The whole query universe must already be authorized
  // by Security before Core fetches it; this callback is only source admission.
  // No cross-outlet filtering, inferred completeness, or quantity authority.
  async function admitList({operation,input,raw,authority}={}) {
    need(operation==='purchaseOrder.list'&&input&&Object.getPrototypeOf(input)===Object.prototype&&Reflect.ownKeys(input).length===0&&text(authority?.binding)&&authority?.scope?.environment==='test'&&sameAuthorityScope(authority.scope,authority.scope),'INVALID_LIST_TARGET');
    need(uniqueIds(raw,'id'),'LIST_RAW_IDENTITY_INVALID');
    const digest=await fingerprint(raw);need(text(digest),'RAW_FINGERPRINT_INVALID');
    const o=await readListObservation({operation,input:{},rawDigest:digest,authority});
    need(o?.verified===true&&o.operation===operation&&o.input&&Object.getPrototypeOf(o.input)===Object.prototype&&Reflect.ownKeys(o.input).length===0&&o.binding===authority.binding&&sameAuthorityScope(o.scope,authority.scope)&&o.rawDigest===digest,'LIST_OBSERVATION_UNAVAILABLE');
    const v=o.observation,now=clock();
    const fresh=t=>utc(t)&&Date.parse(t)<=now&&now-Date.parse(t)<=maxObservationAgeMs;
    need(Number.isSafeInteger(now)&&v?.available===true&&typeof v.complete==='boolean'&&id(v.scope?.providerAccount)&&exactScope(v.scope,{tenant:authority.scope.tenant,environment:'test',providerAccount:v.scope.providerAccount,outletId:authority.scope.location})&&v.sourceRef===authority.scope.sourceRef&&text(v.sourceRevision)&&text(v.evidenceRef)&&fresh(v.observedAt),'LIST_SCOPE_OR_TIME');
    // Every raw provider-exact row must have exactly one independently mapped header.
    // Account-wide raw results spanning multiple outlets remain unavailable until
    // Core and Security agree an independently scoped collection contract.
    need(sameIds(raw,v.rows,'providerId')&&uniqueIds(v.rows,'poId'),'LIST_COVERAGE_OR_IDENTITY');
    const refs=new Set([v.evidenceRef]);
    const data=v.rows.map(row=>{
      need(row.mappingVerified===true&&exactScope(row.scope,v.scope)&&row.outletId===v.scope.outletId&&id(row.supplierId)&&['OPEN','RECEIVED','CLOSED','CANCELLED'].includes(row.status)&&text(row.sourceRevision)&&fresh(row.observedAt)&&row.observedAt<=v.observedAt,'LIST_ROW_SCOPE_OR_TIME');
      need(text(row.evidenceRef)&&!refs.has(row.evidenceRef),'SOURCE_ASSOCIATION_AMBIGUOUS');refs.add(row.evidenceRef);
      return {poId:row.poId,supplierId:row.supplierId,outletId:row.outletId,status:row.status,sourceRevision:row.sourceRevision,observedAt:row.observedAt};
    });
    return immutable({verified:true,revision:authority.scope.revision,complete:v.complete,observedAt:v.observedAt,data});
  }
  const admissions=Object.fromEntries(ops.map(op=>[op,q=>{need(q?.operation===op,'OPERATION_MISMATCH');return admit(q);}]));
  if(readListObservation)admissions['purchaseOrder.list']=admitList;
  return Object.freeze({admissions:Object.freeze(admissions),mappings:Object.freeze(Object.fromEntries(ops.map(op=>[op,q=>{need(q?.operation===op,'OPERATION_MISMATCH');return mapping(q);}]))) });
}

// January 1.0 request-local bridge. Core owns capture and the final HTTP fence;
// Purchasing requires independent source proof in addition to retrieval.
export function createPurchaseOrderReceiptEvidenceForRequest({authorizeProjection,readRetrievalReceipt,readMapping,readObservation,readListObservation,fingerprint,clock=Date.now,maxObservationAgeMs}={}) {
  if([authorizeProjection,readRetrievalReceipt,readMapping,readObservation,fingerprint,clock].some(f=>typeof f!=='function'))throw TypeError('Request-bound receipt and projection dependencies required');
  let phase='new',pinned=null,identity=null,proof=null,approved=null;
  const close=()=>{phase='closed';pinned=identity=proof=approved=null;};
  const digest=async v=>{const d=await fingerprint(v);need(typeof d==='string'&&/^[a-f0-9]{64}$/.test(d),'FINGERPRINT_INVALID');return d;};
  const equal=async(a,b)=>(await digest(a))===(await digest(b));
  const fresh=t=>{const now=clock();return Number.isSafeInteger(now)&&utc(t)&&Date.parse(t)<=now&&now-Date.parse(t)<=maxObservationAgeMs;};
  const clone=v=>structuredClone(v);
  async function retrieval(q,providerInput){
    const input=q.operation==='purchaseOrder.list'?{}:{id:q.canonicalId};
    const query={operation:q.operation,input,scope:q.authority.scope,rawDigest:q.rawDigest};
    const r=await readRetrievalReceipt(clone(query));
    need(r&&r.operation===q.operation&&r.binding===q.authority.binding&&await equal(r.scope,q.authority.scope)&&await equal(r.input,input)&&await equal(r.providerInput,providerInput)&&r.rawDigest===q.rawDigest&&fresh(r.retrievedAt)&&Array.isArray(r.attemptedPathDigests)&&r.attemptedPathDigests.length>=1&&r.attemptedPathDigests.length<=60&&r.attemptedPathDigests.every(d=>typeof d==='string'&&/^[a-f0-9]{64}$/.test(d)),'RETRIEVAL_UNAVAILABLE');
    return clone(r);
  }
  async function observe(q,reader){
    need(phase==='admitting'&&proof===null,'REQUEST_REUSE');
    const list=q.operation==='purchaseOrder.list';
    if(!list)need(pinned&&await equal(q.mapping,pinned.mapping)&&await equal(q.authority,pinned.authority),'MAPPING_CHANGED');
    const providerInput=list?{}:{id:q.providerId};
    const r=await retrieval(q,providerInput);
    const request=clone({...q,retrieval:r});
    const o=clone(await reader(clone(request)));
    need(o?.verified===true,'INDEPENDENT_OBSERVATION_REQUIRED');
    proof={request,reader,hash:await digest(o),retrieval:r,providerInput,observedAt:o.observation?.observedAt};
    return o;
  }
  const base=createPurchaseOrderReceiptEvidence({readMapping,readObservation:q=>observe(q,readObservation),...(readListObservation===undefined?{}:{readListObservation:q=>observe(q,readListObservation)}),fingerprint,clock,maxObservationAgeMs});
  if(readListObservation!==undefined&&typeof readListObservation!=='function')throw TypeError('Trusted list observation reader required');
  const mappings=Object.fromEntries(Object.entries(base.mappings).map(([op,map])=>[op,async q=>{
    try{
      need(phase==='new','REQUEST_REUSE');phase='mapping';
      const mapping=await map(q);need(phase==='mapping','REQUEST_REUSE');
      pinned={mapping:clone(mapping),authority:clone(q.authority),query:clone(q)};phase='mapped';return mapping;
    }catch(e){close();throw e;}
  }]));
  const admissions=Object.fromEntries(Object.entries(base.admissions).map(([op,admit])=>[op,async q=>{
    try{
      need(phase===(op==='purchaseOrder.list'?'new':'mapped'),'REQUEST_REUSE');phase='admitting';
      identity=clone({operation:q.operation,input:q.input,authority:q.authority});
      const value=await admit(q);need(phase==='admitting'&&proof&&fresh(proof.observedAt),'OBSERVATION_UNAVAILABLE');
      need(await authorizeProjection(clone({...identity,...value}))===true,'PROJECTION_DENIED');
      need(phase==='admitting'&&fresh(proof.observedAt)&&fresh(proof.retrieval.retrievedAt),'OBSERVATION_UNAVAILABLE');
      approved=clone({revision:value.revision,complete:value.complete,observedAt:value.observedAt,data:value.data});phase='approved';return value;
    }catch(e){close();throw e;}
  }]));
  // Core must route its final domain fence here after scoped disclosure. No
  // second policy decision, provider retrieval or PIN verification occurs.
  async function confirmDisclosure(q){
    try{
      need(phase==='approved','REQUEST_REUSE');phase='confirming';
      need(await equal({operation:q.operation,input:q.input,authority:q.authority},identity)&&await equal(q.projection,approved),'PROJECTION_CHANGED');
      need(fresh(proof.observedAt)&&await equal(await retrieval(proof.request,proof.providerInput),proof.retrieval),'RETRIEVAL_UNAVAILABLE');
      if(pinned)need(await equal(await base.mappings[pinned.query.operation](clone(pinned.query)),pinned.mapping),'MAPPING_CHANGED');
      const current=await proof.reader(clone(proof.request));
      need(current?.verified===true&&await digest(current)===proof.hash&&fresh(proof.observedAt)&&fresh(proof.retrieval.retrievedAt),'OBSERVATION_CHANGED');
      if(identity.operation==='purchaseOrder.list')need(current.observation.rows.every(row=>fresh(row.observedAt)),'OBSERVATION_CHANGED');
      need(phase==='confirming','REQUEST_REUSE');return true;
    }catch{return false;}finally{close();}
  }
  return Object.freeze({admissions:Object.freeze(admissions),mappings:Object.freeze(mappings),confirmDisclosure,close});
}
