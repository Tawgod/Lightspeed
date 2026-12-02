// Isolated product, Catalog lookup and Inventory read consumer of the canonical shared session. No route or live grants.
import {randomBytes} from 'node:crypto';
import {isDeepStrictEqual as equal} from 'node:util';
import {selectHcToolPolicySnapshot} from './hcToolPolicySnapshot.mjs';
import {describeHcSearchScope} from './hcSpecialOrdersSearchScope.mjs';
import {describeHcEssentialRead,essentialReadTargets} from './hcEssentialReadScope.mjs';
const operation='catalog.product.read';
const coreKeys=['tenant','environment','location','sourceRef','revision'];
const contextKeys=['tenant','environment','site','device','audience','generation'];
const literal=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(x);
const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const employee=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const plain=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
const exact=(x,keys)=>plain(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const known=(x,keys)=>plain(x)&&Object.keys(x).every(k=>keys.includes(k));
const unique=(x,valid)=>Array.isArray(x)&&x.length<=500&&x.every(valid)&&new Set(x).size===x.length;
const fields=['productId','variantId','name','active','sku','description','retail','wholesale','categoryId','brandId','tagIds','supplierLinks','supplierLinks.supplierId','supplierLinks.supplierCode','supplierLinks.cost','identifiers','identifiers.kind','identifiers.value'];
const kinds=['STORE_TAG','SKU','UPC','EAN','ISBN','GTIN','ALIAS','CUSTOM','ITF','JAN'];
const searchKinds=[...kinds,'SUPPLIER_SKU','MANUFACTURER_PART'];
const moneyKeys=['amount','currency','basis'];
const money=x=>x===null||exact(x,moneyKeys)&&typeof x.amount==='string'&&/^(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,8})?$/.test(x.amount)&&typeof x.currency==='string'&&/^[A-Z]{3}$/.test(x.currency)&&typeof x.basis==='string'&&x.basis.length>0&&x.basis.length<=256;
const text=x=>x===null||typeof x==='string'&&x.length<=16384&&!x.includes('\0');
const target=x=>exact(x,['id','variantId'])&&id(x.id)&&(x.variantId===null||id(x.variantId));
const lookupOps=new Set(['catalog.lookup','catalog.name','catalog.selection']);
const queryText=x=>typeof x==='string'&&x.length<=256&&x.trim().length>0&&!/[\u0000-\u001f\u007f]/u.test(x);
function queryInput(op,x){
 if(op==='catalog.lookup')return exact(x,['value','kind'])&&queryText(x.value)&&kinds.includes(x.kind);
 if(op==='catalog.name')return exact(x,['q','limit'])&&queryText(x.q)&&Number.isInteger(x.limit)&&x.limit>=1&&x.limit<=100;
 if(op==='catalog.selection')return exact(x,['productId','variantId'])&&id(x.productId)&&(x.variantId===null||id(x.variantId));
 return false;
}
function lookupData(op,input,data){
 if(!exact(data,['status','complete','candidates'])||typeof data.complete!=='boolean'||!Array.isArray(data.candidates)||data.candidates.length>100)return false;
 const n=data.candidates.length;
 if(!data.candidates.every(c=>exact(c,['productId','variantId','name','active'])&&id(c.productId)&&(c.variantId===null||id(c.variantId))&&queryText(c.name)&&typeof c.active==='boolean'))return false;
 if(new Set(data.candidates.map(c=>JSON.stringify([c.productId,c.variantId]))).size!==n)return false;
 if(op==='catalog.selection'&&(n>1||data.candidates.some(c=>c.productId!==input.productId||c.variantId!==input.variantId)))return false;
 if(op==='catalog.name'&&n>input.limit)return false;
 switch(data.status){
  case 'EXACT_UNIQUE':return op!=='catalog.name'&&data.complete&&n===1;
  case 'NO_MATCH':return data.complete&&n===0;
  case 'AMBIGUOUS':return op==='catalog.lookup'&&n>=2;
  case 'CANDIDATES':return op==='catalog.name'&&data.complete&&n>0;
  case 'INCOMPLETE':return !data.complete;
  default:return false;
 }
}
const inventoryFields=['productId','variantId','outletId','quantity','unit','asOf','wholesaleValue','retailValue'];
const utc=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const decimal=x=>typeof x==='string'&&/^-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,8})?$/.test(x);
const inventoryMoney=x=>x===null||exact(x,moneyKeys)&&decimal(x.amount)&&typeof x.currency==='string'&&/^[A-Z]{3}$/.test(x.currency)&&queryText(x.basis);
function inventoryProjection(p,t,g){
 if(!exact(p,['revision','complete','observedAt','data'])||p.revision!==g.scope.revision||typeof p.complete!=='boolean'||!utc(p.observedAt))return false;
 const d=p.data;
 if(!known(d,inventoryFields)||!inventoryFields.slice(0,6).every(k=>Object.hasOwn(d,k))||!Object.keys(d).every(k=>g.fields.includes(k))||d.productId!==t.id||d.variantId!==t.variantId||d.outletId!==g.scope.location||!id(d.outletId))return false;
 if(d.unit!==null&&!queryText(d.unit)||d.asOf!==null&&(!utc(d.asOf)||Date.parse(d.asOf)>Date.parse(p.observedAt)))return false;
 if(d.quantity===null){if(p.complete||['wholesaleValue','retailValue'].some(k=>Object.hasOwn(d,k)&&d[k]!==null))return false;}
 else if(!decimal(d.quantity)||!queryText(d.unit)||!utc(d.asOf))return false;
 return ['wholesaleValue','retailValue'].every(k=>!Object.hasOwn(d,k)||inventoryMoney(d[k]));
}
const scope=x=>exact(x,coreKeys)&&coreKeys.every(k=>literal(x[k]))&&x.environment==='test';
const context=x=>exact(x,contextKeys)&&contextKeys.every(k=>literal(x[k]))&&x.environment==='test';
function permits(data,t,g){
 if(!known(data,fields.filter(k=>!k.includes('.')&&k!=='active'))||data.productId!==t.id||!Object.hasOwn(data,'variantId')||data.variantId!==t.variantId)return false;
 const allowed=new Set(g.fields);if(!Object.keys(data).every(k=>allowed.has(k)))return false;
 for(const k of ['name','sku','description'])if(Object.hasOwn(data,k)&&!text(data[k]))return false;
 for(const k of ['categoryId','brandId'])if(Object.hasOwn(data,k)&&data[k]!==null&&!id(data[k]))return false;
 for(const k of ['retail','wholesale'])if(Object.hasOwn(data,k)&&!money(data[k]))return false;
 if(Object.hasOwn(data,'tagIds')&&!unique(data.tagIds,id))return false;
 if(Object.hasOwn(data,'supplierLinks')){
  if(!Array.isArray(data.supplierLinks)||data.supplierLinks.length>500)return false;
  const seen=new Set();for(const l of data.supplierLinks){
   if(!known(l,['supplierId','supplierCode','cost'])||!id(l.supplierId)||seen.has(l.supplierId)||!g.supplierIds.includes(l.supplierId)||!Object.keys(l).every(k=>allowed.has('supplierLinks.'+k))||Object.hasOwn(l,'supplierCode')&&!text(l.supplierCode)||Object.hasOwn(l,'cost')&&!money(l.cost))return false;
   seen.add(l.supplierId);
  }
 }
 if(Object.hasOwn(data,'identifiers')){
  if(!Array.isArray(data.identifiers)||data.identifiers.length>500)return false;
  const seen=new Set();for(const i of data.identifiers){
   if(!exact(i,['kind','value'])||!allowed.has('identifiers.kind')||!allowed.has('identifiers.value')||!g.identifierKinds.includes(i.kind)||typeof i.value!=='string'||!i.value.length||i.value.length>256)return false;
   const k=JSON.stringify([i.kind,i.value]);if(seen.has(k))return false;seen.add(k);
  }
 }
 return true;
}
// readScope and readGrant are trusted server-only adapters. They must independently
// read current admitted source and policy, not echo client input or cached grants.
// bindRequest is one-shot, per incoming request; discard it after response.
export function createHcInstoreProductAuthority({enabled=false,session,readScope,readGrant,readQueryGrant,readInventoryScope,readInventoryGrant,readInventoryEvidence,requestBound=false,checkAuthorityFence,readQueryPolicy,sessionPermissions=false,resolveTool,evaluateRelatedGrant,toolScopedPermissions=false,specialOrdersSearch=false,readCustomerScope,readCustomerQueryPolicy,essentialReads=false,readEssentialScope,readEssentialPolicy}={}){
 // Compatibility mode is retained only for existing isolated fixture callers.
 // New runtime composition must opt into the bounded request decision and supply
 // independent local currentness fences; no fallback on missing fence.
 const ready=enabled===true&&typeof session?.verify==='function'&&typeof readScope==='function'&&typeof readGrant==='function'&&(!requestBound||typeof session.beginRequest==='function'&&typeof checkAuthorityFence==='function')&&(!sessionPermissions||requestBound&&typeof resolveTool==='function')&&(!toolScopedPermissions||sessionPermissions)&&(!specialOrdersSearch||toolScopedPermissions)&&(!essentialReads||specialOrdersSearch);
 return Object.freeze({bindRequest(req,token){
  let initial,initialRoute,candidateGrants,lease,evaluateCandidate,assignedPolicy,initialTool,searchScope,essentialScope,stage='new',failure=null,approved=null;
  const binding=randomBytes(32).toString('base64url');
  const fail=(status='DENIED')=>{failure??=status;stage='failed';return null;};
  const matches=a=>exact(a,['binding','scope'])&&a.binding===binding&&equal(a.scope,initial?.scope);
  async function fence(){
   if(toolScopedPermissions&&resolveTool(req,initialRoute)!==initialTool)return fail();
   const s=await lease.checkCurrent();
   if(s!=='CURRENT')return fail(s==='NOT_VERIFIED'?'SESSION_REQUIRED':'UNAVAILABLE');
   // Synchronous local revision/current-source check, NOT another policy decision.
   const f=checkAuthorityFence({route:initialRoute,decision:structuredClone(initial),projection:approved===null?null:structuredClone(approved),...(toolScopedPermissions?{tool:initialTool}:{})});
   if(f!=='CURRENT')return fail(f==='DENIED'?'DENIED':'UNAVAILABLE');
   return initial;
  }
  async function current(t,route){
   if(!ready)return fail('UNAVAILABLE');
   if(requestBound&&initial)return fence();
   const s=await (requestBound?session.beginRequest(req,token):session.verify(req,token));
   if(s?.status==='UNAVAILABLE')return fail('UNAVAILABLE');
   if(s?.status!=='AUTHENTICATED')return fail('SESSION_REQUIRED');
   if(!employee(s.employee?.id)||s.employee.active!==true||!context(s.scope))return fail();
   if(requestBound){if(typeof s.checkCurrent!=='function')return fail('UNAVAILABLE');lease=s;}
   const ctx=structuredClone(s.scope),actor=s.employee.id;
   const inventory=route==='inventory.read',customer=route==='customer.search';
   const permission=essentialScope?.operation??(customer?'customer.search':inventory?'inventory.snapshot.read':operation);
   let assigned=sessionPermissions?s.permissionSnapshot:undefined;
   if(sessionPermissions){
    const tool=resolveTool(req,route);
    if(!assigned||!literal(assigned.revision)||!Array.isArray(assigned.tools)||!Array.isArray(assigned.operations)||!literal(tool)||typeof s.completeActivity!=='function')return fail('UNAVAILABLE');
    if(toolScopedPermissions){
     const selected=selectHcToolPolicySnapshot(assigned,tool);
     if(selected.status!=='SELECTED')return fail(selected.status);
     assigned=selected.snapshot;initialTool=tool;
    }
    if(!assigned.tools.includes(tool)||!assigned.operations.includes(permission))return fail();
    if(essentialScope?.type==='custom-field-value'&&!assigned.operations.includes('catalog.reference.read'))return fail();
    assignedPolicy=structuredClone(assigned);
   }
   if(inventory&&[readInventoryScope,readInventoryGrant,readInventoryEvidence].some(f=>typeof f!=='function'))return fail('UNAVAILABLE');
   if(customer&&[readCustomerScope,readCustomerQueryPolicy].some(f=>typeof f!=='function'))return fail('UNAVAILABLE');
   if(essentialScope&&(typeof readEssentialPolicy!=='function'||typeof (essentialScope.type==='customer'?readCustomerScope:readEssentialScope)!=='function'))return fail('UNAVAILABLE');
   const map=essentialScope?(essentialScope.type==='customer'?readCustomerScope:readEssentialScope):customer?readCustomerScope:inventory?readInventoryScope:readScope;
   const mapped=structuredClone(await map({employeeId:actor,context:structuredClone(ctx),...(essentialScope&&essentialScope.type!=='customer'?{route}: {})}));
   if(mapped===null||mapped===undefined)return fail('UNAVAILABLE');
   if(!exact(mapped,['site','scope'])||mapped.site!==ctx.site||!scope(mapped.scope)||mapped.scope.tenant!==ctx.tenant)return fail();
   const query={employeeId:actor,context:ctx,scope:mapped.scope,operation:permission,target:structuredClone(t)};
   let g;
   if(essentialScope){
    const request={...query,route,readScope:structuredClone(essentialScope)};
    const p=await readEssentialPolicy(structuredClone(request),structuredClone(assigned));
    if(!exact(p,['grant','evaluateCandidate'])||typeof p.evaluateCandidate!=='function')return fail('UNAVAILABLE');
    evaluateCandidate=p.evaluateCandidate;g=structuredClone(p.grant);
    if(g==null)return fail('UNAVAILABLE');
    if(!exact(g,[...Object.keys(request),'revision','allowed','restricted','visibility'])||!Object.keys(request).every(k=>equal(g[k],request[k]))||!literal(g.revision)||g.allowed!==true||g.restricted!==false||g.visibility!==essentialScope.mode)return fail();
   }else if(lookupOps.has(route)||customer){
    const request={...query,route,...(specialOrdersSearch?{searchScope:structuredClone(searchScope)}:{})};
    if(requestBound){
     const evaluate=customer?readCustomerQueryPolicy:readQueryPolicy;
     if(typeof evaluate!=='function')return fail('UNAVAILABLE');
     const p=await evaluate(structuredClone(request),structuredClone(assigned));
     if(!exact(p,['grant','evaluateCandidate'])||typeof p.evaluateCandidate!=='function')return fail('UNAVAILABLE');
     evaluateCandidate=p.evaluateCandidate;g=structuredClone(p.grant);
    }else{
     if(typeof readQueryGrant!=='function')return fail('UNAVAILABLE');
     g=structuredClone(await readQueryGrant(structuredClone(request)));
    }
    if(g==null)return fail('UNAVAILABLE');
    // FULL_QUERY is independently resolved coverage of the exact query universe,
    // including existence, status and completeness. A candidate grant alone is insufficient.
    if(!exact(g,[...Object.keys(request),'revision','allowed','restricted','visibility'])||!Object.keys(request).every(k=>equal(g[k],request[k]))||!literal(g.revision)||g.allowed!==true||g.restricted!==false||g.visibility!=='FULL_QUERY')return fail();
   }else if(inventory){
    g=structuredClone(await readInventoryGrant(structuredClone(query),structuredClone(assigned)));
    if(g==null)return fail('UNAVAILABLE');
    if(!exact(g,[...Object.keys(query),'revision','allowed','restricted','fields'])||!Object.keys(query).every(k=>equal(g[k],query[k]))||!literal(g.revision)||g.allowed!==true||g.restricted!==false||!unique(g.fields,k=>inventoryFields.includes(k))||!inventoryFields.slice(0,6).every(k=>g.fields.includes(k)))return fail();
   }else{
    g=await targetGrant(query);if(!g)return null;
   }
   if(initial&&!equal(initial,g))return fail();
   if(sessionPermissions&&g.revision!==assigned.revision)return fail();
   initial=g;return requestBound?fence():g;
  }
  async function targetGrant(query){return validateTargetGrant(query,structuredClone(await readGrant(structuredClone(query),structuredClone(sessionPermissions?assignedPolicy:undefined))));}
  function validateTargetGrant(query,g){
   if(g==null)return fail('UNAVAILABLE');
   if(!exact(g,[...Object.keys(query),'revision','allowed','restricted','fields','supplierIds','identifierKinds'])||!Object.keys(query).every(k=>equal(g[k],query[k]))||!literal(g.revision)||g.allowed!==true||g.restricted!==false||!unique(g.fields,k=>fields.includes(k))||!['productId','variantId'].every(k=>g.fields.includes(k))||!unique(g.supplierIds,id)||!unique(g.identifierKinds,k=>(specialOrdersSearch&&Object.hasOwn(query,'searchScope')?searchKinds:kinds).includes(k)))return fail();
   return g;
  }
  async function checkCandidates(data,g){
   if(!lookupData(initialRoute,g.target,data))return fail();
   if(requestBound&&candidateGrants)return true; // exact final projection compared by caller
   const grants=[];
   for(const c of data.candidates){
    const q={employeeId:g.employeeId,context:g.context,scope:g.scope,operation,target:{id:c.productId,variantId:c.variantId},...(specialOrdersSearch?{searchScope:structuredClone(searchScope)}:{})};
    const a=requestBound?validateTargetGrant(q,structuredClone(evaluateCandidate(structuredClone(q)))):await targetGrant(q);
    if(!a||requestBound&&a.revision!==g.revision||!['productId','variantId','name','active'].every(k=>a.fields.includes(k))||(!specialOrdersSearch&&initialRoute==='catalog.lookup'&&!a.identifierKinds.includes(g.target.kind))||(specialOrdersSearch&&(!searchScope.identifierKinds.every(k=>a.identifierKinds.includes(k))||searchScope.supplierScope?.mode==='EXACT'&&!a.supplierIds.includes(searchScope.supplierScope.id))))return fail();
    grants.push(a);
   }
   if(candidateGrants&&!equal(candidateGrants,grants))return fail();
   candidateGrants=grants;return true;
  }
  // Customer search permits only identity/name candidate disclosure, never contact data.
  function checkCustomerCandidates(data,g){
   if(!Array.isArray(data)||data.length>g.target.limit||!data.every(c=>exact(c,['customerId','name'])&&id(c.customerId)&&queryText(c.name))||new Set(data.map(c=>c.customerId)).size!==data.length)return fail();
   for(const c of data){
    const q={employeeId:g.employeeId,context:g.context,scope:g.scope,operation:'customer.search',target:{customerId:c.customerId},searchScope:structuredClone(searchScope)};
    const a=structuredClone(evaluateCandidate(structuredClone(q)));
    if(a==null)return fail('UNAVAILABLE');
    if(!exact(a,[...Object.keys(q),'revision','allowed','restricted','fields'])||!Object.keys(q).every(k=>equal(a[k],q[k]))||a.revision!==g.revision||a.allowed!==true||a.restricted!==false||!unique(a.fields,k=>['customerId','name'].includes(k))||!['customerId','name'].every(k=>a.fields.includes(k)))return fail();
   }
   return true;
  }
  function checkEssential(data,g){
   const targets=essentialReadTargets(initialRoute,g.target,data);if(!targets)return fail();
   for(const t of targets){
    if(!assignedPolicy.operations.includes(t.operation))return fail();
    const q={employeeId:g.employeeId,context:g.context,scope:g.scope,route:initialRoute,...t};
    const a=structuredClone(evaluateCandidate(structuredClone(q)));
    if(a==null)return fail('UNAVAILABLE');
    if(!exact(a,[...Object.keys(q),'revision','allowed','restricted'])||!Object.keys(q).every(k=>equal(a[k],q[k]))||a.revision!==g.revision||a.allowed!==true||a.restricted!==false)return fail();
   }
   return true;
  }
  // Additional exact related-resource decisions from the SAME session snapshot.
  // No remote policy reads, implicit reference traversal, or supplier write grants.
  function relatedProductPermits(data,g){
   if(!sessionPermissions)return true; // older isolated fixtures only
   const assigned=assignedPolicy;
   const check=(op,target)=>{
    if(!assigned.operations.includes(op))return fail();
    if(typeof evaluateRelatedGrant!=='function')return fail('UNAVAILABLE');
    const q={employeeId:g.employeeId,context:g.context,scope:g.scope,operation:op,target};
    const a=structuredClone(evaluateRelatedGrant(structuredClone(q),structuredClone(assigned)));
    if(a==null)return fail('UNAVAILABLE');
    if(!exact(a,[...Object.keys(q),'revision','allowed','restricted'])||!Object.keys(q).every(k=>equal(a[k],q[k]))||a.revision!==assigned.revision||a.allowed!==true||a.restricted!==false)return fail();
    return true;
   };
   for(const [field,type] of [['categoryId','category'],['brandId','brand']])if(data[field]!=null&&!check('catalog.reference.read',{type,id:data[field]}))return false;
   for(const tag of data.tagIds??[])if(!check('catalog.reference.read',{type:'tag',id:tag}))return false;
   if(Object.hasOwn(data,'supplierLinks')){
    // Empty collection disclosure requires the separately scoped relationship-set decision.
    if(data.supplierLinks.length===0&&!check('catalog.supplier.link.read',{productId:data.productId,variantId:data.variantId,supplierId:null,fields:['supplierLinks'],visibility:'FULL_SET'}))return false;
    for(const link of data.supplierLinks){
     if(!check('catalog.reference.read',{type:'supplier',id:link.supplierId})||!check('catalog.supplier.link.read',{productId:data.productId,variantId:data.variantId,supplierId:link.supplierId,fields:Object.keys(link).sort()}))return false;
    }
   }
   return true;
  }
  const result=()=>({binding,scope:structuredClone(initial.scope)});
  async function authorize(request,q){
   try{
    if(failure||request!==req)return fail();
    const descriptor=specialOrdersSearch?describeHcSearchScope(q?.operation,q?.input):null;
    const essential=essentialReads?describeHcEssentialRead(q?.operation,q?.input):null;
    if(!(['product.read','inventory.read'].includes(q?.operation)?target(q.input):specialOrdersSearch?descriptor!==null||essential!==null:queryInput(q?.operation,q?.input)))return fail();
    const phase=q.phase,t=structuredClone(q.input);
    if(phase==='before'){
     if(stage!=='new'||q.previous!==null)return fail();
     initialRoute=q.operation;searchScope=descriptor;essentialScope=essential;
    }else if(q.operation!==initialRoute||!matches(q.previous)||!equal(t,initial.target))return fail();
    if(phase==='provider'&&(lookupOps.has(initialRoute)||!['before','provider'].includes(stage))||phase==='beforeAdmission'&&stage!==(lookupOps.has(initialRoute)?'before':'provider')||phase==='disclose'&&stage!=='projected'||!['before','provider','beforeAdmission','disclose'].includes(phase))return fail();
    const g=requestBound&&phase==='disclose'?initial:await current(t,initialRoute);if(!g)return null;
    if(phase==='disclose'){
     const p=q.projection;
     if(!exact(p,['revision','complete','observedAt','data']))return fail();
     if(initialRoute==='inventory.read'){
      const detached=structuredClone(p);
      if(!equal(detached,approved)||!inventoryProjection(detached,t,g))return fail();
      // Inventory-owned independent current observation, not an echo of p.
      const e=structuredClone(await readInventoryEvidence({scope:structuredClone(g.scope),target:structuredClone(t)}));
      if(e==null)return fail('UNAVAILABLE');
      if(!exact(e,['verified','scope','projection'])||e.verified!==true||!equal(e.scope,g.scope)||!equal(e.projection,detached))return fail();
      if(!requestBound&&!await current(t,initialRoute))return null;
     }else if(lookupOps.has(initialRoute)){
      if(p.revision!==g.scope.revision||p.complete!==approved.complete||typeof p.observedAt!=='string'||new Date(p.observedAt).toISOString()!==p.observedAt||!equal(p.data,approved)||!await checkCandidates(p.data,g))return fail();
     }else if(initialRoute==='customer.search'||essentialScope){if(!equal(p,approved))return fail();}
     else if(!equal(p,approved)||!permits(p.data,t,g))return fail();
    }
    if(requestBound&&phase==='disclose'&&!await fence())return null;
    stage=phase;return result();
   }catch{return fail('UNAVAILABLE');}
  }
  async function authorizeProjection(q){
   try{
    if(failure||stage!=='beforeAdmission'||q?.operation!==initialRoute||!equal(q.input,initial.target)||!matches(q.authority)){fail();return false;}
    if(lookupOps.has(initialRoute)){
     const data=structuredClone(q.data),g=requestBound?initial:await current(initial.target,initialRoute);
     if(!g||!await checkCandidates(data,g)){fail();return false;}
     approved=data;if(requestBound&&!await fence())return false;stage='projected';return true;
    }
    if(q.verified!==true||q.revision!==initial.scope.revision||typeof q.complete!=='boolean'||typeof q.observedAt!=='string'||new Date(q.observedAt).toISOString()!==q.observedAt){fail();return false;}
    const p=structuredClone({revision:q.revision,complete:q.complete,observedAt:q.observedAt,data:q.data});
    const g=requestBound?initial:await current(initial.target,initialRoute);if(!g)return false;
    if(initialRoute==='inventory.read'){
     if(!inventoryProjection(p,initial.target,g)){fail();return false;}
     const e=structuredClone(await readInventoryEvidence({scope:structuredClone(g.scope),target:structuredClone(initial.target)}));
     if(e==null){fail('UNAVAILABLE');return false;}
     if(!exact(e,['verified','scope','projection'])||e.verified!==true||!equal(e.scope,g.scope)||!equal(e.projection,p)){fail();return false;}
     if(!requestBound&&!await current(initial.target,initialRoute))return false;
    }else if(initialRoute==='customer.search'){if(!checkCustomerCandidates(p.data,g))return false;}
    else if(essentialScope){if(!checkEssential(p.data,g))return false;}
    else if(!permits(p.data,initial.target,g)||!relatedProductPermits(p.data,g)){fail();return false;}
    approved=p;if(requestBound&&!await fence())return false;stage='projected';return true;
   }catch{fail('UNAVAILABLE');return false;}
  }
  return Object.freeze({authorize,authorizeProjection,getFailure:()=>failure,...(specialOrdersSearch?{confirmDisclosure:async q=>{try{return stage==='disclose'&&!failure&&q?.operation===initialRoute&&equal(q.input,initial.target)&&matches(q.authority)&&exact(q.projection,['revision','complete','observedAt','data'])&&(lookupOps.has(initialRoute)?q.projection.revision===initial.scope.revision&&q.projection.complete===approved.complete&&utc(q.projection.observedAt)&&equal(q.projection.data,approved):equal(q.projection,approved))&&!!await fence();}catch{fail('UNAVAILABLE');return false;}}}:{}),...(sessionPermissions?{completeActivity:async()=>{try{return stage==='disclose'&&!failure&&(!toolScopedPermissions||!!await fence())&&await lease.completeActivity();}catch{fail('UNAVAILABLE');return false;}}}: {})});
 }});
}
