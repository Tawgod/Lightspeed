// Catalog-owned source producer. Explicit test-only refresh; no transport, mount,
// scheduler, credential handling or employee authorization. Host admits evidence.
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual as equal} from 'node:util';
import {validateCatalogMatchText} from './catalogJanuaryLookup.js';
import {inspectJanuaryProviderCodes} from './catalogJanuaryProviderCodes.js';
import {createCatalogAlphaSource} from './catalogAlphaSource.js';
const baseKeys=['tenant','environment','location','sourceRef'];
const native=new Set(['CUSTOM','UPC','EAN','ISBN','ITF','JAN']);
const supplemental=new Set(['STORE_TAG','SKU','GTIN','SUPPLIER_SKU','MANUFACTURER_PART','ALIAS']);
const coverageKeys=[...native,...supplemental,'NAME','TARGET'];
const literal=x=>typeof x==='string'&&x.length<=256&&x.trim().length>0&&!/[\u0000-\u001f\u007f]/u.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const same=(a,b)=>baseKeys.every(k=>literal(a?.[k])&&a[k]===b?.[k]);
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const need=x=>{if(!x)throw Error('CATALOG_REFRESH_INCOMPLETE')};
const positive=x=>Number.isSafeInteger(x)&&x>0;
const unique=xs=>new Set(xs).size===xs.length;
const key=i=>JSON.stringify([i.kind,i.value,i.supplierId??null,i.manufacturerId??null]);
function freeze(x){if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x)}return x}
const detached=x=>structuredClone(x);
function observation(o,scope,kind,providerId,now){
 need(o?.status==='OBSERVED'&&o.kind===kind&&same(o.scope,scope)&&o.providerId===providerId&&Number.isSafeInteger(o.observedAt)&&o.observedAt<=now);
 return o;
}
// admitSource independently establishes source coverage, identity and normalized
// fields, bound to exact collection + selected detail observations. It must not
// simply echo request data. confirmCurrent rechecks that admission before publish.
export function createCatalogAlphaRefresh({scope,provider,admitSource,confirmCurrent,maxRows,maxDetails,maxAgeMs,clock=Date.now}={}){
 if(scope?.environment!=='test'||!same(scope,scope)||typeof provider?.catalog!=='function'||typeof provider?.product!=='function'||typeof admitSource!=='function'||typeof confirmCurrent!=='function'||typeof clock!=='function'||!positive(maxRows)||maxRows>50000||!positive(maxDetails)||maxDetails>500||!positive(maxAgeMs))throw TypeError('Explicit test source, admission and limits required');
 const bound=freeze(Object.fromEntries(baseKeys.map(k=>[k,scope[k]])));
 let current=null,flight=null,generation=0;
 const now=()=>{const t=clock();need(Number.isSafeInteger(t));return t};
 const result=(status,b=null)=>({status,revision:b?.scope.revision??null,observedAt:b?.observedAt??null,expiresAt:b?.expiresAt??null});
 function invalidate(){generation++;current=null}
 function readCurrentBundle(request){
  if(!same(bound,request))return null;
  try{const t=now();if(current&&(t<Date.parse(current.observedAt)||t>=Date.parse(current.expiresAt)))invalidate();return current}catch{invalidate();return null}
 }
 function refresh({detailProviderIds=[]}={}){
  if(!Array.isArray(detailProviderIds)||detailProviderIds.length>maxDetails||!detailProviderIds.every(id)||!unique(detailProviderIds))return Promise.resolve(result('INVALID_REQUEST'));
  const ids=[...detailProviderIds].sort(),selection=JSON.stringify(ids);
  if(flight)return flight.selection===selection?flight.promise:Promise.resolve(result('BUSY'));
  invalidate();const epoch=generation;
  const assertCurrent=()=>need(epoch===generation);
  const run=async()=>{
   try{
    const started=now();
    const catalog=observation(detached(await provider.catalog()),bound,'catalog',null,now());assertCurrent();
    need(catalog.observedAt>=started&&catalog.traversalFinished===true&&Array.isArray(catalog.data)&&catalog.data.length<=maxRows&&catalog.data.every(r=>object(r)&&id(r.id))&&unique(catalog.data.map(r=>r.id)));
    const rows=new Map(catalog.data.map(r=>[r.id,r]));need(ids.every(i=>rows.has(i)));
    const details=[];
    for(const i of ids){const d=observation(detached(await provider.product(i)),bound,'product',i,now());assertCurrent();need(d.observedAt>=catalog.observedAt&&object(d.data)&&d.data.id===i);details.push(d)}
    const input={scope:bound,catalog,details};
    const a=detached(await admitSource(detached(input)));assertCurrent();
    need(a?.verified===true&&same(a.scope,bound)&&equal(a.catalog,catalog)&&equal(a.details,details)&&['legacy','2026-10'].includes(a.format)&&literal(a.provenance)&&object(a.coverage)&&Object.keys(a.coverage).length===coverageKeys.length&&coverageKeys.every(k=>typeof a.coverage[k]==='boolean')&&Array.isArray(a.members)&&a.members.length===rows.size);
    const seen=new Set(),targets=new Set(),detailRows=new Map(details.map(d=>[d.providerId,d]));
    const records=[],members=[];
    for(const m of a.members){
     const row=rows.get(m?.providerId);need(row&&m.verified===true&&!seen.has(m.providerId)&&id(m.productId)&&(m.variantId===null||id(m.variantId))&&literal(m.name)&&typeof m.active==='boolean'&&Array.isArray(m.supplementalIdentifiers));
     const target=JSON.stringify([m.productId,m.variantId]);need(!targets.has(target));targets.add(target);seen.add(m.providerId);
     const codes=inspectJanuaryProviderCodes(row,{providerId:m.providerId,format:a.format});need(codes.status==='OBSERVED'&&!codes.duplicatePairs);
     const identifiers=codes.codes.map(c=>({kind:c.type,value:c.code,verified:true,provenance:a.provenance}));
     if(codes.legacySku!==null)identifiers.push({kind:'SKU',value:codes.legacySku,verified:true,provenance:a.provenance});
     for(const i of m.supplementalIdentifiers){
      need(supplemental.has(i?.kind)&&literal(i.value)&&literal(i.provenance)&&i.verified===true&&(i.kind==='SUPPLIER_SKU'?id(i.supplierId):i.supplierId==null)&&(i.kind==='MANUFACTURER_PART'?id(i.manufacturerId):i.manufacturerId==null));
      identifiers.push({kind:i.kind,value:i.value,verified:true,provenance:i.provenance,...(i.kind==='SUPPLIER_SKU'?{supplierId:i.supplierId}:{}),...(i.kind==='MANUFACTURER_PART'?{manufacturerId:i.manufacturerId}:{})});
     }
     need(unique(identifiers.map(key)));
     const d=detailRows.get(m.providerId);let detail=null;
     if(d){need(m.detail?.verified===true&&equal(m.detail.observation,d)&&['legacy','2026-10'].includes(m.detail.format)&&object(m.detail.fields)&&object(m.detail.references));detail={format:m.detail.format,row:d.data,fields:m.detail.fields,references:m.detail.references}}
     else need(m.detail===null);
     need(m.matchText===undefined||validateCatalogMatchText(m.matchText));
     records.push({productId:m.productId,variantId:m.variantId,variantVerified:true,name:m.name,active:m.active,identifiers,...(m.matchText===undefined?{}:{matchText:m.matchText})});
     members.push({verified:true,productId:m.productId,variantId:m.variantId,providerId:m.providerId,detail});
    }
    const observedAt=catalog.observedAt,expiresAt=started+maxAgeMs;need(Number.isSafeInteger(expiresAt)&&now()<expiresAt);
    const revised={...bound,revision:randomUUID()};
    const b=freeze({verified:true,scope:revised,observedAt:new Date(observedAt).toISOString(),expiresAt:new Date(expiresAt).toISOString(),snapshot:{...revised,coverage:a.coverage,records},members});
    // Reuse existing bridge's immutable source/mapping/detail consistency check.
    const validation=createCatalogAlphaSource({scope:bound,readCurrentBundle:async()=>b,maxObservationAgeMs:maxAgeMs,clock});
    need(await validation.readCurrent(revised));assertCurrent();
    need(await confirmCurrent(detached({input,admission:a,bundle:b}))===true);assertCurrent();
    const publishAt=now();need(publishAt>=observedAt&&publishAt<expiresAt);current=b;return result('PUBLISHED',b);
   }catch{return result('UNAVAILABLE')}
  };
  const promise=Promise.resolve().then(run).finally(()=>{flight=null});flight={selection,promise};return promise;
 }
 return Object.freeze({refresh,readCurrentBundle,invalidate});
}
