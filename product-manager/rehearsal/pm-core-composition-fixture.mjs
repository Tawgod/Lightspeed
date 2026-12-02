// Product Manager isolated integration fixture. Place beside core-alpha-consumer.mjs.
// Foundation modules remain owned by Core and Catalog. No real requests or credentials.
import assert from 'node:assert/strict';
import {createAlphaReadComposition} from '../../services/lightspeed/alphaReadComposition.js';
import {createCatalogAlphaLookup} from '../../.catalog-source/services/lightspeed/catalogAlphaLookup.js';
import {createCatalogAlphaTargetMapping} from '../../.catalog-source/services/lightspeed/catalogAlphaTargetMapping.js';
import {createCatalogAlphaProductProjection} from '../../.catalog-source/services/lightspeed/catalogAlphaProductProjection.js';

const freeze = value => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};
const scope = freeze({tenant:'fictional',environment:'test',location:'outlet',sourceRef:'fixture',revision:'r1'});
const authority = freeze({binding:'fictional-test',scope});
const observedAt='2026-12-01T00:00:00.000Z';
const snapshot=freeze({...scope,coverage:{CUSTOM:true,NAME:true,TARGET:true},records:[
  {productId:'P',variantId:null,variantVerified:true,name:'Kit',active:true,identifiers:[{kind:'CUSTOM',value:'0001',verified:true,provenance:'fixture'}]},
  {productId:'P',variantId:'V',variantVerified:true,name:'Kit variant',active:true,identifiers:[{kind:'CUSTOM',value:'0001',verified:true,provenance:'fixture'}]},
  {productId:'Q',variantId:null,variantVerified:true,name:'Other kit',active:true,identifiers:[{kind:'CUSTOM',value:'0002',verified:true,provenance:'fixture'}]}
]});
const verified = value => ({state:'VERIFIED',value});
const money = (amount,supplierId=null,outletId=null) => ({amount,currency:'USD',basis:'fixture',supplierId,outletId});
const vendorId = (p,v) => `VENDOR-${p}${v===null?'':'-'+v}`;
const rowFor = (p,v) => ({id:vendorId(p,v),name:p==='Q'?'Other kit':v===null?'Kit':'Kit variant',sku:'0003',product_codes:[{type:'UPC',code:'0004'},{type:'UPC',code:'0005'},{type:'CUSTOM',code:p==='Q'?'0002':'0001'}],private:'canary'});

export function createPmCompositionFixture({denyPhase,withholdMoney=false,staleEvidence=false}={}) {
  const calls=[],providerPaths=[];
  let currentDeny=denyPhase;
  const handler=createAlphaReadComposition({
    authorize:async (_req,q)=>q.phase===currentDeny?null:authority,
    createCatalogAlphaLookup,createCatalogAlphaTargetMapping,
    readCurrent:async()=>({verified:true,snapshot,observedAt}),
    readMapping:async q=>({verified:true,...q,providerId:vendorId(q.canonicalId,q.variantId)}),
    authorizeProjection:async()=>true,
    domainAdapters:{admissions:{},mappings:{}},
    catalogProduct:{createCatalogAlphaProductProjection,readObservation:async q=>{
      const row=rowFor(q.productId,q.variantId);
      if(q.providerId!==row.id)return null;
      assert.deepEqual(q.raw.data,row);
      const {revision,...rawScope}=scope;
      return {verified:true,scope:{...scope,revision:staleEvidence?'r2':revision},productId:q.productId,variantId:q.variantId,providerId:row.id,
        raw:{status:'OBSERVED',kind:'product',scope:rawScope,providerId:row.id,observedAt:q.raw.observedAt,data:row},
        observedAt:new Date(q.raw.observedAt).toISOString(),format:'legacy',references:{categories:['C'],brands:[],tags:['T'],suppliers:['S']},
        fields:{name:verified(row.name),sku:{...verified('0003'),source:'legacy-sku'},description:verified('Line\nTwo'),
          retail:withholdMoney?{state:'UNKNOWN'}:verified(money('0.00',null,scope.location)),
          wholesale:withholdMoney?{state:'REDACTED'}:verified(money('1.2300')),categoryId:verified('C'),brandId:verified(null),tagIds:verified(['T']),
          supplierLinks:verified([{productId:q.productId,variantId:q.variantId,supplierId:'S',codeState:'VERIFIED',supplierCode:'0006',costState:'VERIFIED',cost:money('2.00','S')}]),
          identifiers:verified([{kind:'UPC',value:'0004'},{kind:'UPC',value:'0005'},{kind:'CUSTOM',value:q.productId==='Q'?'0002':'0001'},{kind:'SKU',value:'0003',source:'legacy-sku'}])}};
    }},
    provider:{domain:'fictional',token:'fixture',fetchImpl:async(url,opts)=>{
      assert.equal(opts.method,'GET');
      const path=new URL(url).pathname;
      providerPaths.push(path);
      const row=snapshot.records.map(r=>rowFor(r.productId,r.variantId)).find(r=>r.id===path.split('/').at(-1));
      assert.ok(row,'Only fixture product reads permitted');
      return new Response(JSON.stringify({data:row}),{status:200});
    }}
  });
  async function get(url) {
    assert.equal(typeof url,'string');
    assert.ok(url.startsWith('/api/hc/v1/'),'Only existing shared GET routes allowed');
    let status,body;
    await handler({method:'GET',url},{writeHead(s){status=s},end(b){body=JSON.parse(b)}});
    calls.push({url,status,body:structuredClone(body)});
    return {status,body};
  }
  return {get,calls,providerPaths,denyAt(phase){currentDeny=phase}};
}
