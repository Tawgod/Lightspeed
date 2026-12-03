// Native reciprocal acceptance, using actual owner modules and independent fictional inputs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHcInstoreSession} from '../.security-source/services/security/hcInstoreSession.mjs';
import {createHcInstoreProductAuthority} from '../.security-source/services/security/hcInstoreProductAuthority.mjs';
import {createCatalogAlphaLookup} from '../.catalog-source/services/lightspeed/catalogAlphaLookup.js';
import {createCatalogAlphaTargetMapping} from '../.catalog-source/services/lightspeed/catalogAlphaTargetMapping.js';
import {createCatalogAlphaProductProjection} from '../.catalog-source/services/lightspeed/catalogAlphaProductProjection.js';
import {createJanuaryCustomerSearchDomain,createJanuaryCustomerSourceProof} from '../.customer-source/services/lightspeed/januaryOrderEvidence.js';
import {fingerprintLightspeedPayload as fingerprint} from '../services/lightspeed/idempotency.js';
import {createAlphaProtectedReadHandler} from '../services/lightspeed/alphaReadComposition.js';
const freeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x)}return x};
const scope={tenant:'fixture',environment:'test',location:'O',sourceRef:'catalog',revision:'r1'},customerScope={...scope,sourceRef:'customers',revision:'c1'};
const ctx={tenant:scope.tenant,environment:'test',site:'store',device:'desk',audience:'tools',generation:'g1'};
const kinds=['STORE_TAG','SKU','UPC','EAN','ISBN','GTIN','SUPPLIER_SKU','MANUFACTURER_PART','ALIAS','CUSTOM','ITF','JAN'];
const fields=['name','description','supplierDescription','brand','manufacturer','identifier'];
const code=(kind,value,extra={})=>({kind,value,verified:true,provenance:'reviewed fixture',...extra});
const row=(productId,name,identifiers,matchText,variantId=null)=>({productId,variantId,variantVerified:true,name,active:true,identifiers,matchText});
const snapshot=freeze({...scope,coverage:Object.fromEntries([...kinds,'NAME','TARGET'].map(k=>[k,true])),records:[
 row('P','Kit',[code('SKU','0003'),code('UPC','0001'),code('CUSTOM','0002'),code('SUPPLIER_SKU','0004',{supplierId:'S1'})],{description:['Reviewed dragon'],supplierDescription:['Reviewed beast'],brand:['Northstar'],manufacturer:['Maker One']},'V'),
 row('P2','Kit Expansion',[code('SKU','0002'),code('SUPPLIER_SKU','0004',{supplierId:'S2'})],{description:[],supplierDescription:[],brand:[],manufacturer:[]})
]});
const full={identifierKinds:kinds,matchFields:fields,supplierScope:{mode:'ALL'},manufacturerScope:{mode:'ALL'},customerFields:['name','phone','email'],targets:['P','P2'],customers:['C1','C2']};
const assigned=freeze({revision:'p1',tools:['orders','scanner'],operations:['catalog.product.read','customer.search'],policy:{toolPolicies:{orders:{operations:['catalog.product.read','customer.search'],policy:full},scanner:{operations:['catalog.product.read'],policy:{...full,identifierKinds:['UPC'],matchFields:['name'],supplierScope:null,manufacturerScope:null,customerFields:[]}}}}});
const relate=(need,have)=>need===null||have?.mode==='ALL'||need.mode==='EXACT'&&have?.mode==='EXACT'&&need.id===have.id;
const permitted=(q,p)=>q.searchScope.identifierKinds.every(k=>p.identifierKinds.includes(k))&&q.searchScope.matchFields.every(k=>(q.operation==='customer.search'?p.customerFields:p.matchFields).includes(k))&&relate(q.searchScope.supplierScope,p.supplierScope)&&relate(q.searchScope.manufacturerScope,p.manufacturerScope);
test('C2/C5 actual owner scope + Catalog rank and Customer current source through shared native HTTP',async t=>{
 const observedAt=new Date(Date.now()-1000).toISOString();
 const rows=[{id:'REMOTE-C1',name:'Demo User',first_name:'Demo',last_name:'User',phone:'5550100000',email:'one@example.invalid'},{id:'REMOTE-C2',name:'Demo User',first_name:'Demo',last_name:'User',phone:'5550100001',email:'two@example.invalid'}];
 const searches=[['Demo User','name','first_name=Demo&last_name=User',rows],['5550100000','phone','phone=5550100000',[rows[0]]],['one@example.invalid','email','email=one%40example.invalid',[rows[0]]]];
 const reviewed=new Map(searches.map(([q,searchField,_path,data])=>[q,freeze({verified:true,operation:'customer.search',input:{q,limit:20},scope:customerScope,searchField,providerInput:{q,limit:20},rawDigest:fingerprint(data),sourceRevision:'customer-r1',observedAt,complete:true})]));
 let tool='orders',catalogCurrent=true,customerCurrent=true,withdrawAtDisclose=false,withdrawAfterTouch=false;
 const calls={pin:0,active:0,load:0,query:0,provider:0,touch:0,proof:0,close:0},storeRows=new Map(),seen=new Set();
 const state={employeeId:'42',status:'ACTIVE',employmentGeneration:'e1',permissionRevision:'p1'};
 const session=createHcInstoreSession({enabled:true,identity:{verifyPin:async()=>{calls.pin++;return {status:'VERIFIED',employee:{id:'42',active:true,employeeNumber:null}}},checkActive:async()=>{calls.active++;throw Error('routine identity forbidden')}},verifyContext:()=>ctx,admitLogin:()=>true,requestMaxMs:5000,continuousSession:{readState:()=>structuredClone(state),loadPermissions:()=>{calls.load++;return structuredClone(assigned)}},store:{insert:r=>{storeRows.set(r.key,structuredClone(r));return true},get:k=>structuredClone(storeRows.get(k)??null),revoke:k=>{const r=storeRows.get(k);if(!r)return false;r.revoked=true;r.revision++;return true},touch:(k,v,at,idle,last)=>{const r=storeRows.get(k);if(!r||r.revoked||r.revision!==v)return false;r.revision++;r.idleUntil=idle;r.lastActivityAt=last;calls.touch++;if(withdrawAfterTouch)customerCurrent=false;return true}}});
 const login=await session.login({}, {employeeId:'42',pin:'1234'});assert.equal(login.status,'AUTHENTICATED');
 const readCurrent=async s=>catalogCurrent&&s.revision===scope.revision?{verified:true,snapshot,observedAt}:null;
 const evaluate=(q,s)=>{calls.query++;assert.equal(s.tools.length,1);const p=s.policy;return {grant:{...q,revision:s.revision,allowed:permitted(q,p),restricted:false,visibility:'FULL_QUERY'},evaluateCandidate:x=>{const customer=q.operation==='customer.search';return {...x,revision:s.revision,allowed:permitted(x,p)&&(customer?p.customers.includes(x.target.customerId):p.targets.includes(x.target.id)),restricted:false,fields:customer?['customerId','name']:['productId','variantId','name','active'],...(!customer?{supplierIds:x.searchScope.supplierScope?.mode==='EXACT'?[x.searchScope.supplierScope.id]:[],identifierKinds:p.identifierKinds}:{})}}}};
 const owner=createHcInstoreProductAuthority({enabled:true,session,requestBound:true,sessionPermissions:true,toolScopedPermissions:true,specialOrdersSearch:true,resolveTool:()=>tool,readScope:()=>catalogCurrent?{site:ctx.site,scope}:null,readCustomerScope:()=>customerCurrent?{site:ctx.site,scope:customerScope}:null,readQueryPolicy:evaluate,readCustomerQueryPolicy:evaluate,readGrant:()=>{throw Error('detail held in this fixture')},checkAuthorityFence:({route})=>(route==='customer.search'?customerCurrent:catalogCurrent)?'CURRENT':'UNAVAILABLE'});
 const authority={bindRequest(req,token){const bound=owner.bindRequest(req,token);return {...bound,authorize:async(r,q)=>{const a=await bound.authorize(r,q);if(a&&q.phase==='disclose'&&q.operation==='customer.search'&&withdrawAtDisclose)customerCurrent=false;return a}}}};
 const requestDomains={createAdapters({authorizeProjection,readRetrievalReceipt}){
  const current=q=>{calls.proof++;const e=reviewed.get(q.input.q);return customerCurrent&&e?.searchField===q.searchField?e:null};
  const customer=createJanuaryCustomerSearchDomain({fingerprint,readRetrievalReceipt,readSourceProof:createJanuaryCustomerSourceProof({fingerprint,readCurrent:current,readRetrievalReceipt}),readMapping:q=>['C1','C2'].includes(q.canonicalId)?{verified:true,scope:customerScope,canonicalId:q.canonicalId,providerId:'REMOTE-'+q.canonicalId}:null,resolveCanonical:q=>['REMOTE-C1','REMOTE-C2'].includes(q.providerId)?{verified:true,type:'customer',providerId:q.providerId,canonicalId:q.providerId.slice(7),scope:customerScope}:null,authorizeProjection,maxAgeMs:120000});
  return {...customer,close:()=>{calls.close++;customer.close()}};
 }};
 const lookup=options=>{const l=createCatalogAlphaLookup(options);return {...l,getLookup:async s=>{const r=await l.getLookup(s);if(r)seen.add(r);return r}}};
 const handler=createAlphaProtectedReadHandler({enabled:true,authority,readSessionToken:()=>login.token,requireFinalAuthority:true,classifyActivity:()=>true,requestDomains,composition:{createCatalogAlphaLookup:lookup,createCatalogAlphaTargetMapping,readCurrent,readMapping:async()=>null,domainAdapters:{admissions:{},mappings:{}},catalogProduct:{createCatalogAlphaProductProjection,readObservation:async()=>null},provider:{domain:'fictional',token:'fixture',fetchImpl:async(url,opts)=>{assert.equal(opts.method,'GET');calls.provider++;const path=url.split('.app')[1];for(const [_q,_field,params,data] of searches)if(path==='/api/2026-04/search?type=customers&page_size=20&'+params)return new Response(JSON.stringify({data}));throw Error('unexpected fixture path')}}}});
 const server=createServer(handler);await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 try{
  const base='http://127.0.0.1:'+server.address().port+'/api/hc/v1';
  async function get(path,status=200){const r=await fetch(base+path);assert.equal(r.status,status,path);const b=await r.json();if(status!==200)assert.equal(b.data,undefined);return b.data}
  for(const [p,id] of [['/catalog/lookup?value=0003','P'],['/catalog/lookup?value=0001','P'],['/catalog/lookup?kind=CUSTOM&value=0002','P'],['/catalog/lookup?kind=SUPPLIER_SKU&supplierId=S1&value=0004','P'],['/catalog/selection?productId=P&variantId=V','P']])assert.equal((await get(p)).candidates[0].productId,id);
  assert.equal((await get('/catalog/lookup?value=0002')).status,'AMBIGUOUS');assert.equal((await get('/catalog/lookup?value=0004')).status,'AMBIGUOUS');assert.equal((await get('/catalog/lookup?value=missing')).status,'NO_MATCH');
  assert.deepEqual((await get('/catalog/search?q=Kit')).candidates.map(x=>x.productId),['P','P2']);
  assert.equal((await get('/catalog/search?q=Kit&limit=1')).status,'INCOMPLETE');
  for(const [q,f] of [['Reviewed dragon','description'],['Reviewed beast','supplierDescription'],['Northstar','brand'],['Maker One','manufacturer'],['0003','identifier']]){
   const v=await get('/catalog/search?q='+encodeURIComponent(q)+'&matchFields=name,'+f);assert.equal(v.status,'CANDIDATES');assert.deepEqual(v.candidates.map(x=>x.productId),['P']);assert.doesNotMatch(JSON.stringify(v),/matchText|description|score|supplierDescription/);
  }
  assert.equal((await get('/catalog/search?q=Reviewed%20dragon')).status,'NO_MATCH');
  assert.equal(calls.provider,0);assert.equal(seen.size,1);
  tool='scanner';await get('/catalog/lookup?value=0001',403);await get('/catalog/search?q=Kit&matchFields=name,description',403);await get('/customers/search?q=Demo',403);assert.equal(calls.provider,0);tool='orders';
  for(const [q,_f,_p,data] of searches)assert.deepEqual(await get('/customers/search?q='+encodeURIComponent(q)),data.map(x=>({customerId:x.id.slice(7),name:x.name})));
  assert.equal(calls.provider,3);assert.equal(calls.proof,6);await get('/customers/C1',403);assert.equal(calls.provider,3);
  const before=calls.touch;withdrawAtDisclose=true;await get('/customers/search?q=Demo%20User',503);assert.equal(calls.touch,before);withdrawAtDisclose=false;customerCurrent=true;
  withdrawAfterTouch=true;await get('/customers/search?q=Demo%20User',503);assert.equal(calls.touch,before+1);withdrawAfterTouch=false;customerCurrent=true;
  catalogCurrent=false;await get('/catalog/lookup?value=0001',503);
  assert.equal(calls.pin,1);assert.equal(calls.load,1);assert.equal(calls.active,0);
  t.diagnostic('C2_C5_OWNER '+JSON.stringify({...calls,resolverInstances:seen.size}));
 }finally{await new Promise(resolve=>server.close(resolve))}
});
