// Core-owned test composition of the existing shared API and Catalog adapters.
import {createAlphaSharedReadHandler,createAlphaReadSources} from '../../routes/alphaSharedReads.js';
const lookupOps=new Set(['catalog.lookup','catalog.name','catalog.selection']);
const targetOps=new Set(['product.read','inventory.read','catalog.productCustomFields']);
const held=new Set(['configuration.account','configuration.outlets','configuration.registers']);
export function createAlphaReadComposition({environment='test',authorize,createCatalogAlphaLookup,createCatalogAlphaTargetMapping,readCurrent,authorizeProjection,readMapping,admitDomain,mapDomainTarget,provider}={}){
 if(environment!=='test'||[authorize,createCatalogAlphaLookup,createCatalogAlphaTargetMapping,readCurrent,authorizeProjection,readMapping,admitDomain,mapDomainTarget].some(f=>typeof f!=='function')||typeof provider?.fetchImpl!=='function')throw TypeError('Test composition requires explicit trusted callbacks and isolated transport');
 const catalog=createCatalogAlphaLookup({readCurrent,authorizeProjection});
 const mapping=createCatalogAlphaTargetMapping({getLookup:catalog.getLookup,readMapping});
 return createAlphaSharedReadHandler({
   environment,
   authorize:(req,q)=>held.has(q.operation)?null:authorize(req,q),
   getLookup:catalog.getLookup,
   mapTarget:q=>targetOps.has(q.operation)?mapping(q):mapDomainTarget(q),
   admit:q=>lookupOps.has(q.operation)?catalog.admit(q):admitDomain(q),
   createSources:createAlphaReadSources(provider)
 });
}
