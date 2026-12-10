// Run explicitly against exact current Web checkout; no fixture fallback.
// HC_PM_WEB_SOURCE=/path/to/reviewed/Lightspeed node --test product-manager/operational/demo-review-interface.integration.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import vm from 'node:vm';
import {patchPmReviewInterface,pmPlanBulk,pmRevalidateReview,pmBuildCreateIntent,pmVerifiedReceipt} from './demo-review-interface.mjs';
const root=process.env.HC_PM_WEB_SOURCE;
if(!root)throw Error('HC_PM_WEB_SOURCE must point to the exact reviewed Web source');
const file=p=>resolve(root,p),read=p=>readFileSync(file(p),'utf8');
const native=await import(pathToFileURL(file('shared-web/native-pm-writes.mjs')).href);
const {scannerProductIntent}=await import(pathToFileURL(file('shared-web/native-tool-connections.mjs')).href);
const hashStyle=s=>"'sha256-"+createHash('sha256').update(s,'utf8').digest('base64')+"'";
const hashes=(html,tag)=>[...html.matchAll(new RegExp('<'+tag+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+tag+'>','gi'))].map(m=>hashStyle(m[1]));
const source=read('shared-web/public-mounts.mjs');
const start=source.indexOf('function connectProductManager('),end=source.indexOf('export function createPublicMounts',start);
if(start<0||end<start)throw Error('Current Web mount seam changed');
const anchor='html=patchProductManagerWrites(html,scannerProductIntent);';
const host=source.slice(start,end);
if(host.split(anchor).length!==2)throw Error('Native writer seam changed');
const compose=new Function('hashes','patchProductManagerWrites','scannerProductIntent','patchPmReviewInterface','hashStyle',host.replace(anchor,()=>anchor+'\n html=patchPmReviewInterface(html,{hashStyle});')+'\nreturn connectProductManager;')(hashes,native.patchProductManagerWrites,scannerProductIntent,patchPmReviewInterface,hashStyle);
const html=compose(read('shared-web/public-mount-assets/products.html'));
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
test('exact shared mount composes native writer, shared session and review UI with matching CSP hashes',()=>{new vm.Script(script);assert.ok(html.includes(hashStyle(script)));assert.ok(html.includes(hashStyle(html.match(/<style>([\s\S]*?)<\/style>/)[1])));assert.match(script,/mutate:session\.mutate/);assert.match(script,/function pmPlanBulk/);assert.match(script,/function pmLoadPo/);assert.match(script,/Ensure prefix/);assert.match(html,/<th>Supplier cost<\/th>/);assert.doesNotMatch(html,/unsafe-inline|unsafe-eval/);assert.match(html,/connect-src 'none'/)});
const rc=script.slice(script.indexOf('const reader=(()=>{'),script.indexOf('const view=(()=>{'));
const reader=new Function('structuredClone','URLSearchParams',rc+'\nreturn reader;')(structuredClone,URLSearchParams);
const p1='10000000-0000-4000-8000-000000000001',p2='10000000-0000-4000-8000-000000000002',p3='10000000-0000-4000-8000-000000000003';
const envelope=(data,complete=false)=>({status:200,body:{version:'hc.alpha.read/1',readOnly:true,revision:'hc-live-catalog-2026-10-v1',complete,observedAt:'2026-12-10T20:00:00.000Z',data}});
test('PO lines dedupe by member ID, require independently returned exact variant, withhold unresolved mismatches',async()=>{const calls=[];const c=reader.createProductManagerReadConsumer({get:async p=>{calls.push(p);if(p==='/api/hc/v1/purchase-orders')return envelope({items:[{poId:'PO1',number:'100',date:'2026-12-10',supplierName:'Fixture'}],next:null});if(p==='/api/hc/v1/purchase-orders/PO1')return envelope({poId:'PO1',lines:[{productId:p1},{productId:p2},{productId:p3},{productId:p1}]});if(p.startsWith('/api/hc/v1/catalog/items?'))return envelope([{productId:p1,sku:'0001'},{productId:p2,sku:'0002'}]);if(p.includes('value=0001'))return envelope({status:'CANDIDATES',complete:false,candidates:[{productId:p1,variantId:p1,name:'Fixture variant'}]});if(p.includes('value=0002'))return envelope({status:'CANDIDATES',complete:false,candidates:[{productId:p3,variantId:null,name:'Wrong product'}]});if(p.startsWith('/api/hc/v1/catalog/selection?'))return envelope({status:'VERIFIED_SELECTION',complete:true,candidates:[{productId:p1,variantId:p1,name:'Fixture variant'}]},true);if(p.startsWith('/api/hc/v1/products/'))return envelope({productId:p1,variantId:p1,name:'Fixture variant',sku:'0001'});throw Error('Unexpected path '+p)}});assert.equal((await c.pmPoList()).items.length,1);const p=await c.pmLoadPo('PO1');assert.equal(p.matched,1);assert.equal(p.unresolved,2);assert.equal(p.total,3);assert.equal(p.result.candidates[0].variantId,p1);assert.equal((await c.select(p.result.candidates[0])).variantId,p1);assert.equal(calls.filter(x=>x.includes('catalog/lookup')).length,2)});
test('actual Czar intent validates partial detail prefix, zero retail, and duplicate SKU checks',()=>{const a={productId:p1,variantId:null,name:'Pokemon Booster',sku:'0001',identifiers:[{kind:'CUSTOM',value:'0001'}],retail:{amount:'0',currency:'USD',basis:'price_excluding_tax'},revision:'r',observedAt:'2026-12-10T20:00:00.000Z',complete:false},b={...a,productId:p2,name:'PKU: Pokemon Deck',sku:'0002',identifiers:[{kind:'CUSTOM',value:'0002'}]};const rule={rows:[a,b],field:'name',action:'prefix',value:'PKU: ',validateIntent:native.pmMutationIntent};const p=pmPlanBulk(rule);assert.equal(p.items[0].intent.input.value,'PKU: Pokemon Booster');assert.equal(p.items[1].state,'UNCHANGED');assert.equal(pmPlanBulk({...rule,field:'retail',action:'set',value:'1.25'}).items[0].intent.input.before,'0');assert.ok(pmPlanBulk({...rule,field:'sku',action:'set',value:'0003'}).items.every(x=>x.state==='BLOCKED'));assert.equal(pmRevalidateReview(p,pmPlanBulk(rule)).revalidated,true)});

test('expanded creation uses exact Scanner intent, additional CUSTOM/UPC and zero supplier cost',()=>{const values={name:'Fixture product',sku:'0001',retail:'4.99',supplierId:p1,supplierCode:'0009',supplierPrice:'0',description:'Fixture description',trackInventory:'yes'};const r=pmBuildCreateIntent(values,[{kind:'UPC',value:'0000123'},{kind:'CUSTOM',value:'0005'}],scannerProductIntent);assert.deepEqual(r.codes,[{kind:'CUSTOM',value:'0001'},{kind:'UPC',value:'0000123'},{kind:'CUSTOM',value:'0005'}]);assert.equal(r.suppliers[0].price,'0');assert.equal(r.trackInventory,true);assert.throws(()=>pmBuildCreateIntent(values,[{kind:'CUSTOM',value:'0001'}],scannerProductIntent),/Duplicate identifier/);assert.throws(()=>pmBuildCreateIntent(values,[{kind:'OTHER',value:'123'}],scannerProductIntent));});
test('verified receipt must correspond to expected edited product, including original request recovery',()=>{const r={status:200,body:{state:'verified',retryAllowed:false,result:{requestId:p1,providerId:p2,revision:'alpha2-'+'a'.repeat(64)}}};assert.equal(pmVerifiedReceipt(r,p1,p2),true);assert.equal(pmVerifiedReceipt(r,p1,p3),false);assert.equal(pmVerifiedReceipt(r,p3,p2),false);assert.equal(pmVerifiedReceipt(r,p1,null),true);});
