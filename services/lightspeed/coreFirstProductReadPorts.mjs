// CR-05: one independently reviewed product.read release, using the existing
// Core runtime, Security authority and Catalog proof adapters. No connection
// discovery, credential copy, synthetic membership, policy issuer or writer.
import {isDeepStrictEqual as equal} from 'node:util';
const deploymentIds={projectId:'bb6eb74e-5990-44d0-abb5-d65ed89e4154',environmentId:'64f32196-52c6-4f42-a299-406e181adde8'};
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
export function createCoreFirstProductReadPorts({enabled=false,environment='test',deployment,review,readReviewedRelease,openReadConnection,confirmConnection,catalog,security,serviceReadOnly=false,clock=Date.now}={}){
 if(environment!=='test'||typeof enabled!=='boolean'||typeof serviceReadOnly!=='boolean')throw TypeError('Isolated development only');
 if(!enabled)return null;
 const targetOnly=catalog?.targetOnly;
 if(targetOnly!==undefined&&(!fn(targetOnly?.currentScope)||!fn(targetOnly?.mapTarget)||!fn(targetOnly?.catalogProofIndex?.bindRequest)||catalog.source!==undefined||catalog.catalogProofIndex!==undefined||catalog.currentScope!==undefined))throw TypeError('Exclusive Catalog target-only owner adapter required');
 if(serviceReadOnly&&(!targetOnly||security!==undefined))throw TypeError('Exclusive service read mode requires reviewed target-only Catalog adapter');
 const source=targetOnly?{readCurrent:()=>null,readMapping:()=>null,readObservation:()=>null}:catalog?.source;
 const currentScope=targetOnly?.currentScope??catalog?.currentScope, proofIndexOwner=targetOnly?.catalogProofIndex??catalog?.catalogProofIndex;
 if(!equal(deployment,deploymentIds)||!(exact(review,['reference','domain','scope','target','fields','expiresAt'])||exact(review,['reference','domain','scope','target','fields','expiresAt','productApiVersion'])&&review.productApiVersion==='2026-10')||!label(review.reference)||typeof review.domain!=='string'||!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(review.domain)||!exact(review.scope,scopeKeys)||review.scope.environment!=='test'||!scopeKeys.every(k=>label(review.scope[k]))||!exact(review.target,['productId','variantId','providerId'])||!id(review.target.productId)||!(review.target.variantId===null||id(review.target.variantId))||!id(review.target.providerId)||!Array.isArray(review.fields)||!['productId','variantId'].every(k=>review.fields.includes(k))||review.fields.some(k=>!fields.includes(k))||new Set(review.fields).size!==review.fields.length||!utc(review.expiresAt)||![readReviewedRelease,openReadConnection,confirmConnection,clock,currentScope,source?.readCurrent,source?.readMapping,source?.readObservation,proofIndexOwner?.bindRequest,catalog?.createCatalogAlphaLookup,catalog?.createCatalogAlphaTargetMapping,catalog?.createCatalogAlphaProductProjection,...(serviceReadOnly?[]:[security?.createHcInstoreProductAuthority,security?.readScope,security?.readGrant,security?.checkAuthorityFence,security?.classifyActivity])].every(fn))throw TypeError('Exact owner release and existing adapters required');
 const approved=structuredClone(review),target=approved.target,scope=approved.scope,productApiVersion=approved.productApiVersion??'2.0';
 const current=()=>{try{const now=clock();return Number.isSafeInteger(now)&&now<Date.parse(approved.expiresAt)&&equal(readReviewedRelease(),approved)&&equal(currentScope(),scope)}catch{return false}};
 const binding=()=>({reference:approved.reference,domain:approved.domain,scope:structuredClone(scope),target:structuredClone(target),...(approved.productApiVersion?{productApiVersion}:{})});
 const connectionCurrent=async()=>{try{return current()&&await confirmConnection(binding())===true&&current()}catch{return false}};
 const targetMatches=(input)=>input?.id===target.productId&&input?.variantId===target.variantId;
 const allowedProjection=p=>p?.data?.productId===target.productId&&p.data.variantId===target.variantId&&Object.keys(p.data).every(k=>approved.fields.includes(k));
 let built=false;
 async function buildReadComposition(){
  if(built||!await connectionCurrent())throw unavailable();
  built=true;
  const conn=await openReadConnection(binding());
  if(!exact(conn,['reference','domain','token','fetchImpl'])||conn.reference!==approved.reference||conn.domain!==approved.domain||typeof conn.token!=='string'||!conn.token.trim()||!fn(conn.fetchImpl)||!await connectionCurrent())throw unavailable();
  const fetchImpl=async(url,options)=>{
   // Core's existing transport supplies method, bearer, limits and no redirects.
   // This outer egress fence narrows it to ONE exact approved provider target.
   if(url!=='https://'+approved.domain+'.retail.lightspeed.app/api/'+productApiVersion+'/products/'+encodeURIComponent(target.providerId)||options?.method!=='GET'||options.body!==undefined||options.redirect!=='error'||!await connectionCurrent())throw unavailable();
   const response=await conn.fetchImpl(url,options);
   if(!await connectionCurrent())throw unavailable();
   return response;
  };
  const readCurrent=async q=>current()&&equal(q,scope)?source.readCurrent(q):null;
  const readMapping=async q=>{
   if(!current()||!equal(q?.scope,scope)||q.canonicalId!==target.productId||q.variantId!==target.variantId)return null;
   const mapped=await source.readMapping(q);
   return current()&&mapped?.verified===true&&equal(mapped.scope,scope)&&mapped.canonicalId===target.productId&&mapped.variantId===target.variantId&&mapped.providerId===target.providerId?mapped:null;
  };
  const proofIndex=Object.freeze({bindRequest(){
   const guard=proofIndexOwner.bindRequest();
   if(!fn(guard?.readObservation)||!fn(guard?.confirmDisclosure))throw unavailable();
   return Object.freeze({
    readObservation:async q=>{
     if(!current()||!equal(q?.scope,scope)||q.productId!==target.productId||q.variantId!==target.variantId||q.providerId!==target.providerId)return null;
     const proof=await guard.readObservation(q);return current()?proof:null;
    },
    confirmDisclosure:async q=>current()&&q?.operation==='product.read'&&targetMatches(q.input)&&equal(q.authority?.scope,scope)&&allowedProjection(q.projection)&&await guard.confirmDisclosure(q)===true&&current()
   });
  }});
  return {catalogProofIndex:proofIndex,composition:{createCatalogAlphaLookup:catalog.createCatalogAlphaLookup,createCatalogAlphaTargetMapping:catalog.createCatalogAlphaTargetMapping,readCurrent,readMapping,domainAdapters:{admissions:{},mappings:{}},catalogProduct:{createCatalogAlphaProductProjection:catalog.createCatalogAlphaProductProjection,readObservation:source.readObservation},...(targetOnly?{productTargetMapping:async q=>{
    if(!current()||q.operation!=='product.read'||!equal(q.authority?.scope,scope)||q.canonicalId!==target.productId||q.variantId!==target.variantId)return null;
    const m=await targetOnly.mapTarget(q);return current()&&m?.verified===true&&m.revision===scope.revision&&m.canonicalId===target.productId&&m.variantId===target.variantId&&m.providerId===target.providerId?m:null;
   }}:{}),provider:{domain:conn.domain,token:conn.token,fetchImpl,clock,productApiVersion}}};
 }
 async function buildProtectedReads({session,resolveTool,readSessionToken,operations}={}){
  if(serviceReadOnly||!equal(operations,['product.read'])||typeof session?.beginRequest!=='function'||!fn(resolveTool)||!fn(readSessionToken))throw unavailable();
  const prepared=await buildReadComposition();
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
  return {authority,readSessionToken,requireFinalAuthority:true,classifyActivity:(req,q)=>current()&&q.operation==='product.read'&&targetMatches(q.input)?security.classifyActivity(req,q):null,...prepared};
 }
 // Internal service composition only. The paired authenticated encrypted
 // Security link must independently authorize the exact reviewed read.
 // No browser route, employee session, token export or generic provider relay.
 async function buildReviewedServiceRead(){
  if(!serviceReadOnly||!targetOnly)throw unavailable();
  const prepared=await buildReadComposition();
  return Object.freeze({...prepared,review:structuredClone(approved),isCurrent:connectionCurrent});
 }
 return Object.freeze({buildProtectedReads,buildReviewedServiceRead,verifySourceReady:connectionCurrent});
}

// Existing Hobby Corner lightspeed-api service owns this internal composition.
// This is not a route, deployment authorization, caller authentication, or a
// credential transport to Tools. The consumer deployment is a separate fact
// from the owner service, and independently current service review is required.
const canonicalService=Object.freeze({projectId:'f7e91de7-43f6-472e-b4ca-46b0623f8e0e',environmentId:'c562fbb2-8431-4beb-834d-6938b3a2ad10',serviceId:'ed2adc5f-686b-4cc7-98d8-15e50b4efe95'});
export function createCoreCanonicalFirstProductReadPorts({enabled=false,environment='test',service,consumerDeployment,verifyService,readConnection,review,readReviewedRelease,catalog,security,serviceReadOnly=false,clock=Date.now}={}){
 if(environment!=='test'||typeof enabled!=='boolean'||typeof serviceReadOnly!=='boolean')throw TypeError('Isolated development only');
 if(!enabled)return null;
 if(review?.productApiVersion!=='2026-10'||!equal(service,canonicalService)||!equal(consumerDeployment,deploymentIds)||!fn(verifyService)||!fn(readConnection))throw TypeError('Exact canonical service and consumer review required');
 const context=q=>({service:{...canonicalService},consumerDeployment:{...deploymentIds},operation:'product.read',reference:q.reference,domain:q.domain,scope:structuredClone(q.scope),target:structuredClone(q.target),...(q.productApiVersion?{productApiVersion:q.productApiVersion}:{})});
 const confirmConnection=async q=>{try{return await verifyService(context(q))===true}catch{return false}};
 const openReadConnection=async q=>{
  if(!await confirmConnection(q))throw unavailable();
  // readConnection is owner-local. No caller receives the returned credential;
  // the existing Core transport consumes it, fenced to the reviewed GET.
  const conn=await readConnection(context(q));
  if(!await confirmConnection(q))throw unavailable();
  return conn;
 };
 return createCoreFirstProductReadPorts({enabled,environment,deployment:consumerDeployment,review,readReviewedRelease,openReadConnection,confirmConnection,catalog,security,serviceReadOnly,clock});
}
