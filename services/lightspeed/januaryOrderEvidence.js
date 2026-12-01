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
