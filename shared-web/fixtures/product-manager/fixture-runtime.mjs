// Isolated fixture helpers only. No authentication, provider or persistence contract.
import {buildLabelPrintRequest} from './label-print-request.mjs';
import {createJanuaryCatalogLookup} from './catalogJanuaryLookup.mjs';
export const fixtureRoles=Object.freeze({Alex:'bulk',Morgan:'individual',Taylor:'read'});
export const editFields=new Set(['name','upc','codes','brand','category','supplier','supplierSku','cost','price','description','tags','itemOnline']);
export const bulkFields=new Set([...editFields].filter(f=>!['upc','supplierSku','codes'].includes(f)));
export function canEdit(role,mode){return (mode==='individual'||mode==='bulk')&&(role==='bulk'||(role==='individual'&&mode==='individual'))}
const exactText=v=>typeof v==='string'&&v.length<=256&&v.trim().length>0&&!/[\u0000-\u001f\u007f]/u.test(v);
const validIdentity=p=>p&&exactText(p.productId)&&Object.hasOwn(p,'variantId')&&(p.variantId===null||exactText(p.variantId))&&p.variantVerified===true;
// Native collection: CUSTOM is distinct from ALIAS. JSON is only the staged UI representation.
const nativeTypes=['CUSTOM','UPC','EAN','ISBN','ITF','JAN'];
const editableTypes=['CUSTOM','UPC','EAN','ISBN'];
function nativeRows(p){
 if(!Object.hasOwn(p,'codes'))return [['UPC',p.upc],['EAN',p.ean],['ISBN',p.isbn]].filter(([,code])=>code).map(([type,code])=>({type,code}));
 if(!Array.isArray(p.codes))throw Error('Incomplete native code evidence');
 for(const row of p.codes)if(!row||!nativeTypes.includes(row.type)||!exactText(row.code))throw Error('Incomplete native code evidence');
 return p.codes;
}
export function parseCodes(raw){
 const rows=JSON.parse(raw);if(!Array.isArray(rows)||rows.length>100)throw Error('Invalid identifier list');
 const seen=new Set();for(const row of rows){if(!row||!nativeTypes.includes(row.type)||!exactText(row.code))throw Error('Choose a type and enter an exact nonblank code');const key=JSON.stringify([row.type,row.code]);if(seen.has(key))throw Error('Duplicate identifier on this product');seen.add(key)}
 return JSON.stringify(rows);
}
const codeState=p=>JSON.stringify(nativeRows(p));
const protectedRows=rows=>rows.filter(c=>!editableTypes.includes(c.type));
function codeValues(p){return [p.sku,p.storeTag,p.gtin,p.alias,p.supplierSku,p.manufacturerCode,...nativeRows(p).map(x=>x.code)].filter(Boolean)}
function proposedProduct(p,changes){return {...p,...Object.fromEntries(changes.map(c=>[c.id,c.id==='codes'?JSON.parse(c.to):c.to]))}}
function checkCodes(products,p,changes){
 if(changes.some(c=>c.id==='upc')&&products.some(q=>Object.hasOwn(q,'codes')))throw Error('Use Product Identifiers for native UPC changes');
 const next=proposedProduct(p,changes);
 if(changes.some(c=>c.id==='codes')){
  const old=nativeRows(p),rows=nativeRows(next);
  if(JSON.stringify(protectedRows(old))!==JSON.stringify(protectedRows(rows)))throw Error('ITF and JAN must remain unchanged');
  for(const row of rows){const prior=old.find(c=>c.type===row.type&&c.code===row.code);if(prior&&JSON.stringify(prior)!==JSON.stringify(row))throw Error('Preserve existing code metadata');}
  for(const row of rows.filter(c=>!old.some(o=>o.type===c.type&&o.code===c.code))){if([p.sku,p.storeTag,p.alias,p.gtin,p.supplierSku,p.manufacturerCode].includes(row.code)||rows.some(c=>c!==row&&c.code===row.code))throw Error('Duplicate identifier on this product');if(products.some(other=>other!==p&&codeValues(other).includes(row.code)))throw Error('Duplicate identifier; review ambiguous match manually');}
 }
 const before=new Set(codeValues(p));for(const v of codeValues(next).filter(v=>!before.has(v)))if(products.some(other=>other!==p&&codeValues(other).includes(v)))throw Error('Duplicate identifier; review ambiguous match manually');
}
// Adapt fictional records to the pinned shared Catalog resolver. No live coverage claim.
export function exactLookup(products,code){
 if(!exactText(code))return {status:'invalid',matches:[]};
 const scope={tenant:'fictional',environment:'test',location:'fixture-outlet',sourceRef:'fixture-catalog',revision:'fixture-r1'};
 const kinds=['STORE_TAG','SKU','UPC','EAN','ISBN','GTIN','SUPPLIER_SKU','MANUFACTURER_PART','ALIAS','CUSTOM','ITF','JAN','NAME','TARGET'];
 const make=(kind,value,extra={})=>({kind,value,verified:true,provenance:'fictional-fixture',...extra});
 try{
 const records=products.map(p=>({productId:p.productId,variantId:p.variantId,variantVerified:p.variantVerified,name:p.name,active:p.active,identifiers:[
  ...[['STORE_TAG',p.storeTag],['SKU',p.sku],['GTIN',p.gtin],['ALIAS',p.alias]].filter(([,v])=>v!==undefined&&v!=='').map(([k,v])=>make(k,v)),
  ...nativeRows(p).map(c=>make(c.type,c.code)),
  ...(p.supplierSku?[make('SUPPLIER_SKU',p.supplierSku,{supplierId:p.supplierId})]:[]),
  ...(p.manufacturerCode?[make('MANUFACTURER_PART',p.manufacturerCode,{manufacturerId:p.manufacturerId})]:[])
 ]}));
  const r=createJanuaryCatalogLookup({...scope,records,coverage:Object.fromEntries(kinds.map(k=>[k,true]))}).resolve({...scope,value:code});
  const matches=r.candidates.flatMap(c=>products.filter(p=>p.productId===c.productId&&p.variantId===c.variantId));
  const status={EXACT_UNIQUE:'matched',AMBIGUOUS:'ambiguous',NO_MATCH:'unmatched',INCOMPLETE:'incomplete'}[r.status]||'incomplete';
  return {status:status==='matched'&&matches.length!==1?'incomplete':status,matches};
 }catch{return {status:'incomplete',matches:[]}}
}
export function parseValue(f,raw){
 if(!f?.editable||!editFields.has(f.id))throw Error('Field not enabled in January fixture');
 if(f.id==='codes')return parseCodes(raw);
 if(f.kind==='boolean'){if(![true,false,'true','false'].includes(raw))throw Error('Expected Yes or No');return raw===true||raw==='true'}
 if(f.id==='price'||f.id==='cost'){const s=String(raw);if(!/^\d+(?:\.\d{1,2})?$/.test(s)||!Number.isSafeInteger(Math.round(Number(s)*100)))throw Error('Enter nonnegative currency with up to two decimal places');return Number(s)}
 if(typeof raw!=='string')throw Error('Expected text');
 if(f.id==='name'&&!exactText(raw))throw Error('Valid product name required');
 if(['upc','supplierSku'].includes(f.id)&&raw!==''&&!exactText(raw))throw Error('Valid exact identifier required');
 return raw;
}
export function snapshotChanges(products,drafts,modes,role,field){
 const result=[];
 for(const [key,to] of Object.entries(drafts)){
  const [sku,id]=key.split('|'), matches=products.filter(p=>p.sku===sku),p=matches[0],mode=modes[key]||'individual';
  if(matches.length!==1||!validIdentity(p))throw Error('Unresolved product identity');
  if(!canEdit(role,mode)||(mode==='bulk'&&!bulkFields.has(id)))throw Error('Edit permission required');
  const next=parseValue(field(id),to),old=id==='codes'?codeState(p):p[id];if(Object.is(old,next))continue;
  result.push({key,sku,productId:p.productId,variantId:p.variantId,id,old,to:next,mode});
 }
 if(new Set(result.map(c=>JSON.stringify([c.productId,c.variantId,c.id]))).size!==result.length)throw Error('Duplicate target');
 for(const c of result.filter(c=>c.id==='upc'&&c.to!=='')){if(products.some(p=>p.productId!==c.productId||p.variantId!==c.variantId ? p.upc===c.to : false)||result.some(other=>other!==c&&other.id==='upc'&&other.to===c.to))throw Error('Duplicate UPC; review manually')}
 for(const p of products){const changes=result.filter(c=>c.sku===p.sku);if(changes.some(c=>['codes','upc','supplierSku'].includes(c.id)))checkCodes(products,p,changes)}
 const planned=products.map(p=>proposedProduct(p,result.filter(c=>c.sku===p.sku)));
 for(const p of products){const next=planned.find(q=>q.sku===p.sku);for(const v of codeValues(next).filter(v=>!codeValues(p).includes(v)))if(planned.some(q=>q!==next&&codeValues(q).includes(v)))throw Error('Duplicate identifier in reviewed changes')}
 return structuredClone(result);
}
export function applyFixture(products,review,role,field,{failSku=''}={}){
 const groups=new Map(),results=[];
 for(const c of review){const k=JSON.stringify([c.productId,c.variantId]);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(c)}
 for(const changes of groups.values()){
  const first=changes[0],matches=products.filter(p=>p.productId===first.productId&&p.variantId===first.variantId),p=matches[0];
  try{
   if(matches.length!==1||!validIdentity(p)||p.sku!==first.sku)throw Error('Identity conflict');
   if(new Set(changes.map(c=>c.id)).size!==changes.length)throw Error('Duplicate reviewed field');
   if(first.sku===failSku)throw Error('Simulated failure before write');
   for(const c of changes){if(c.sku!==p.sku||!canEdit(role,c.mode)||(c.mode==='bulk'&&!bulkFields.has(c.id)))throw Error('Permission denied');if(!Object.is(parseValue(field(c.id),c.to),c.to))throw Error('Invalid reviewed value');if(c.id==='upc'&&c.to!==''&&products.some(other=>other!==p&&other.upc===c.to))throw Error('Duplicate UPC; review manually');if(!Object.is(c.id==='codes'?codeState(p):p[c.id],c.old))throw Error('Stale value; review again')}
   if(changes.some(c=>['codes','upc','supplierSku'].includes(c.id)))checkCodes(products,p,changes);
   for(const c of changes)p[c.id]=c.id==='codes'?JSON.parse(c.to):c.to;
   if(changes.some(c=>!Object.is(c.id==='codes'?codeState(p):p[c.id],c.to)))throw Error('Fixture readback mismatch');
   results.push({sku:p.sku,status:'applied',keys:changes.map(c=>c.key)});
  }catch(e){results.push({sku:first.sku,status:'failed',reason:e.message,keys:[]})}
 }
 return results;
}
export function prepareSelectedLabels(products,selected,{qty=1,quantities,startRow=1,startCol=1}={}){
 if(quantities!==undefined&&(!(quantities instanceof Map)||quantities.size!==selected.size||[...selected].some(sku=>!quantities.has(sku))))throw Error('Specify a quantity for each selected product');
 if(quantities===undefined&&(!Number.isSafeInteger(qty)||qty<1))throw Error('Choose at least one label per item');
 const items=[...selected].map(sku=>{const matches=products.filter(p=>p.sku===sku),p=matches[0];if(matches.length!==1||!validIdentity(p)||typeof p.price!=='number'||!Number.isFinite(p.price)||p.price<0)throw Error('Current product identity and price required');const count=quantities===undefined?qty:quantities.get(sku);if(!Number.isSafeInteger(count)||count<1)throw Error('Choose at least one label per item');return {sku:p.sku,name:p.name,price:'$'+p.price.toFixed(2),qty:count}});
 return buildLabelPrintRequest({sourceId:'SELECTED_PRODUCTS',startRow,startCol,items});
}
