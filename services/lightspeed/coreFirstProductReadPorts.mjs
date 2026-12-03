// CR-05: one independently reviewed product.read release, using the existing
// Core runtime, Security authority and Catalog proof adapters. No connection
// discovery, credential copy, synthetic membership, policy issuer or writer.
import {isDeepStrictEqual as equal} from 'node:util';
const deploymentIds={projectId:'c9c7d020-6fce-4b53-b308-8e7034c0b046',environmentId:'7efa9be9-b138-4d1b-872e-9ebba461c5fe'};
const exact=(v,ks)=>v&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const label=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(x)&&x!=='unknown';
const scopeKeys=['tenant','environment','location','sourceRef','revision'];
const fields=['productId','variantId','name','sku','description','retail','wholesale','categoryId','brandId','tagIds','supplierLinks','identifiers'];
const utc=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const fn=x=>typeof x==='function';
const unavailable=()=>Error('Reviewed product read unavailable');
// Review comes from an independent, current owner admission port, not environment
// flags or request arguments. Target-only evidence must be a Catalog owner release;
// this module never constructs a lookup index or claims namespace coverage.
export function createCoreFirstProductReadPorts({enabled=false,environment='test',deployment,review,readReviewedRelease,openReadConnection,confirmConnection,catalog,security,clock=Date.now}={}){
 if(environment!=='test'||typeof enabled!=='boolean')throw TypeError('Isolated development only');
 if(!enabled)return null;
 if(!equal(deployment,deploymentIds)||!exact(review,['reference','domain','scope','target','fields','expiresAt'])||!label(review.reference)||typeof review.domain!=='string'||!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(review.domain)||!exact(review.scope,scopeKeys)||review.scope.environment!=='test'||!scopeKeys.every(k=>label(review.scope[k]))||!exact(review.target,['productId','variantId','providerId'])||!id(review.target.productId)||!(review.target.variantId===null||id(review.target.variantId))||!id(review.target.providerId)||!Array.isArray(review.fields)||!['productId','variantId'].every(k=>review.fields.includes(k))||review.fields.some(k=>!fields.includes(k))||new Set(review.fields).size!==review.fields.length||!utc(review.expiresAt)||![readReviewedRelease,openReadConnection,confirmConnection,clock,catalog?.currentScope,catalog?.source?.readCurrent,catalog?.source?.readMapping,catalog?.source?.readObservation,catalog?.catalogProofIndex?.bindRequest,catalog?.createCatalogAlphaLookup,catalog?.createCatalogAlphaTargetMapping,catalog?.createCatalogAlphaProductProjection,security?.createHcInstoreProductAuthority,security?.readScope,security?.readGrant,security?.checkAuthorityFence,security?.classifyActivity].every(fn))throw TypeError('Exact owner release and existing adapters required');
 const approved=structuredClone(review),target=approved.target,scope=approved.scope;
 const current=()=>{try{const now=clock();return Number.isSafeInteger(now)&&now<Date.parse(approved.expiresAt)&&equal(readReviewedRelease(),approved)&&equal(catalog.currentScope(),scope)}catch{return false}};
 const binding=()=>({reference:approved.reference,domain:approved.domain,scope:structuredClone(scope),target:structuredClone(target)});
 const connectionCurrent=async()=>{try{return current()&&await confirmConnection(binding())===true&&current()}catch{return false}};
 const targetMatches=(input)=>input?.id===target.productId&&input?.variantId===target.variantId;
 const allowedProjection=p=>p?.data?.productId===target.productId&&p.data.variantId===target.variantId&&Object.keys(p.data).every(k=>approved.fields.includes(k));
 let built=false;
 async function buildProtectedReads({session,resolveTool,readSessionToken,operations}={}){
  if(built||!equal(operations,['product.read'])||typeof session?.beginRequest!=='function'||!fn(resolveTool)||!fn(readSessionToken)||!await connectionCurrent())throw unavailable();
  built=true;
  const conn=await openReadConnection(binding());
  if(!exact(conn,['reference','domain','token','fetchImpl'])||conn.reference!==approved.reference||conn.domain!==approved.domain||typeof conn.token!=='string'||!conn.token.trim()||!fn(conn.fetchImpl)||!await connectionCurrent())throw unavailable();
  const fetchImpl=async(url,options)=>{
   // Core's existing transport supplies method, bearer, limits and no redirects.
   // This outer egress fence narrows it to ONE exact approved provider target.
   if(url!=='https://'+approved.domain+'.retail.lightspeed.app/api/2.0/products/'+encodeURIComponent(target.providerId)||options?.method!=='GET'||options.body!==undefined||options.redirect!=='error'||!await connectionCurrent())throw unavailable();
   const response=await conn.fetchImpl(url,options);
   if(!await connectionCurrent())throw unavailable();
   return response;
  };
  const readCurrent=async q=>current()&&equal(q,scope)?catalog.source.readCurrent(q):null;
  const readMapping=async q=>{
   if(!current()||!equal(q?.scope,scope)||q.canonicalId!==target.productId||q.variantId!==target.variantId)return null;
   const mapped=await catalog.source.readMapping(q);
   return current()&&mapped?.verified===true&&equal(mapped.scope,scope)&&mapped.canonicalId===target.productId&&mapped.variantId===target.variantId&&mapped.providerId===target.providerId?mapped:null;
  };
  const proofIndex=Object.freeze({bindRequest(){
   const guard=catalog.catalogProofIndex.bindRequest();
   if(!fn(guard?.readObservation)||!fn(guard?.confirmDisclosure))throw unavailable();
   return Object.freeze({
    readObservation:async q=>{
     if(!current()||!equal(q?.scope,scope)||q.productId!==target.productId||q.variantId!==target.variantId||q.providerId!==target.providerId)return null;
     const proof=await guard.readObservation(q);return current()?proof:null;
    },
    confirmDisclosure:async q=>current()&&q?.operation==='product.read'&&targetMatches(q.input)&&equal(q.authority?.scope,scope)&&allowedProjection(q.projection)&&await guard.confirmDisclosure(q)===true&&current()
   });
  }});
  const authority=security.createHcInstoreProductAuthority({enabled:true,session,requestBound:true,sessionPermissions:true,toolScopedPermissions:true,specialOrdersSearch:true,
   resolveTool:(req,op)=>resolveTool(req,op)==='products'?'products':null,
   readScope:async q=>{
    if(!current())return null;const mapped=await security.readScope(q);
    return current()&&mapped?.site===q.context.site&&equal(mapped.scope,scope)?mapped:null;
   },
   readGrant:async(q,p)=>{
    if(!current()||q.operation!=='catalog.product.read'||!equal(q.scope,scope)||!targetMatches(q.target))return null;
    const grant=await security.readGrant(q,p);return current()?grant:null;
   },
   checkAuthorityFence:q=>current()&&(!q.projection||allowedProjection(q.projection))?security.checkAuthorityFence(q):'UNAVAILABLE'
  });
  if(!fn(authority?.bindRequest))throw unavailable();
  return {authority,readSessionToken,requireFinalAuthority:true,classifyActivity:(req,q)=>current()&&q.operation==='product.read'&&targetMatches(q.input)?security.classifyActivity(req,q):null,catalogProofIndex:proofIndex,
   composition:{createCatalogAlphaLookup:catalog.createCatalogAlphaLookup,createCatalogAlphaTargetMapping:catalog.createCatalogAlphaTargetMapping,readCurrent,readMapping,domainAdapters:{admissions:{},mappings:{}},catalogProduct:{createCatalogAlphaProductProjection:catalog.createCatalogAlphaProductProjection,readObservation:catalog.source.readObservation},provider:{domain:conn.domain,token:conn.token,fetchImpl,clock}}
  };
 }
 return Object.freeze({buildProtectedReads,verifySourceReady:connectionCurrent});
}
