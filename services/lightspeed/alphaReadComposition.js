// Core-owned test composition of the existing shared API and Catalog adapters.
import {createAlphaSharedReadHandler,createAlphaReadSources,ALPHA_READ_ROUTES} from '../../routes/alphaSharedReads.js';
const lookupOps=new Set(['catalog.lookup','catalog.name','catalog.selection']);
const targetOps=new Set(['product.read','inventory.read','catalog.productCustomFields']);
const held=new Set(['configuration.account','configuration.outlets','configuration.registers']);
// Explicit owner adapters: no generic fallback or availability inferred from raw provider data.
const admissionOps=new Set(ALPHA_READ_ROUTES.map(([op])=>op).filter(op=>!lookupOps.has(op)&&!held.has(op)));
const mappingOps=new Set(['customer.read','customer.credit','purchaseOrder.read','purchaseOrder.receipts','sale.read','fulfillment.read','sale.search.customer']);
function checkedAdapters(value,allowed){
 if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw TypeError('Explicit domain adapter map required');
 const copy=Object.create(null);
 for(const key of Reflect.ownKeys(value)){
  const descriptor=Object.getOwnPropertyDescriptor(value,key);
  if(!allowed.has(key)||typeof descriptor.value!=='function')throw TypeError('Invalid domain adapter registration');
  copy[key]=descriptor.value;
 }
 return Object.freeze(copy);
}
export function createAlphaDomainDispatch({admissions,mappings}={}){
 const a=checkedAdapters(admissions,admissionOps),m=checkedAdapters(mappings,mappingOps);
 const requireAdapter=(map,op)=>{if(!Object.hasOwn(map,op))throw Error('UNAVAILABLE');return map[op]};
 return Object.freeze({
  assertAvailable({operation,input}){
   if(lookupOps.has(operation))return;
   requireAdapter(a,operation);
   if(mappingOps.has(operation))requireAdapter(m,operation);
   if(operation==='sale.search'&&input.customerId!==undefined)requireAdapter(m,'sale.search.customer');
  },
  admitDomain:q=>requireAdapter(a,q.operation)(q),
  mapDomainTarget:q=>requireAdapter(m,q.operation)(q)
 });
}
export function createAlphaReadComposition({environment='test',authorize,createCatalogAlphaLookup,createCatalogAlphaTargetMapping,readCurrent,authorizeProjection,readMapping,admitDomain,mapDomainTarget,domainAdapters,catalogProduct,provider}={}){
 const dispatch=domainAdapters===undefined?null:createAlphaDomainDispatch(domainAdapters);
 if(dispatch){if(admitDomain!==undefined||mapDomainTarget!==undefined)throw TypeError('Use one domain dispatch contract');({admitDomain,mapDomainTarget}=dispatch)}
 if(environment!=='test'||[authorize,createCatalogAlphaLookup,createCatalogAlphaTargetMapping,readCurrent,authorizeProjection,readMapping,admitDomain,mapDomainTarget].some(f=>typeof f!=='function')||typeof provider?.fetchImpl!=='function')throw TypeError('Test composition requires explicit trusted callbacks and isolated transport');
 const catalog=createCatalogAlphaLookup({readCurrent,authorizeProjection});
 const mapping=createCatalogAlphaTargetMapping({getLookup:catalog.getLookup,readMapping});
 let productAdmission;
 if(catalogProduct!==undefined){
   if(!dispatch||Object.hasOwn(domainAdapters.admissions,'product.read')||typeof catalogProduct?.createCatalogAlphaProductProjection!=='function'||typeof catalogProduct?.readObservation!=='function')throw TypeError('Catalog product composition requires exclusive explicit registration and trusted evidence reader');
   productAdmission=catalogProduct.createCatalogAlphaProductProjection({mapTarget:mapping,readObservation:catalogProduct.readObservation,authorizeProjection});
   if(typeof productAdmission!=='function')throw TypeError('Catalog product admission callback required');
 }
 return createAlphaSharedReadHandler({
   environment,
   authorize:(req,q)=>held.has(q.operation)?null:authorize(req,q),
   getLookup:catalog.getLookup,
   ...(dispatch?{assertAvailable:q=>{if(!(productAdmission&&q.operation==='product.read'))return dispatch.assertAvailable(q)}}:{}),
   mapTarget:q=>targetOps.has(q.operation)?mapping(q):mapDomainTarget(q),
   admit:q=>lookupOps.has(q.operation)?catalog.admit(q):productAdmission&&q.operation==='product.read'?productAdmission(q):admitDomain(q),
   createSources:createAlphaReadSources(provider)
 });
}
