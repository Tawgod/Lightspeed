// Isolated owner rehearsal only. No provider access, durable shared storage or authority.
import {createJanuaryCatalogLookup} from './shared/catalogJanuaryLookup.js';
import * as count from './shared/initialInventoryCount.js';
import {fingerprintLightspeedPayload as fingerprint} from './shared/idempotency.js';
import {createHash, randomUUID} from 'node:crypto';
export const KINDS=['STORE_TAG','SKU','UPC','EAN','ISBN','GTIN','SUPPLIER_SKU','MANUFACTURER_PART','ALIAS','CUSTOM','ITF','JAN'];
export const ORIGINS=['Count sheet A','Count sheet B'];
const tenant='offline-rehearsal',outletId='local-outlet';
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const clean=s=>typeof s==='string'&&s.length>0&&s.length<=256&&s.trim()===s&&!/[\x00-\x1f\x7f]/.test(s);
const rawIdentifier=s=>typeof s==='string'&&s.length<=256&&s.trim().length>0&&!/[\x00-\x1f\x7f]/.test(s);
const now=()=>new Date().toISOString();
const exactKey=p=>JSON.stringify([p.productId,p.variantId]);
const selection=p=>({productId:p.productId,variantId:p.variantId});
const pairEqual=(a,b)=>exactKey(a)===exactKey(b);
const id=(kind,value,extra={})=>({kind,value,verified:true,provenance:'local-rehearsal-record',...extra});
export function csvRows(raw){const rows=[];let row=[],field='',quoted=false,closed=false;const t=raw.replace(/^\uFEFF/,'');for(let i=0;i<t.length;i++){const c=t[i];if(quoted){if(c==='"'){if(t[i+1]==='"'){field+='"';i++}else{quoted=false;closed=true}}else field+=c;continue}if(c==='"'&&!field&&!closed){quoted=true;continue}if(c===','||c==='\r'||c==='\n'){row.push(field);field='';closed=false;if(c!==','){if(c==='\r'&&t[i+1]==='\n')i++;rows.push(row);row=[]}continue}if(closed||c==='"')throw Error('Invalid CSV quoting');field+=c}if(quoted)throw Error('Unclosed quote');if(field||row.length||closed){row.push(field);rows.push(row)}return rows}
const fields={store_tag:'STORE_TAG',sku:'SKU',upc:'UPC',ean:'EAN',isbn:'ISBN',gtin:'GTIN',supplier_code:'SUPPLIER_SKU',manufacturer_part:'MANUFACTURER_PART',alias:'ALIAS',custom:'CUSTOM',itf:'ITF',jan:'JAN'};
const allowed=new Set(['product_id','variant_id','name','supplier_id','manufacturer_id','active',...Object.keys(fields)]);
export function parseCatalog(raw){const rows=csvRows(raw),head=rows.shift()??[];check(head.length===new Set(head).size&&['product_id','variant_id','name'].every(k=>head.includes(k))&&head.every(k=>allowed.has(k)),'Use the product-only template (product_id, variant_id, name required). Unknown columns are not imported.');check(rows.length&&rows.length<=100000,'Use 1–100000 catalog rows');const map=new Map();for(const [i,row] of rows.entries()){check(row.length===head.length,`Invalid catalog row ${i+2}`);const r=Object.fromEntries(head.map((k,j)=>[k,row[j]]));check(clean(r.product_id)&&clean(r.name)&&(r.variant_id===''||clean(r.variant_id))&&(!r.active||['true','false'].includes(r.active)),`Invalid product/variant/name/active at row ${i+2}`);const p={productId:r.product_id,variantId:r.variant_id||null,name:r.name,active:r.active!=='false',variantVerified:true,identifiers:[]};const k=exactKey(p),prior=map.get(k);check(!prior||(prior.name===p.name&&prior.active===p.active),`Conflicting product/variant at row ${i+2}`);const item=prior||p;for(const [field,kind] of Object.entries(fields)){const value=r[field];if(!value)continue;check(rawIdentifier(value),`Invalid ${field} at row ${i+2} (no silent trimming)`);const extra={};if(kind==='SUPPLIER_SKU'){check(clean(r.supplier_id),`supplier_id required for supplier_code at row ${i+2}`);extra.supplierId=r.supplier_id}if(kind==='MANUFACTURER_PART'){check(clean(r.manufacturer_id),`manufacturer_id required for manufacturer_part at row ${i+2}`);extra.manufacturerId=r.manufacturer_id}const entry=id(kind,value,extra);if(!item.identifiers.some(x=>fingerprint(x)===fingerprint(entry)))item.identifiers.push(entry)}map.set(k,item)}return makeCatalog('imported',[...map.values()]);}
export function sampleCatalog(){const mk=(productId,variantId,name,identifiers,expected,cost)=>({productId,variantId,name,identifiers,expected,cost,active:true,variantVerified:true});return makeCatalog('sample',[
 mk('A',null,'Model kit',[id('STORE_TAG','001234'),id('UPC','012345678905'),id('SKU','KIT-A'),id('EAN','0012345678905'),id('GTIN','00012345678905'),id('SUPPLIER_SKU','SUP-001',{supplierId:'S1'}),id('MANUFACTURER_PART','M-001',{manufacturerId:'M1'}),id('ALIAS','RMS-001'),id('CUSTOM','CUSTOM-001'),id('ITF','00000000000001'),id('JAN','4900000000001')],5,2400),
 mk('B','blue','Blue paint',[id('STORE_TAG','000042'),id('SKU','PAINT-B'),id('SUPPLIER_SKU','SHARED',{supplierId:'S1'})],8,350),
 mk('C',null,'RPG rulebook',[id('ISBN','9780000000002'),id('SKU','BOOK-C')],3,1800),
 mk('D',null,'Accessory',[id('SKU','ACC-D'),id('SUPPLIER_SKU','SHARED',{supplierId:'S2'})],2,null),
 mk('E',null,'Unlabelled sample',[ ],null,null)]);}
function makeCatalog(mode,records){return {mode,records,revision:digestBytes(new TextEncoder().encode(JSON.stringify(records))),providerCoverageVerified:false};}
export function parseImport(raw){const rows=csvRows(raw);check(rows.shift()?.join(',')==='identifier,quantity','Expected identifier,quantity header');check(rows.length&&rows.length<=500,'Use 1–500 rows per import (shared contract limit); no automatic splitting');return rows.map((r,i)=>{check(r.length===2&&rawIdentifier(r[0])&&/^[1-9]\d{0,4}$/.test(r[1]),`Invalid count CSV row ${i+2}`);return {identifier:r[0],quantity:r[1]}})}
export function digestBytes(bytes){return createHash('sha256').update(bytes).digest('hex')}
export function newSession(actorId='Employee A'){return count.createSession({tenant,sessionId:randomUUID(),outletId,actorId,at:now()})}
export function makeRehearsal(catalog=sampleCatalog(),state=newSession(),prepared=null){
 check(state.version===count.VERSION,'Incompatible count session — start a fresh Test 6 session');
 if(!prepared)check(catalog.providerCoverageVerified===false&&catalog.revision===digestBytes(new TextEncoder().encode(JSON.stringify(catalog.records))),'Invalid local catalog snapshot');
 const scope={tenant,environment:'local-rehearsal',location:outletId,sourceRef:catalog.mode==='sample'?'fictional-catalog':'local-export-only',revision:catalog.revision};
 // Coverage applies ONLY to the supplied, validated local file/fixture, not to Lightspeed.
 // No provider proof or executable stock manifest can result from this isolated adapter.
 const resolver=prepared??createJanuaryCatalogLookup({...scope,coverage:Object.fromEntries([...KINDS,'NAME','TARGET'].map(k=>[k,true])),records:catalog.records});
 const bind=row=>fingerprint([row.entryId,row.identifier,row.selection,scope]);
 const resolve=row=>row.selection?resolver.verifySelection({...scope,...row.selection}):resolver.resolve({...scope,value:row.identifier});
 const row=(identifier,selected,quantity)=>({entryId:randomUUID(),identifier,selection:selected,quantity:String(quantity),observedAt:now()});
 function apply(type,data,actor,extra={},requestId=randomUUID()){check(['Employee A','Employee B'].includes(actor),'Choose fictional employee');const out=count.transition(state,{type,data,requestId},{tenant,sessionId:state.sessionId,outletId,actorId:actor,at:now(),catalogScope:scope,...extra});state=out.state;return out;}
 function add(identifier,quantity,actor,selected=null){check(selected?identifier===null:rawIdentifier(identifier),'Enter exact identifier (no trimming)');const r=row(identifier,selected,quantity);return apply('add',{sourceId:'local-station',row:r},actor,{sourceId:'local-station',sourceKind:selected?'manual':'scan',resolution:resolve(r),lookupBinding:bind(r)});}
 function correct(entryId,expectedRevision,action,quantity,actor,reason,selected=null){
 const e=state.entries.find(x=>x.entryId===entryId);check(e,'Entry unavailable');
 let extra={},data={entryId,expectedRevision,action,quantity:quantity===null?null:String(quantity),reason};
 if(action==='select'){
  check(selected&&e.current.resolution.status==='AMBIGUOUS'&&e.current.resolution.candidates.some(c=>pairEqual(c,selected)),'Selected target is not a candidate for the original scan');
  data.selection=selection(selected);
  extra={resolution:resolver.verifySelection({...scope,...data.selection}),lookupBinding:fingerprint([e.entryId,e.original.identifier,e.original.selection,e.revision,data.selection,scope])};
 }else if(action==='revalidate'){
  const p=e.current.reviewedSelection??e.original.selection;
  extra={resolution:p?resolver.verifySelection({...scope,...p}):resolver.resolve({...scope,value:e.original.identifier}),lookupBinding:fingerprint([e.entryId,e.original.identifier,e.original.selection,e.revision,p,scope])};
 }else if(action==='refreshAmbiguity'){
  extra={resolution:resolver.resolve({...scope,value:e.original.identifier}),lookupBinding:fingerprint([e.entryId,e.original.identifier,e.original.selection,e.revision,'refreshAmbiguity',scope])};
 }else if(action==='resolve'){
  extra={resolution:resolve(e.original),lookupBinding:bind(e.original)};
 }
 return apply('correct',data,actor,extra);
 }
 function importPreview(rows,fileDigest,origin){check(ORIGINS.includes(origin),'Select original count sheet');check(/^[a-f0-9]{64}$/.test(fileDigest),'Invalid file digest');const semantic=fingerprint(rows.map(r=>[r.identifier,null,String(r.quantity)]));const duplicate=state.imports.some(i=>i.sourceId===origin&&(i.fileDigest===fileDigest||i.semantic===semantic));const other=state.imports.some(i=>i.sourceId!==origin&&(i.fileDigest===fileDigest||i.semantic===semantic));return {duplicate,other,unresolved:rows.filter(r=>resolver.resolve({...scope,value:r.identifier}).status!=='EXACT_UNIQUE').length};}
 function importRows(rows,fileDigest,origin,actor,independentConfirmed=false){const p=importPreview(rows,fileDigest,origin);check(!p.duplicate,'Duplicate import for this original count sheet — nothing added');check(!p.other||independentConfirmed,'Identical content from another origin requires independent count confirmation');const rs=rows.map(r=>row(r.identifier,null,r.quantity));return apply('import',{sourceId:origin,batchId:randomUUID(),fileDigest,rows:rs},actor,{sourceId:origin,sourceKind:'csv',fileDigest,resolutions:rs.map(resolve),lookupBindings:rs.map(bind)});}
 function baseline(){return {tenant,outletId,snapshotId:catalog.revision,source:scope.sourceRef,asOf:state.openedAt,complete:catalog.mode==='sample',items:catalog.records.map(p=>({productId:p.productId,variantId:p.variantId,name:p.name,sku:p.identifiers.find(i=>i.kind==='SKU')?.value??null,verified:true,expected:catalog.mode==='sample'&&p.expected!=null?String(p.expected):null,wholesale:catalog.mode==='sample'&&p.cost!=null?{amount:(p.cost/100).toFixed(2),currency:'USD',basis:'fictional-wholesale',asOf:state.openedAt,verified:true}:null}))};}
 function report(){return count.report(state,baseline(),{valuation:'wholesale',uncounted:catalog.mode==='sample'?'zero':'pending'});}
 function finalize(actor,expectedRevision){return apply('finalize',{confirmed:true,expectedRevision},actor);}
 return {get state(){return state},fork:()=>makeRehearsal(catalog,state,resolver),catalog,scope,add,correct,importPreview,importRows,report,finalize,searchName:q=>resolver.searchName({...scope,name:q,limit:100}),lookup:code=>resolver.resolve({...scope,value:code}),verifySelection:p=>resolver.verifySelection({...scope,...p}),history:q=>count.history(state,q),consolidate:()=>count.consolidate(state),manifest:()=>count.applicationManifest(state)};
}
export function reportView(snapshot,filter='all',sort='name'){
 const options={direction:['over','under'].includes(filter)?filter:filter==='unresolved'?'unknown':'all',unvalued:filter==='unvalued',sort:sort==='value'?'value':sort==='name'?'name':'quantity',descending:sort!=='name'};
 const full=count.view(snapshot,options);let v=full;
 if(filter==='unresolved'){v=count.view({...snapshot,rows:[]},options);v.overallTotals=full.overallTotals;v.filter={...v.filter,unresolvedOnly:true};}
 if(filter==='unvalued')v.unresolved=[];
 if(sort==='variance'){const scaled=s=>{if(s===null)return null;const [a,b='']=s.replace(/^-/,'').split('.');return (BigInt(a)*1000000n+BigInt(b.padEnd(6,'0')))*(s.startsWith('-')?-1n:1n)};v.rows.sort((a,b)=>{const x=scaled(a.difference),y=scaled(b.difference);return x===null?y===null?0:1:y===null?-1:x>y?-1:x<y?1:0});v.filter={...v.filter,sort:'signed-quantity'};}
 return v;
}
export const exportCsv=count.csv;

// Tool-owned presentation only: shared consolidation is authoritative within the local rehearsal.
export function openingReview(app){
 const s=app.consolidate(),catalog=app.catalog,products=new Map(catalog.records.map(p=>[exactKey(p),p]));
 let units=0n,known=0n,unknown=0;
 const scaled=v=>{const [a,b='']=v.split('.');return BigInt(a)*1000000n+BigInt(b.padEnd(6,'0'))};
 const decimal=(n,d)=>{const t=n.toString().padStart(d+1,'0');return t.slice(0,-d)+'.'+t.slice(-d)};
 const rows=s.items.map(r=>{const p=products.get(exactKey(r)),q=scaled(r.counted),cost=catalog.mode==='sample'&&Number.isSafeInteger(p?.cost)&&p.cost>=0?BigInt(p.cost):null;units+=q;if(cost===null)unknown++;else known+=q*cost;return {...r,sku:p?.identifiers.find(i=>i.kind==='SKU')?.value??null,unitCost:cost===null?null:decimal(cost,2),countedValue:cost===null?null:decimal(q*cost,8)}});
 return {sessionId:s.sessionId,revision:s.revision,catalogRevision:catalog.revision,mode:catalog.mode,rows,unresolved:s.unresolved,matchedUnits:decimal(units,6),knownValue:unknown===rows.length?null:decimal(known,8),unknownCostProducts:unknown,executable:false};
}
export function openingCsv(review){
 const cell=x=>{if(x==null)return '';let s=String(x);if(/^[\s]*[=+@-]/.test(s)||/^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'};
 const row=(kind,values)=>[kind,review.sessionId,review.revision,review.catalogRevision,review.mode,...values].map(cell).join(',');
 return ['kind,session,revision,catalog_revision,mode,product_id,variant_id,sku,name,counted,unit_cost_usd,counted_value_usd,status,identifier,entry_id',...review.rows.map(r=>row('product',[r.productId,r.variantId,r.sku,r.name,r.counted,r.unitCost,r.countedValue,'local-provisional',null,null])),...review.unresolved.map(r=>row('unresolved',[null,null,null,null,r.quantity,null,null,r.status,r.identifier,r.entryId]))].join('\r\n')+'\r\n';
}
