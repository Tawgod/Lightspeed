// Offline trusted normalized evidence only. No authority, vendor I/O, writes or routes.
const metadataFields=['description','supplierDescription','brand','manufacturer'];
const matchFields=['name',...metadataFields,'identifier'];
const weights={name:34,description:22,supplierDescription:28,brand:18,manufacturer:18};
const stop=new Set(['the','and','for','with','from','set','pack','box','kit','edition','new']);
const normalize=v=>v.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const tokens=v=>[...new Set(v.split(' ').filter(t=>t.length>1&&!stop.has(t)))];
// Optional independently reviewed candidate-only text. Missing key means unknown,
// verified empty array means no text for that field. Never use for exact identity.
export function validateCatalogMatchText(value){
 if(!value||Object.getPrototypeOf(value)!==Object.prototype||Object.keys(value).some(k=>!metadataFields.includes(k)))return false;
 return Object.values(value).every(xs=>Array.isArray(xs)&&xs.length<=50&&xs.every(x=>typeof x==='string'&&x.length<=16384&&x.trim().length>0&&!/\u0000/u.test(x))&&xs.reduce((n,x)=>n+x.length,0)<=32768);
}
export function createJanuaryCatalogLookup(snapshot) {
 const kinds=['STORE_TAG','SKU','UPC','EAN','ISBN','GTIN','SUPPLIER_SKU','MANUFACTURER_PART','ALIAS','CUSTOM','ITF','JAN'];
 const text=v=>typeof v==='string'&&v.length<=256&&v.trim().length>0&&!/[\u0000-\u001f\u007f]/u.test(v);
 const scopeKeys=['tenant','environment','location','sourceRef','revision'];
 if(!snapshot||!scopeKeys.every(k=>text(snapshot[k]))||!Array.isArray(snapshot.records))throw new TypeError('Trusted scoped snapshot required');
 const scope=Object.freeze(Object.fromEntries(scopeKeys.map(k=>[k,snapshot[k]])));
 const targetComplete=snapshot.coverage?.TARGET===true;
 const coverage=new Set(kinds.filter(k=>snapshot.coverage?.[k]===true)), nameComplete=snapshot.coverage?.NAME===true;
 const index=new Map(), targets=new Map(), searchable=new Map(), searchableCodes=new Map(), uncertain=new Set(); let malformed=false;
 for(const row of snapshot.records){
  if(!row||!text(row.productId)||!Object.hasOwn(row,'variantId')||!(row.variantId===null||text(row.variantId))||row.variantVerified!==true||!text(row.name)||typeof row.active!=='boolean'||!Array.isArray(row.identifiers)){malformed=true;continue}
  const key=JSON.stringify([row.productId,row.variantId]), target=Object.freeze({productId:row.productId,variantId:row.variantId,name:row.name,active:row.active});
  const prior=targets.get(key);if(prior&&(prior.name!==target.name||prior.active!==target.active)){malformed=true;continue}targets.set(key,target);
  const matchText=row.matchText;
  if(matchText!==undefined&&!validateCatalogMatchText(matchText)){malformed=true;continue}
  // Compile once per revision; keep text internal. A repeated target with conflicting
  // reviewed search text is malformed, not a basis for extra search coverage.
  const fields={name:[row.name],...matchText};
  const signature=JSON.stringify(Object.fromEntries(Object.keys(fields).sort().map(k=>[k,fields[k]])));
  if(searchable.has(key)&&searchable.get(key).signature!==signature){malformed=true;continue}
  searchable.set(key,{signature,fields:Object.fromEntries(Object.entries(fields).map(([k,xs])=>[k,xs.map(raw=>{const normalized=normalize(raw);return {raw:raw.toLowerCase(),normalized,words:new Set(tokens(normalized))}})]))});
  for(const id of row.identifiers){
   if(!id||!kinds.includes(id.kind)||!text(id.value)||!text(id.provenance)||typeof id.verified!=='boolean'||(id.kind==='SUPPLIER_SKU'?!text(id.supplierId):id.supplierId!=null)||(id.kind==='MANUFACTURER_PART'?!text(id.manufacturerId):id.manufacturerId!=null)){malformed=true;continue}
   if(!id.verified){uncertain.add(id.value);continue}
   const compact=normalize(id.value).replace(/ /g,'');
   if(compact){const codes=searchableCodes.get(key)||new Set();codes.add(compact);searchableCodes.set(key,codes)}
   const entries=index.get(id.value)||[];entries.push(Object.freeze({key,kind:id.kind,supplierId:id.supplierId??null,manufacturerId:id.manufacturerId??null}));index.set(id.value,entries);
  }
 }
 const scoped=q=>scopeKeys.every(k=>q?.[k]===scope[k]);
 const result=(status,complete,candidates)=>({status,complete,scope:{...scope},candidates:candidates.map(x=>({...x}))});
 function resolve(q){
  if(!scoped(q)||!text(q.value)||(q.kind!=null&&!kinds.includes(q.kind))||(q.supplierId!=null&&(!text(q.supplierId)||q.kind!=='SUPPLIER_SKU'))||(q.manufacturerId!=null&&(!text(q.manufacturerId)||q.kind!=='MANUFACTURER_PART')))throw new TypeError('Exact query and snapshot scope required');
  const found=(index.get(q.value)||[]).filter(e=>(q.kind==null||e.kind===q.kind)&&(q.supplierId==null||e.supplierId===q.supplierId)&&(q.manufacturerId==null||e.manufacturerId===q.manufacturerId));
  const candidates=[...new Set(found.map(e=>e.key))].sort().map(k=>targets.get(k));
  const complete=!malformed&&!uncertain.has(q.value)&&(q.kind==null?kinds.every(k=>coverage.has(k)):coverage.has(q.kind));
  return result(candidates.length>1?'AMBIGUOUS':!complete?'INCOMPLETE':candidates.length?'EXACT_UNIQUE':'NO_MATCH',complete,candidates);
 }
 function searchName(q){
  if(!scoped(q)||!text(q.name)||!Number.isInteger(q.limit)||q.limit<1||q.limit>100)throw new TypeError('Scoped name query and limit required');
  const selected=q.matchFields===undefined?['name']:q.matchFields;
  if(!Array.isArray(selected)||!selected.includes('name')||new Set(selected).size!==selected.length||selected.some(k=>!matchFields.includes(k)))throw new TypeError('Explicit searchable fields required');
  const raw=q.name.toLowerCase(), normalized=normalize(q.name), words=tokens(normalized), matches=[];
  const compactQuery=normalized.replace(/ /g,'');
  let covered=nameComplete&&!malformed;
  if(selected.includes('identifier')&&(!kinds.every(k=>coverage.has(k))||uncertain.size))covered=false;
  for(const [key,target] of targets){
   const fields=searchable.get(key)?.fields;let score=0;
   for(const field of selected){
    if(field==='identifier'){
     // Legacy partial/punctuation-insensitive code hints are candidates ONLY.
     // Caller must have whole-query authority for every identifier namespace.
     let best=0;
     if(compactQuery)for(const code of searchableCodes.get(key)||[]){
      if(code===compactQuery)best=Math.max(best,100);
      else if(code.length>=4&&compactQuery.length>=4&&(code.includes(compactQuery)||compactQuery.includes(code)))best=Math.max(best,24);
     }
     score+=best;continue;
    }
    if(!fields||!Object.hasOwn(fields,field)){covered=false;continue}
    let best=0;
    for(const entry of fields[field]){
     // Preserve original substring search, then add legacy-style token scoring.
     // Only name gets the exact-name priority. No normalized code equality here.
     const hits=words.filter(w=>entry.words.has(w)).length;
     let s=words.length?Math.round(weights[field]*hits/words.length):0;
     if(normalized.length>=5&&entry.normalized.includes(normalized))s+=18;
     if(entry.raw.includes(raw))s=Math.max(s,18);
     if(field==='name'&&entry.raw===raw)s+=100;
     else if(field==='name'&&normalized&&entry.normalized===normalized)s+=80;
     else if(field==='name'&&entry.raw.startsWith(raw))s+=25;
     best=Math.max(best,s);
    }
    score+=best;
   }
   if(score>=18)matches.push({key,target,score});
  }
  matches.sort((a,b)=>b.score-a.score||(a.key<b.key?-1:a.key>b.key?1:0));
  const complete=covered&&matches.length<=q.limit;
  return result(!complete?'INCOMPLETE':matches.length?'CANDIDATES':'NO_MATCH',complete,matches.slice(0,q.limit).map(x=>x.target));
 }
 // Exact selected target, not an identifier or name search. TARGET coverage is
 // independent proof of complete canonical member mapping for this snapshot.
 function verifySelection(q){
  if(!scoped(q)||!text(q.productId)||!Object.hasOwn(q,'variantId')||!(q.variantId===null||text(q.variantId)))throw new TypeError('Exact selected target and snapshot scope required');
  const target=targets.get(JSON.stringify([q.productId,q.variantId]));
  const complete=targetComplete&&!malformed;
  return result(!complete?'INCOMPLETE':target?'EXACT_UNIQUE':'NO_MATCH',complete,target?[target]:[]);
 }
 return Object.freeze({resolve,searchName,verifySelection});
}
