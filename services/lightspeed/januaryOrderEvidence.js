// Unmounted candidate. No provider client, credentials, authorization evaluator,
// persistence, stock movement or payment execution. Trusted server composition only.
const admissionOps = ['customer.search','customer.read','customer.credit','sale.search','sale.read','fulfillment.read'];
const mappingOps = ['customer.read','customer.credit','sale.search.customer','sale.read','fulfillment.read'];
const scopeKeys = ['tenant','environment','location','sourceRef','revision'];
const id = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(v);
const text = v => typeof v === 'string' && v.trim().length > 0 && v.length <= 256 && !/[\u0000-\u001f\u007f]/u.test(v);
const utc = v => typeof v === 'string' && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
const decimal = v => typeof v === 'string' && /^-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,8})?$/.test(v);
const nonnegative = v => decimal(v) && !v.startsWith('-');
const obj = v => v !== null && typeof v === 'object' && !Array.isArray(v) && [Object.prototype,null].includes(Object.getPrototypeOf(v));
const exact = (v, keys) => obj(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v,k));
const copy = v => structuredClone(v);
const freeze = v => { if(v && typeof v === 'object'){ Object.values(v).forEach(freeze); Object.freeze(v); } return v; };
const sameScope = (a,b) => exact(a,scopeKeys) && exact(b,scopeKeys) && scopeKeys.every(k => text(a[k]) && a[k] === b[k]);
const fail = () => { throw Error('Customer/sales evidence unavailable'); };
const require = v => { if(!v) fail(); };
const unique = (rows,key) => Array.isArray(rows) && rows.length <= 500 && rows.every(x=>id(x?.[key])) && new Set(rows.map(x=>x[key])).size===rows.length;
const rawObject = raw => { const row = obj(raw) && Object.hasOwn(raw,'data') ? raw.data : raw; require(obj(row)); return row; };
// Only the explicit associations already used by customerSalesEvidence.js.
// Missing parent is not proof of identity, and contradictory aliases are refused.
function association(row,key,nested) {
  const a=[];
  if(Object.hasOwn(row,key)) a.push(row[key]);
  if(Object.hasOwn(row,nested)) { const n=row[nested]; require(n===null || obj(n)&&Object.hasOwn(n,'id')); a.push(n===null?null:n.id); }
  require(a.length>0 && a.every(x=>x===null||id(x)) && new Set(a).size===1);
  return a[0];
}
function projection(op,d,complete,meta){
  if(op==='customer.search'||op==='customer.read'){
    const one=x=>{require(obj(x)&&id(x.customerId)&&text(x.name));return {customerId:x.customerId,name:x.name}};
    if(op==='customer.read')return one(d);
    require(unique(d,'customerId'));return d.map(one);
  }
  if(op==='customer.credit'){
    require(obj(d)&&id(d.customerId)&&['VERIFIED','UNKNOWN','UNAVAILABLE'].includes(d.balanceStatus)&&Object.hasOwn(d,'balance'));
    if(d.balanceStatus==='VERIFIED'){
      require(obj(d.balance)&&decimal(d.balance.amount)&&/^[A-Z]{3}$/.test(d.balance.currency)&&text(d.balance.basis));
      return {customerId:d.customerId,balanceStatus:complete?'VERIFIED':'UNKNOWN',balance:complete?{amount:d.balance.amount,currency:d.balance.currency,basis:d.balance.basis}:null,...meta};
    }
    require(!complete&&d.balance===null);return {customerId:d.customerId,balanceStatus:d.balanceStatus,balance:null,...meta};
  }
  if(op==='sale.search'||op==='sale.read'){
    const one=x=>{require(obj(x)&&id(x.saleId)&&Object.hasOwn(x,'customerId')&&(x.customerId===null||id(x.customerId))&&text(x.status));return {saleId:x.saleId,customerId:x.customerId,status:x.status}};
    if(op==='sale.search'){
      require(unique(d,'saleId'));return d.map(x=>{require(text(x.state)&&(x.invoiceNumber===null||text(x.invoiceNumber)));return {...one(x),state:x.state,invoiceNumber:x.invoiceNumber}});
    }
    const a=one(d);require(unique(d.lines,'lineId'));
    return {...a,...meta,lines:d.lines.map(x=>{require(id(x.productId)&&Object.hasOwn(x,'variantId')&&(x.variantId===null||id(x.variantId))&&text(x.unit)&&Object.hasOwn(x,'quantity')&&(x.quantity===null?!complete:decimal(x.quantity)));return {lineId:x.lineId,productId:x.productId,variantId:x.variantId,quantity:x.quantity,unit:x.unit}})};
  }
  require(op==='fulfillment.read'&&unique(d,'fulfillmentId'));
  return d.map(x=>{require(id(x.saleId)&&text(x.status)&&Object.hasOwn(x,'pickedUpQuantity')&&(x.pickedUpQuantity===null||nonnegative(x.pickedUpQuantity)&&text(x.unit)));return {fulfillmentId:x.fulfillmentId,saleId:x.saleId,status:x.status,pickedUpQuantity:x.pickedUpQuantity,unit:x.pickedUpQuantity===null?null:x.unit,...meta}});
}
// readObservation is an independently commissioned domain evidence producer,
// not a flag inferred from raw. It must attest normalized fields, line identities,
// units, coverage, source revision and time and bind them to the exact raw digest.
// No vendor alias/quantity/coverage is invented here.
export function createJanuaryOrderEvidence({fingerprint,readMapping,readObservation,authorizeProjection}={}){
  if(![fingerprint,readMapping,readObservation,authorizeProjection].every(f=>typeof f==='function'))throw TypeError('Trusted evidence dependencies required');
  async function map(q){
    require(mappingOps.includes(q.operation)&&id(q.canonicalId)&&q.authority&&text(q.authority.binding)&&q.authority.scope?.environment==='test'&&sameScope(q.authority.scope,q.authority.scope));
    const scope=freeze(copy(q.authority.scope));
    const m=await readMapping({operation:q.operation,canonicalId:q.canonicalId,scope});
    require(m?.verified===true&&sameScope(m.scope,scope)&&m.canonicalId===q.canonicalId&&id(m.providerId));
    return {verified:true,canonicalId:q.canonicalId,providerId:m.providerId,revision:scope.revision};
  }
  async function resolve(operation,canonicalId,authority){return (await map({operation,canonicalId,authority})).providerId}
  async function customerMatches(canonicalId,providerId,authority){
    if(canonicalId===null){require(providerId===null);return;}
    require(providerId!==null&&await resolve('customer.read',canonicalId,authority)===providerId);
  }
  async function admit(q){
    require(admissionOps.includes(q.operation)&&q.authority?.scope?.environment==='test'&&text(q.authority.binding)&&sameScope(q.authority.scope,q.authority.scope));
    const operation=q.operation,authority=freeze(copy(q.authority)),scope=authority.scope,input=freeze(copy(q.input)),raw=freeze(copy(q.raw));
    const rawDigest=fingerprint(raw);
    const e=freeze(copy(await readObservation({operation:operation,input,raw,rawDigest,scope})));
    require(e?.verified===true&&sameScope(e.scope,scope)&&e.rawDigest===rawDigest&&e.operation===operation&&fingerprint(e.input)===fingerprint(input)&&text(e.sourceRevision)&&utc(e.observedAt)&&typeof e.complete==='boolean');
    const {sourceRevision,observedAt,complete}=e;
    const data=projection(operation,copy(e.data),complete,{sourceRevision,observedAt});
    if(operation==='customer.read'){
      require(data.customerId===input.id&&rawObject(raw).id===await resolve('customer.read',input.id,authority));
    }else if(operation==='customer.credit'){
      const row=rawObject(raw);require(data.customerId===input.id&&association(row,'customer_id','customer')===await resolve('customer.credit',input.id,authority));
      if(Object.hasOwn(row,'amount')&&Object.hasOwn(row,'balance'))require(row.amount===row.balance);
      // When the established raw amount field is present, its exact value must
      // agree with the admitted evidence. An unverified alias is not authority.
      if(e.data.balanceStatus==='VERIFIED')require(Object.hasOwn(row,'amount')&&decimal(row.amount)&&row.amount===e.data.balance.amount);
      if(e.data.balanceStatus==='VERIFIED'&&Object.hasOwn(row,'currency'))require(row.currency===e.data.balance.currency);
    }else if(operation==='sale.read'){
      const row=rawObject(raw);require(data.saleId===input.id&&row.id===await resolve('sale.read',input.id,authority));
      await customerMatches(data.customerId,association(row,'customer_id','customer'),authority);
    }else if(operation==='customer.search'||operation==='sale.search'){
      require(Array.isArray(raw)&&raw.length===data.length&&data.length<=input.limit&&unique(raw,'id'));
      const op=operation==='customer.search'?'customer.read':'sale.read';
      const seen=new Set();
      for(const x of data){const pid=await resolve(op,op==='customer.read'?x.customerId:x.saleId,authority);const row=raw.find(r=>r.id===pid);require(row&&!seen.has(pid));seen.add(pid);
        if(op==='sale.read'){
          await customerMatches(x.customerId,association(row,'customer_id','customer'),authority);
          require((input.customerId===undefined||x.customerId===input.customerId)&&(input.invoiceNumber===undefined||x.invoiceNumber===input.invoiceNumber)&&(input.state===undefined||x.state===input.state));
          if(Object.hasOwn(row,'invoice_number'))require(row.invoice_number===x.invoiceNumber);
          if(input.state!==undefined){const states=[row.state,row.status].filter(v=>v!==undefined&&v!==null);require(states.length>0&&states.every(v=>v===input.state));}
        }
      }
    }else{
      const parent=await resolve('fulfillment.read',input.id,authority);
      require(Array.isArray(raw)&&raw.length===data.length&&unique(raw,'id'));
      // Current reader's row.saleId may be a fallback. Require explicit raw parent.
      for(const row of raw){require(obj(row.raw)&&row.raw.id===row.id&&association(row.raw,'sale_id','sale')===parent);}
      // Fulfillment identifiers currently remain provider-exact. Canonical aliases
      // require separately allocated mapping and must not be inferred.
      require(data.every(x=>x.saleId===input.id&&raw.some(r=>r.id===x.fulfillmentId)));
    }
    const admitted=freeze({verified:true,revision:scope.revision,complete,observedAt,data});
    require(await authorizeProjection({authority,operation:operation,input,projection:admitted})===true);
    return admitted;
  }
  return Object.freeze({admissions:Object.freeze(Object.fromEntries(admissionOps.map(op=>[op,q=>{require(q.operation===op);return admit(q)}]))),mappings:Object.freeze(Object.fromEntries(mappingOps.map(op=>[op,q=>{require(q.operation===op);return map(q)}])))});
}

// Bridge to the existing flat Security request-bound projection callback.
// The host constructs this once per request with the same bound authority used
// by Core. No session lookup, policy loading, or alternative decision here.
export function createJanuaryOrderEvidenceForRequest({requestAuthority,...dependencies}={}){
  if(typeof requestAuthority?.authorizeProjection!=='function'||Object.hasOwn(dependencies,'authorizeProjection'))throw TypeError('One request-bound projection authority required');
  const authorize=requestAuthority.authorizeProjection.bind(requestAuthority);
  return createJanuaryOrderEvidence({...dependencies,authorizeProjection:({authority,operation,input,projection})=>authorize({authority,operation,input,...projection})});
}

// C5 customer search/detail only. Existing Core transport, Security callback,
// and independently maintained source/mapping readers are supplied by the host.
// No new route, credentials, customer enrichment or writes.
const c5Normalize=s=>typeof s==='string'?s.trim().replace(/\s+/g,' ').toLowerCase():null;
const c5Phone=s=>typeof s==='string'&&/^[+()\d\s.-]+$/.test(s)?s.replace(/\D/g,''):null;
export function classifyJanuaryCustomerQuery(q){
  require(text(q));const v=q.trim();
  if(v.includes('@')){require(/^[^\s@]+@[^\s@]+$/.test(v));return 'email'}
  if(/^[+()\d\s.-]{7,}$/.test(v)){require(c5Phone(v).length>=7);return 'phone'}
  return 'name';
}
function c5Name(row){
  const parts=[row.first_name,row.last_name].filter(x=>x!==undefined&&x!==null&&x!=='');
  require(parts.every(text));const combined=parts.join(' ').trim();
  if(Object.hasOwn(row,'name')&&row.name!==null&&row.name!==''){
    require(text(row.name)&&(!combined||c5Normalize(row.name)===c5Normalize(combined)));return row.name.trim();
  }
  require(text(combined));return combined;
}
function c5Match(row,q,field,name){
  const v=c5Normalize(q);
  if(field==='email')return text(row.email)&&c5Normalize(row.email)===v;
  if(field==='phone')return [row.phone,row.mobile].some(x=>c5Phone(x)===c5Phone(q));
  const [first,...last]=v.split(' '),parts=c5Normalize(name).split(' ');
  const given=c5Normalize(row.first_name)??parts[0],family=c5Normalize(row.last_name)??parts.slice(1).join(' ');
  return given.startsWith(first)&&(!last.length||family.startsWith(last.join(' ')));
}
export function createJanuaryCustomerSearchDomain({fingerprint,readRetrievalReceipt,readSourceProof,readMapping,resolveCanonical,authorizeProjection,clock=Date.now,maxAgeMs=300000}={}){
  if(![fingerprint,readRetrievalReceipt,readSourceProof,readMapping,resolveCanonical,authorizeProjection,clock].every(f=>typeof f==='function')||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<1||maxAgeMs>3600000)throw TypeError('Explicit current customer evidence dependencies required');
  const snap=x=>freeze(copy(x)),same=(a,b)=>fingerprint(a)===fingerprint(b);
  let pinned=null,closed=false,started=false;
  const close=()=>{closed=true;pinned=null};
  const current=()=>{require(!closed);const now=clock();require(Number.isSafeInteger(now));return now};
  // Source age must still be valid after asynchronous mapping and permission reads.
  const confirmFresh=(observedAt,retrievedAt)=>{const now=current(),observed=Date.parse(observedAt),retrieved=Date.parse(retrievedAt);require(observed<=retrieved&&retrieved<=now&&now-observed<=maxAgeMs)};
  function authorityOK(a){return exact(a,['binding','scope'])&&text(a.binding)&&a.scope.environment==='test'&&sameScope(a.scope,a.scope)}
  async function mapped(canonicalId,authority){
    current();require(id(canonicalId)&&authorityOK(authority));
    const scope=authority.scope,m=snap(await readMapping({operation:'customer.read',canonicalId,scope}));
    require(m?.verified===true&&sameScope(m.scope,scope)&&m.canonicalId===canonicalId&&id(m.providerId));
    return m.providerId;
  }
  async function candidate(row,authority){
    require(obj(row)&&id(row.id));const scope=authority.scope;
    const m=snap(await resolveCanonical({type:'customer',providerId:row.id,scope}));
    require(m?.verified===true&&m.type==='customer'&&m.providerId===row.id&&id(m.canonicalId)&&sameScope(m.scope,scope));
    require(await mapped(m.canonicalId,authority)===row.id);
    return {customerId:m.canonicalId,name:c5Name(row)};
  }
  async function observe({operation,input,authority,raw}){
    const now=current();require(authorityOK(authority));
    const searching=operation==='customer.search';require(searching||operation==='customer.read');
    require(searching?exact(input,['q','limit'])&&Number.isInteger(input.limit)&&input.limit>=1&&input.limit<=100:exact(input,['id'])&&id(input.id));
    const searchField=searching?classifyJanuaryCustomerQuery(input.q):null,scope=authority.scope,rawDigest=fingerprint(raw);
    const retrieval=snap(await readRetrievalReceipt({operation,input,scope,rawDigest}));
    require(retrieval&&retrieval.operation===operation&&same(retrieval.input,input)&&sameScope(retrieval.scope,scope)&&retrieval.binding===authority.binding&&retrieval.rawDigest===rawDigest&&utc(retrieval.retrievedAt)&&Date.parse(retrieval.retrievedAt)<=now&&now-Date.parse(retrieval.retrievedAt)<=maxAgeMs&&Array.isArray(retrieval.attemptedPathDigests)&&retrieval.attemptedPathDigests.length>=1&&retrieval.attemptedPathDigests.length<=60&&retrieval.attemptedPathDigests.every(text));
    const providerInput=searching?input:{id:await mapped(input.id,authority)};
    require(same(retrieval.providerInput,providerInput));
    const retrievalDigest=fingerprint(retrieval);
    // Must resolve a separate current source record, not mint proof from this query.
    const proof=snap(await readSourceProof({operation,input,scope,binding:authority.binding,searchField,rawDigest,retrievalDigest}));
    require(proof?.verified===true&&proof.operation===operation&&same(proof.input,input)&&sameScope(proof.scope,scope)&&proof.binding===authority.binding&&proof.searchField===searchField&&proof.rawDigest===rawDigest&&proof.retrievalDigest===retrievalDigest&&text(proof.sourceRevision)&&utc(proof.observedAt)&&Date.parse(proof.observedAt)<=Date.parse(retrieval.retrievedAt)&&now-Date.parse(proof.observedAt)<=maxAgeMs&&typeof proof.complete==='boolean');
    let data,complete=proof.complete;
    if(searching){
      require(unique(raw,'id'));const rows=[];
      for(const row of raw){const c=await candidate(row,authority);require(c5Match(row,input.q,searchField,c.name));rows.push(c)}
      require(unique(rows,'customerId'));complete=complete&&rows.length<=input.limit;data=rows.slice(0,input.limit);
    }else{
      const row=rawObject(raw);data=await candidate(row,authority);require(data.customerId===input.id&&row.id===providerInput.id);
      // An explicit selection is a detail read of that exact canonical ID,
      // not a unique result inferred from a search or a lookup-time write.
    }
    confirmFresh(proof.observedAt,retrieval.retrievedAt);return snap({proofDigest:fingerprint(proof),retrievalDigest,retrievedAt:retrieval.retrievedAt,projection:{revision:scope.revision,complete,observedAt:proof.observedAt,data}});
  }
  async function admit(q){
    try{
      current();require(!started);started=true;const request=snap(q),first=await observe(request);
      require(await authorizeProjection({authority:request.authority,operation:request.operation,input:request.input,verified:true,...first.projection})===true);
      confirmFresh(first.projection.observedAt,first.retrievedAt);pinned={request,first};return snap({verified:true,...first.projection});
    }catch{close();fail()}
  }
  return Object.freeze({
    admissions:Object.freeze(Object.fromEntries(['customer.search','customer.read'].map(op=>[op,q=>{require(q.operation===op);return admit(q)}]))),
    mappings:Object.freeze({'customer.read':async q=>{require(q.operation==='customer.read');return {verified:true,canonicalId:q.canonicalId,providerId:await mapped(q.canonicalId,q.authority),revision:q.authority.scope.revision}}}),
    async confirmDisclosure(q){
      try{
        current();require(pinned&&q.operation===pinned.request.operation&&same(q.input,pinned.request.input)&&same(q.authority,pinned.request.authority)&&same(q.projection,pinned.first.projection));
        const latest=await observe(pinned.request);
        require(same(latest,pinned.first));return true;
      }catch{return false}finally{close()}
    },close
  });
}

// Bridge independent reviewed source records to the request-local Core receipt.
// readCurrent is an owner-maintained source reader, not a provider callback or
// a proof factory that copies the requested digest. No persistent PII is logged.
export function createJanuaryCustomerSourceProof({fingerprint,readCurrent,readRetrievalReceipt}={}){
  if(![fingerprint,readCurrent,readRetrievalReceipt].every(f=>typeof f==='function'))throw TypeError('Independent reviewed source reader required');
  const same=(a,b)=>fingerprint(a)===fingerprint(b),snap=x=>freeze(copy(x));
  return async q=>{
    try{
      const {operation,input,scope,binding,searchField,rawDigest,retrievalDigest}=snap(q);
      require(['customer.search','customer.read'].includes(operation)&&sameScope(scope,scope)&&scope.environment==='test'&&text(binding)&&text(rawDigest)&&text(retrievalDigest));
      require(operation==='customer.search'?searchField===classifyJanuaryCustomerQuery(input.q):searchField===null&&id(input.id));
      // Independent source selection receives the exact query/scope, not the
      // retrieved digest, binding or proof requested by the consumer.
      const source=snap(await readCurrent({operation,input,scope,searchField}));
      require(source?.verified===true&&source.operation===operation&&same(source.input,input)&&sameScope(source.scope,scope)&&source.searchField===searchField&&text(source.sourceRevision)&&utc(source.observedAt)&&typeof source.complete==='boolean'&&source.rawDigest===rawDigest);
      const retrieval=snap(await readRetrievalReceipt({operation,input,scope,rawDigest}));
      require(retrieval&&retrieval.binding===binding&&fingerprint(retrieval)===retrievalDigest&&same(retrieval.providerInput,source.providerInput)&&source.rawDigest===retrieval.rawDigest&&Date.parse(source.observedAt)<=Date.parse(retrieval.retrievedAt));
      // Same current record is independently read again at final disclosure.
      return snap({verified:true,operation,input,scope,binding,searchField,rawDigest,retrievalDigest,sourceRevision:source.sourceRevision,observedAt:source.observedAt,complete:source.complete});
    }catch{return null}
  };
}

// January F18 business linkage: normalize existing staging/map/association
// readers at the host boundary. No new database, bot, credential or grant.
// All IDs are literal strings. All results are internal, not a public C5 route.
const discordId=v=>typeof v==='string'&&/^[1-9]\d{16,19}$/.test(v)&&BigInt(v)<=18446744073709551615n;
const linkId=v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(v);
const linkEmail=v=>typeof v==='string'&&/^[^\s@]+@[^\s@]+$/.test(v.trim())?v.trim().toLowerCase():null;
const linkPhone=v=>typeof v==='string'&&/^[+()\d\s.-]+$/.test(v)&&v.replace(/\D/g,'').length>=7?v.replace(/\D/g,''):null;
const linkPurposes=['order-ready','order-confirmation','preorder-confirmation'];
// Independent host evidence separates fictional rehearsals and migrated-store
// identities. Never infer cohort from name, contact, or an RMS map row alone.
function discordCohort(c){
  return exact(c,['kind','migrationState','evidenceId'])&&['fixture','store'].includes(c.kind)&&['pending','complete'].includes(c.migrationState)&&linkId(c.evidenceId);
}
function sameDiscordCohort(a,b){return discordCohort(a)&&discordCohort(b)&&a.kind===b.kind&&a.migrationState===b.migrationState&&a.evidenceId===b.evidenceId}
function discordSnapshot(s,scope,now,maxAgeMs){
  require(s?.verified===true&&s.complete===true&&sameScope(s.scope,scope)&&scope.environment==='test'&&text(s.sourceRevision)&&utc(s.observedAt)&&Date.parse(s.observedAt)<=now&&now-Date.parse(s.observedAt)<=maxAgeMs);
  require(discordCohort(s.cohort)&&s.cohort.migrationState==='complete');
  for(const k of ['customers','rmsMappings','staging','links','consents'])require(Array.isArray(s[k])&&s[k].length<=100000);
  const customers=new Map(),rms=new Map(),rmsReverse=new Set(),staged=new Map(),linkRows=new Map(),byDiscord=new Map();
  for(const c of s.customers){require(id(c.customerId)&&!customers.has(c.customerId)&&c.verified===true&&(s.cohort.kind==='fixture'?c.origin==='fixture':['rms-migrated','store-created'].includes(c.origin)));customers.set(c.customerId,c)}
  for(const m of s.rmsMappings){require(linkId(m.rmsCustomerId)&&customers.has(m.customerId)&&m.verified===true&&!rms.has(m.rmsCustomerId)&&!rmsReverse.has(m.customerId));rms.set(m.rmsCustomerId,m.customerId);rmsReverse.add(m.customerId)}
  if(s.cohort.kind==='store'){
    // Every migrated customer has its independently verified RMS map. New
    // store customers have separately admitted provenance, not invented RMS IDs.
    for(const c of customers.values())require(c.origin==='rms-migrated'?rmsReverse.has(c.customerId):!rmsReverse.has(c.customerId));
  }
  for(const row of s.staging){require(linkId(row.sourceRef)&&!staged.has(row.sourceRef)&&typeof row.active==='boolean'&&(row.discordUserId===null||discordId(row.discordUserId)));staged.set(row.sourceRef,row)}
  for(const l of s.links){require(customers.has(l.customerId)&&discordId(l.discordUserId)&&linkId(l.evidenceId)&&['verified','unverified','revoked'].includes(l.status));const rows=linkRows.get(l.customerId)??[];rows.push(l);linkRows.set(l.customerId,rows);const reverse=byDiscord.get(l.discordUserId)??[];reverse.push(l);byDiscord.set(l.discordUserId,reverse)}
  for(const c of s.consents){require(customers.has(c.customerId)&&c.channel==='discord'&&linkPurposes.includes(c.purpose)&&['opt-in','opt-out','unknown'].includes(c.status)&&linkId(c.evidenceId))}
  return {customers,rms,staged,linkRows,byDiscord};
}
function currentDiscordLink(index,customerId){
  const rows=index.linkRows.get(customerId)??[];
  if(!rows.length||rows.some(l=>l.status!=='verified'))return null;
  const ids=new Set(rows.map(l=>l.discordUserId));if(ids.size!==1)return null;
  const recipient=rows[0].discordUserId,reverse=index.byDiscord.get(recipient)??[];
  return reverse.length&&reverse.every(l=>l.customerId===customerId&&l.status==='verified')?{recipient,evidenceIds:[...new Set(rows.map(l=>l.evidenceId))].sort()}:null;
}
// Read-only reconciliation preview. Existing verified links are preserved;
// even two exact contact matches are proposals, not evidence of account control.
// A verified historical RMS mapping is used only after independent row evidence.
export function planJanuaryDiscordReconciliation({snapshot,scope,now,maxAgeMs=300000}={}){
  require(Number.isSafeInteger(now)&&Number.isSafeInteger(maxAgeMs)&&maxAgeMs>0&&maxAgeMs<=3600000);
  const s=freeze(copy(snapshot)),index=discordSnapshot(s,scope,now,maxAgeMs),groups=new Map(),out=[];
  const emails=new Map(),phones=new Map();
  const add=(m,k,v)=>{if(k){const a=m.get(k)??[];a.push(v);m.set(k,a)}};
  for(const c of index.customers.values()){add(emails,linkEmail(c.email),c.customerId);add(phones,linkPhone(c.phone),c.customerId)}
  for(const row of index.staged.values())if(row.active&&row.discordUserId)add(groups,row.discordUserId,row.sourceRef);
  for(const row of index.staged.values()){
    if(!row.active)continue;
    const result={sourceRef:row.sourceRef,state:'review',customerId:null};
    const finish=(state,customerId=null)=>out.push({...result,state,customerId});
    if(!row.discordUserId){finish('missing-discord');continue}
    if(groups.get(row.discordUserId).length!==1){finish('duplicate-discord');continue}
    const reverse=index.byDiscord.get(row.discordUserId)??[];
    if(reverse.length){
      const c=reverse[0].customerId;
      const link=currentDiscordLink(index,c);
      if(link?.recipient!==row.discordUserId){finish('link-conflict');continue}
      // A changed independently reviewed association cannot overwrite history.
      if(row.reviewedCustomerId!=null&&row.reviewedCustomerId!==c||row.reviewedRmsCustomerId!=null&&index.rms.get(row.reviewedRmsCustomerId)!==c){finish('link-conflict');continue}
      finish('preserve',c);continue;
    }
    let reviewed=null;
    if(row.reviewedCustomerId!=null||row.reviewedRmsCustomerId!=null){
      const c=row.reviewedCustomerId??index.rms.get(row.reviewedRmsCustomerId);
      if(row.associationVerified!==true||!linkId(row.associationEvidenceId)||!customersHas(index,c)||row.reviewedRmsCustomerId!=null&&index.rms.get(row.reviewedRmsCustomerId)!==c){finish('link-conflict');continue}
      reviewed=c;
    }
    const e=emails.get(linkEmail(row.email))??[],p=phones.get(linkPhone(row.phone))??[];
    if(reviewed){
      if(index.linkRows.has(reviewed)||e.length&&!e.includes(reviewed)||p.length&&!p.includes(reviewed)){finish('link-conflict');continue}
      finish('verified-proposal',reviewed);continue;
    }
    if(e.length===1&&p.length===1&&e[0]===p[0]&&!index.linkRows.has(e[0]))finish('contact-review',e[0]);
    else if(e.length||p.length)finish('ambiguous-contact');
    else finish('unmatched');
  }
  // Two distinct incoming Discord IDs proposing one canonical customer
  // must not be applied as independent safe proposals.
  const proposals=new Map();
  for(const x of out)if(['verified-proposal','contact-review'].includes(x.state))add(proposals,x.customerId,x);
  for(const a of proposals.values())if(a.length>1)for(const x of a){x.state='link-conflict';x.customerId=null}
  return freeze({sourceRevision:s.sourceRevision,cohort:s.cohort,rows:out,applyAllowed:false});
}
function customersHas(index,c){return id(c)&&index.customers.has(c)}
// Account verification preparation: proof is issued by approved Security /
// customer verification or staff-assisted verification, never by typed handle,
// form values, member names or a caller-supplied verified boolean.
export function createJanuaryDiscordLinkProposal({readCurrent,readVerification,authorize,fingerprint,clock=Date.now,maxAgeMs=300000}={}){
  if(![readCurrent,readVerification,authorize,fingerprint,clock].every(f=>typeof f==='function')||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<1||maxAgeMs>3600000)throw TypeError('Trusted link dependencies required');
  return async ({context,request}={})=>{
    try{
      require(exact(request,['proofRef'])&&linkId(request.proofRef));
      const q=freeze(copy(request)),a=freeze(copy(await authorize({context,request:q,phase:'before'})));
      require(a?.verified===true&&text(a.binding)&&sameScope(a.scope,a.scope)&&a.scope.environment==='test'&&discordCohort(a.cohort)&&a.cohort.migrationState==='complete');
      async function inspect(){
        const proof=freeze(copy(await readVerification({proofRef:q.proofRef,authority:a}))),now=clock();
        require(proof?.verified===true&&proof.proofRef===q.proofRef&&proof.binding===a.binding&&sameScope(proof.scope,a.scope)&&['self','staff-order'].includes(proof.method)&&id(proof.customerId)&&discordId(proof.discordUserId)&&utc(proof.expiresAt)&&Date.parse(proof.expiresAt)>now&&linkId(proof.evidenceId));
        require(proof.method==='self'?proof.orderId===null:linkId(proof.orderId));
        const s=freeze(copy(await readCurrent({scope:a.scope,customerId:proof.customerId,discordUserId:proof.discordUserId}))),i=discordSnapshot(s,a.scope,now,maxAgeMs);
        require(sameDiscordCohort(a.cohort,s.cohort)&&sameDiscordCohort(proof.cohort,s.cohort)&&i.customers.has(proof.customerId));
        const existing=currentDiscordLink(i,proof.customerId);
        if(i.linkRows.has(proof.customerId)||i.byDiscord.has(proof.discordUserId))require(existing?.recipient===proof.discordUserId);
        // Immutable intent proposal only: actual proof consumption, CAS,
        // uniqueness and audit must be atomic in the existing durable writer.
        return freeze({proofRef:proof.proofRef,customerId:proof.customerId,discordUserId:proof.discordUserId,evidenceId:proof.evidenceId,method:proof.method,orderId:proof.orderId,expiresAt:proof.expiresAt,cohort:s.cohort,sourceRevision:s.sourceRevision,observedAt:s.observedAt,state:existing?'preserve':'proposed',applyAllowed:false});
      }
      const first=await inspect();
      require(await authorize({context,request:q,phase:'proposal',authority:a,proposal:first})===true);
      require(fingerprint(first)===fingerprint(await inspect()));
      return first;
    }catch{return freeze({state:'review',applyAllowed:false})}
  };
}
// Internal notification resolver. The existing notification service owns the
// event, Settings test override, durable claim, allowed mentions and actual send.
// Re-resolve within its final authorized execution; preview is never a send grant.
export function createJanuaryDiscordRecipientResolver({readCurrent,authorize,fingerprint,clock=Date.now,maxAgeMs=300000}={}){
  if(![readCurrent,authorize,fingerprint,clock].every(f=>typeof f==='function')||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<1||maxAgeMs>3600000)throw TypeError('Trusted recipient dependencies required');
  return async ({context,request}={})=>{
    try{
      require(exact(request,['customerId','orderId','eventId','purpose'])&&id(request.customerId)&&linkId(request.orderId)&&linkId(request.eventId)&&linkPurposes.includes(request.purpose));
      const q=freeze(copy(request)),a=freeze(copy(await authorize({context,request:q,phase:'before'})));
      require(a?.verified===true&&a.audience==='notification-service'&&text(a.binding)&&sameScope(a.scope,a.scope)&&a.scope.environment==='test'&&discordCohort(a.cohort)&&a.cohort.migrationState==='complete');
      async function resolve(){
        const s=freeze(copy(await readCurrent({scope:a.scope,customerId:q.customerId,orderId:q.orderId,eventId:q.eventId,purpose:q.purpose}))),i=discordSnapshot(s,a.scope,clock(),maxAgeMs),link=currentDiscordLink(i,q.customerId);
        require(sameDiscordCohort(a.cohort,s.cohort)&&link);
        const consents=s.consents.filter(c=>c.customerId===q.customerId&&c.purpose===q.purpose);
        require(consents.length>0&&consents.every(c=>c.status==='opt-in'));
        return freeze({customerId:q.customerId,orderId:q.orderId,eventId:q.eventId,purpose:q.purpose,recipient:link.recipient,cohort:s.cohort,sourceRevision:s.sourceRevision,observedAt:s.observedAt,linkEvidence:link.evidenceIds,consentEvidence:[...new Set(consents.map(c=>c.evidenceId))].sort()});
      }
      const first=await resolve();
      require(await authorize({context,request:q,phase:'disclose',authority:a,recipient:first})===true);
      require(fingerprint(first)===fingerprint(await resolve()));
      return freeze({state:'verified-preview',...first,sendAllowed:false});
    }catch{return freeze({state:'unavailable',sendAllowed:false})}
  };
}

// Existing bot guild-member inventory is a candidate source only. A matching
// display name is never a proof of the member's store account.
export function planJanuaryDiscordMemberScan({snapshot,memberSnapshot,scope,guildId,now,maxAgeMs=300000}={}){
  require(discordId(guildId)&&Number.isSafeInteger(now)&&Number.isSafeInteger(maxAgeMs)&&maxAgeMs>0&&maxAgeMs<=3600000);
  const s=freeze(copy(snapshot)),i=discordSnapshot(s,scope,now,maxAgeMs),m=freeze(copy(memberSnapshot));
  require(m?.verified===true&&m.complete===true&&sameScope(m.scope,scope)&&m.guildId===guildId&&sameDiscordCohort(m.cohort,s.cohort)&&utc(m.observedAt)&&Date.parse(m.observedAt)<=now&&now-Date.parse(m.observedAt)<=maxAgeMs&&text(m.sourceRevision)&&Array.isArray(m.members)&&m.members.length<=100000);
  const seen=new Set(),names=new Map(),out=[];
  for(const c of i.customers.values()){const n=c5Normalize(c.name);if(n){const a=names.get(n)??[];a.push(c.customerId);names.set(n,a)}}
  for(const member of m.members){
    require(discordId(member.discordUserId)&&!seen.has(member.discordUserId)&&typeof member.bot==='boolean');seen.add(member.discordUserId);
    if(member.bot)continue;
    const links=i.byDiscord.get(member.discordUserId)??[],existing=links.length?currentDiscordLink(i,links[0].customerId):null;
    if(existing?.recipient===member.discordUserId){out.push({discordUserId:member.discordUserId,state:'preserve',customerIds:[links[0].customerId]});continue}
    if(links.length){out.push({discordUserId:member.discordUserId,state:'link-conflict',customerIds:[]});continue}
    const candidates=[...new Set([member.username,member.displayName,member.globalName].map(c5Normalize).filter(Boolean).flatMap(n=>names.get(n)??[]))].sort();
    out.push({discordUserId:member.discordUserId,state:candidates.length?'name-review':'unmatched',customerIds:candidates});
  }
  return freeze({sourceRevision:s.sourceRevision,cohort:s.cohort,memberRevision:m.sourceRevision,guildId,rows:out,applyAllowed:false});
}

// Adapt the existing Rewards tables, not a second database. The host supplies
// one independently admitted current source view, exact canonical customer
// records, independently reviewed RMS mappings and reviewed staging bindings.
// A row number is source provenance, never a durable customer identity.
export function normalizeJanuaryDiscordSources({source,scope,fingerprint,now,maxAgeMs=300000}={}){
  require(typeof fingerprint==='function'&&Number.isSafeInteger(now)&&Number.isSafeInteger(maxAgeMs)&&maxAgeMs>0&&maxAgeMs<=3600000);
  const s=freeze(copy(source));
  require(s?.verified===true&&s.complete===true&&sameScope(s.scope,scope)&&scope.environment==='test'&&text(s.sourceRevision)&&utc(s.observedAt)&&Date.parse(s.observedAt)<=now&&now-Date.parse(s.observedAt)<=maxAgeMs);
  require(discordCohort(s.cohort)&&s.cohort.migrationState==='complete');
  for(const k of ['customers','rmsMapRows','rmsProofs','stagingRows','reviewedAssociations','links','consents'])require(Array.isArray(s[k])&&s[k].length<=100000);
  const canonical=new Map(),byLs=new Map(),rmsRows=new Map(),rmsProofs=new Map(),reviewed=new Map(),staged=new Map(),rmsMappings=[];
  for(const c of s.customers){
    require(c.verified===true&&id(c.customerId)&&linkId(c.lightspeedCustomerId)&&!canonical.has(c.customerId)&&!byLs.has(c.lightspeedCustomerId));
    canonical.set(c.customerId,c);byLs.set(c.lightspeedCustomerId,c.customerId);
  }
  for(const m of s.rmsMapRows){require(linkId(m.rms_customer_id)&&linkId(m.lightspeed_customer_id)&&!rmsRows.has(m.rms_customer_id));rmsRows.set(m.rms_customer_id,m)}
  for(const p of s.rmsProofs){
    require(p.verified===true&&linkId(p.evidenceId)&&p.sourceRevision===s.sourceRevision&&sameScope(p.scope,scope)&&!rmsProofs.has(p.rmsCustomerId));
    const row=rmsRows.get(p.rmsCustomerId);require(row&&row.lightspeed_customer_id===p.lightspeedCustomerId&&byLs.get(p.lightspeedCustomerId)===p.customerId&&canonical.has(p.customerId));
    rmsProofs.set(p.rmsCustomerId,p);
    rmsMappings.push({rmsCustomerId:p.rmsCustomerId,customerId:p.customerId,verified:true,evidenceId:p.evidenceId});
  }
  for(const r of s.stagingRows){
    require(linkId(r.source_ref)&&!staged.has(r.source_ref)&&typeof r.active==='boolean'&&(r.discord_user_id===null||discordId(r.discord_user_id)));
    const selected={source_ref:r.source_ref,discord_user_id:r.discord_user_id,customer_name:r.customer_name??null,phone:r.phone??null,email:r.email??null,active:r.active,synced_at:r.synced_at};
    require(utc(selected.synced_at)&&Date.parse(selected.synced_at)<=Date.parse(s.observedAt));
    staged.set(r.source_ref,selected);
  }
  for(const p of s.reviewedAssociations){
    const row=staged.get(p.sourceRef);
    require(row&&row.active&&row.discord_user_id!==null&&p.verified===true&&p.sourceRevision===s.sourceRevision&&sameScope(p.scope,scope)&&p.rowDigest===fingerprint(row)&&p.discordUserId===row.discord_user_id&&linkId(p.evidenceId)&&!reviewed.has(p.sourceRef));
    require(p.customerId===null||canonical.has(p.customerId));
    require(p.rmsCustomerId===null||rmsProofs.has(p.rmsCustomerId));
    require(p.customerId!==null||p.rmsCustomerId!==null);
    if(p.customerId!==null&&p.rmsCustomerId!==null)require(rmsProofs.get(p.rmsCustomerId).customerId===p.customerId);
    reviewed.set(p.sourceRef,p);
  }
  const staging=[...staged.values()].map(r=>{
    const p=reviewed.get(r.source_ref);
    return {sourceRef:r.source_ref,active:r.active,discordUserId:r.discord_user_id,name:r.customer_name,phone:r.phone,email:r.email,...p?{reviewedCustomerId:p.customerId,reviewedRmsCustomerId:p.rmsCustomerId,associationVerified:true,associationEvidenceId:p.evidenceId}:{}};
  });
  const snapshot=freeze({verified:true,complete:true,scope:s.scope,cohort:s.cohort,sourceRevision:s.sourceRevision,observedAt:s.observedAt,customers:s.customers,rmsMappings,staging,links:s.links,consents:s.consents});
  discordSnapshot(snapshot,scope,now,maxAgeMs);
  return freeze({snapshot,unreviewedRmsMappings:s.rmsMapRows.length-rmsMappings.length});
}

// Reverse lookup for an existing Bot order-intake interaction. A trusted
// interaction reader supplies the member ID, never a user-typed snowflake.
// No-match is not authority to create a customer or to send any message.
export function createJanuaryDiscordOrderCustomerLookup({readCurrent,readInteraction,authorize,fingerprint,clock=Date.now,maxAgeMs=300000}={}){
  if(![readCurrent,readInteraction,authorize,fingerprint,clock].every(f=>typeof f==='function')||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<1||maxAgeMs>3600000)throw TypeError('Trusted order customer lookup dependencies required');
  const unavailable=()=>freeze({state:'unavailable',customerId:null,createAllowed:false,sendAllowed:false});
  return async ({context,request}={})=>{
    try{
      require(exact(request,['interactionRef','orderRef'])&&linkId(request.interactionRef)&&linkId(request.orderRef));
      const q=freeze(copy(request)),a=freeze(copy(await authorize({context,request:q,phase:'before'})));
      require(a?.verified===true&&a.audience==='order-intake-service'&&text(a.binding)&&sameScope(a.scope,a.scope)&&a.scope.environment==='test'&&discordCohort(a.cohort)&&a.cohort.migrationState==='complete'&&discordId(a.guildId));
      async function inspect(){
        const now=clock(),p=freeze(copy(await readInteraction({interactionRef:q.interactionRef,authority:a})));
        require(p?.verified===true&&p.interactionRef===q.interactionRef&&p.orderRef===q.orderRef&&p.binding===a.binding&&sameScope(p.scope,a.scope)&&sameDiscordCohort(p.cohort,a.cohort)&&p.guildId===a.guildId&&discordId(p.discordUserId)&&p.bot===false&&utc(p.expiresAt)&&Date.parse(p.expiresAt)>now&&linkId(p.evidenceId));
        const s=freeze(copy(await readCurrent({scope:a.scope,discordUserId:p.discordUserId,orderRef:q.orderRef}))),i=discordSnapshot(s,a.scope,clock(),maxAgeMs);
        require(sameDiscordCohort(a.cohort,s.cohort));
        const rows=i.byDiscord.get(p.discordUserId)??[];
        const staged=[...i.staged.values()].filter(r=>r.active&&r.discordUserId===p.discordUserId);
        const link=rows.length?currentDiscordLink(i,rows[0].customerId):null;
        const state=link?.recipient===p.discordUserId?'linked':rows.length||staged.length?'review':'unlinked';
        const customerId=state==='linked'?rows[0].customerId:null;
        const result=freeze({state,customerId,cohort:s.cohort,sourceRevision:s.sourceRevision,observedAt:s.observedAt,createAllowed:false,sendAllowed:false});
        // Private comparison binds the exact proof and relevant rows, without
        // returning raw contacts, member ID or verification evidence to UI.
        return freeze({result,proof:p,rows,staged});
      }
      const first=await inspect();
      require(await authorize({context,request:q,phase:'disclose',authority:a,projection:first.result})===true);
      require(fingerprint(first)===fingerprint(await inspect()));
      return first.result;
    }catch{return unavailable()}
  };
}
