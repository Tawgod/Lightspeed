import {createAlphaReadReceipt} from './alphaReadReceipt.js';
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
export function createAlphaReadComposition({environment='test',authorize,createCatalogAlphaLookup,createCatalogAlphaTargetMapping,readCurrent,authorizeProjection,readMapping,admitDomain,mapDomainTarget,domainAdapters,catalogProduct,inventoryProjection,productTargetMapping,provider,authorityFailure,confirmDisclosure,confirmAuthority,completeActivity,captureRetrieval}={}){
 const dispatch=domainAdapters===undefined?null:createAlphaDomainDispatch(domainAdapters);
 if(dispatch){if(admitDomain!==undefined||mapDomainTarget!==undefined)throw TypeError('Use one domain dispatch contract');({admitDomain,mapDomainTarget}=dispatch)}
 if(environment!=='test'||[authorize,createCatalogAlphaLookup,createCatalogAlphaTargetMapping,readCurrent,authorizeProjection,readMapping,admitDomain,mapDomainTarget].some(f=>typeof f!=='function')||typeof provider?.fetchImpl!=='function')throw TypeError('Test composition requires explicit trusted callbacks and isolated transport');
 if(productTargetMapping!==undefined&&(typeof productTargetMapping!=='function'||!catalogProduct))throw TypeError('Explicit product-only mapping requires Catalog projection');
 const catalog=createCatalogAlphaLookup({readCurrent,authorizeProjection});
 const mapping=createCatalogAlphaTargetMapping({getLookup:catalog.getLookup,readMapping});
 let productAdmission;
 if(catalogProduct!==undefined){
   if(!dispatch||Object.hasOwn(domainAdapters.admissions,'product.read')||typeof catalogProduct?.createCatalogAlphaProductProjection!=='function'||typeof catalogProduct?.readObservation!=='function')throw TypeError('Catalog product composition requires exclusive explicit registration and trusted evidence reader');
   productAdmission=catalogProduct.createCatalogAlphaProductProjection({mapTarget:productTargetMapping??mapping,readObservation:catalogProduct.readObservation,authorizeProjection});
   if(typeof productAdmission!=='function')throw TypeError('Catalog product admission callback required');
 }
 let inventoryAdmission;
 if(inventoryProjection!==undefined){
   if(!dispatch||Object.hasOwn(domainAdapters.admissions,'inventory.read')||typeof inventoryProjection?.createInventoryAlphaProjection!=='function'||typeof inventoryProjection?.readObservation!=='function')throw TypeError('Inventory composition requires exclusive explicit registration and trusted evidence reader');
   const {createInventoryAlphaProjection,readObservation,clock,maxObservationAgeMs,maxEffectiveAgeMs}=inventoryProjection;
   inventoryAdmission=createInventoryAlphaProjection({mapTarget:mapping,readObservation,authorizeProjection,clock,maxObservationAgeMs,maxEffectiveAgeMs});
   if(typeof inventoryAdmission!=='function')throw TypeError('Inventory admission callback required');
 }
 return createAlphaSharedReadHandler({
   environment,authorityFailure,confirmDisclosure,confirmAuthority,completeActivity,captureRetrieval,
   authorize:(req,q)=>held.has(q.operation)?null:authorize(req,q),
   getLookup:catalog.getLookup,
   ...(dispatch?{assertAvailable:q=>{if(!(productAdmission&&q.operation==='product.read')&&!(inventoryAdmission&&q.operation==='inventory.read'))return dispatch.assertAvailable(q)}}:{}),
   mapTarget:q=>q.operation==='product.read'&&productTargetMapping?productTargetMapping(q):targetOps.has(q.operation)?mapping(q):mapDomainTarget(q),
   admit:q=>lookupOps.has(q.operation)?catalog.admit(q):productAdmission&&q.operation==='product.read'?productAdmission(q):inventoryAdmission&&q.operation==='inventory.read'?inventoryAdmission(q):admitDomain(q),
   createSources:createAlphaReadSources(provider)
 });
}

// Per-request isolated runtime seam. The Security owner supplies session-token
// extraction and a one-shot authority factory; no credential parsing here.
export function createAlphaProtectedReadHandler({enabled=false,environment='test',authority,readSessionToken,composition,catalogProofIndex,classifyActivity,requestInventory,requestDomains,requireFinalAuthority=false}={}){
 if(environment!=='test')throw TypeError('Isolated test runtime only');
 const unavailable=res=>{res.writeHead(503,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});return res.end(JSON.stringify({version:'hc.alpha.read/1',readOnly:true,error:{code:'READ_UNAVAILABLE'}}))};
 if(enabled!==true)return async(_req,res)=>unavailable(res);
 const keys=['createCatalogAlphaLookup','createCatalogAlphaTargetMapping','readCurrent','readMapping','domainAdapters','catalogProduct','provider'];
 const requestBoundInventory=requestInventory!==undefined;
 if(requestBoundInventory?(authority!==undefined||typeof requestInventory?.bindEvidence!=='function'||typeof requestInventory?.createAuthority!=='function'||!composition?.inventoryProjection):typeof authority?.bindRequest!=='function')throw TypeError('One explicit Security authority and Inventory binding contract required');
 if(typeof requireFinalAuthority!=='boolean'||(classifyActivity!==undefined&&typeof classifyActivity!=='function'))throw TypeError('Trusted activity classifier required');
 if(typeof readSessionToken!=='function'||!composition||Object.keys(composition).some(k=>!keys.includes(k)&&k!=='inventoryProjection'&&k!=='productTargetMapping')||keys.some(k=>!Object.hasOwn(composition,k)))throw TypeError('Explicit owner dependencies required');
 if(catalogProofIndex!==undefined&&(typeof catalogProofIndex?.bindRequest!=='function'||typeof composition.catalogProduct?.createCatalogAlphaProductProjection!=='function'))throw TypeError('Trusted Catalog proof index required');
 if(requestDomains!==undefined&&(typeof requestDomains?.createAdapters!=='function'||Object.keys(composition.domainAdapters?.admissions??{}).length||Object.keys(composition.domainAdapters?.mappings??{}).length))throw TypeError('Exclusive request-local domain registration required');
 const deps=Object.freeze({...composition});
 return async(req,res)=>{
  let handler,evidence,retrieval,domain;
  try{
   try{
   const token=await readSessionToken(req);
   if(requestBoundInventory){
    evidence=requestInventory.bindEvidence();
    if(!evidence||['readObservation','readInventoryEvidence','confirmDisclosure','close'].some(k=>typeof evidence[k]!=='function'))return unavailable(res);
   }
   const factory=requestBoundInventory?requestInventory.createAuthority({readInventoryEvidence:evidence.readInventoryEvidence}):authority;
   const bound=factory.bindRequest(req,token);
   if(!bound||['authorize','authorizeProjection','getFailure'].some(k=>typeof bound[k]!=='function'))return unavailable(res);
   const guard=catalogProofIndex?.bindRequest();
   if(catalogProofIndex&&(!guard||typeof guard.readObservation!=='function'||typeof guard.confirmDisclosure!=='function'))return unavailable(res);
   if((classifyActivity&&typeof bound.completeActivity!=='function')||(requireFinalAuthority&&typeof bound.confirmDisclosure!=='function'))return unavailable(res);
   if(requestDomains)retrieval=createAlphaReadReceipt();
   domain=requestDomains?requestDomains.createAdapters({authorizeProjection:bound.authorizeProjection,readRetrievalReceipt:retrieval.read}):null;
   if(requestDomains&&(!domain||typeof domain.confirmDisclosure!=='function'||typeof domain.close!=='function'))return unavailable(res);
   const domainAdapters=domain?{admissions:domain.admissions,mappings:domain.mappings}:deps.domainAdapters;
   handler=createAlphaReadComposition({...deps,domainAdapters,...(typeof bound.confirmDisclosure==='function'?{confirmAuthority:q=>bound.confirmDisclosure(q)}:{}),...(retrieval?{captureRetrieval:retrieval.capture}:{}),...(evidence?{inventoryProjection:{...deps.inventoryProjection,readObservation:evidence.readObservation}}:{}),...(classifyActivity?{completeActivity:async q=>{const legitimate=await classifyActivity(req,{operation:q.operation,input:q.input});if(legitimate===false)return true;if(legitimate!==true)return false;return bound.completeActivity()}}:{}),...(guard?{catalogProduct:{...deps.catalogProduct,readObservation:guard.readObservation}}:{}),...((guard||evidence||domain)?{confirmDisclosure:q=>q.operation==='product.read'&&guard?guard.confirmDisclosure(q):q.operation==='inventory.read'&&evidence?evidence.confirmDisclosure(q):domain&&Object.hasOwn(domainAdapters.admissions,q.operation)?domain.confirmDisclosure(q):true}:{}),environment,authorize:bound.authorize,authorizeProjection:bound.authorizeProjection,authorityFailure:bound.getFailure});
   }catch{return unavailable(res)}
   return await handler(req,res);
  }finally{try{domain?.close?.()}finally{try{retrieval?.close()}finally{evidence?.close?.()}}}
 };
}
