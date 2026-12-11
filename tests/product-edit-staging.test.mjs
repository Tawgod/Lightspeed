import test from 'node:test';
import assert from 'node:assert/strict';
import {createProductEditStaging} from '../services/lightspeed/productEditStaging.mjs';

const source={
 draft:{draftId:'invoice-1',revision:'r1',supplierId:'supplier',outletId:'store',poId:null,invoiceReference:'0007',currency:'USD'},
 lines:[{lineId:'line',evidenceId:'source-1',quantity:'1',unit:'EACH',unitCost:'5',lineDiscount:'0',lineTotal:'5'}],
 invoiceTotal:'5',charges:[],prefillByLine:{line:{invoiceValues:{name:'Sample pen'}}}
};
const requestId='00000000-0000-4000-8000-000000000001';

// Exercise the repository's query parameters and orchestration without live data.
function fixture(){
 let row, owner, allowReceipt=false;
 const pool={async query(sql,args){
  let rows=[];
  if(sql.includes('INSERT INTO')&&!row){
   owner=args.slice(0,2);
   row={projectId:args[2],sourceKind:args[3],sourceRef:args[4],payload:JSON.parse(args[5]),revision:1,state:'draft',requestId:null};
   rows=[row];
  }else if(owner?.every((v,i)=>v===args[i])){
   if(sql.includes('SELECT')&&(args[2]===row.projectId||args[2]===row.sourceKind))rows=[row];
   if(sql.includes('UPDATE')&&args[2]===row.projectId&&args[3]===row.revision){
    if(sql.includes("SET state='verified'")&&row.state==='pending'&&args[4]===row.requestId){
     row={...row,state:'verified',payload:null,receiptRef:args[5],revision:row.revision+1};rows=[row];
    }else if(row.state==='draft'){
     row=sql.includes("SET state='pending'")
      ?{...row,state:'pending',requestId:args[4],revision:row.revision+1}
      :{...row,payload:JSON.parse(args[4]),revision:row.revision+1};
     rows=[row];
    }
   }
  }
  return {rows:structuredClone(rows)};
 }};
 const identity=employeeId=>({allowed:true,scope:'store',employeeId});
 const service=createProductEditStaging({
  pool,authorize:async (context)=>identity(context),
  readCatalogSource:async()=>({label:'PO 001',rows:[{productId:'p1',variantId:null,name:'Sample',sku:'0001',evidenceRef:'read1'}]}),
  readInvoiceSource:async()=>source,readInvoiceDestinations:async()=>[],readInvoiceResolution:async()=>null,
  readVerifiedReceipt:async (employeeId,query)=>({
   ...query,...identity(employeeId),verified:allowReceipt,allEffectsVerified:allowReceipt,receiptRef:'receipt-1'
  })
 });
 return {service,approveReceipt:()=>{allowReceipt=true}};
}

test('Scanner and Product Manager share one invoice snapshot and enforce owner and revision',async()=>{
 const {service}=fixture(), staged=await service.stageInvoice('alice',{sourceRef:'invoice-1'});
 const reopened=await service.stageInvoice('alice',{sourceRef:'invoice-1'});
 assert.equal(reopened.projectId,staged.projectId);
 const review=await service.invoiceAttention('alice',staged.projectId);
 assert.equal(review.rows[0].prefill.invoiceReference,'0007');
 assert.ok(review.rows[0].issues.some(x=>x.code==='PRODUCT_REVIEW_REQUIRED'));
 const saved=await service.saveInvoiceReview('alice',staged.projectId,1,{lineId:'line',choices:[]});
 assert.equal(saved.revision,2);
 await assert.rejects(service.saveInvoiceReview('alice',staged.projectId,1,{lineId:'line',choices:[]}),/PROJECT_CONFLICT/);
 await assert.rejects(service.open('bob',staged.projectId),/PROJECT_UNAVAILABLE/);
});

test('pending edits survive failed verification; only verified completion clears payload',async()=>{
 const {service,approveReceipt}=fixture();
 const row=await service.stageCatalog('alice',{sourceKind:'po',sourceRef:'po1',label:'PO 001',rows:[
  {productId:'p1',variantId:null,name:'Sample',sku:'0001',evidenceRef:'read1'}
 ]});
 const draft={productId:'p1',variantId:null,evidenceRef:'read1',field:'name',original:'Sample',proposed:'Sample 2'};
 const edited=await service.saveCatalogDrafts('alice',row.projectId,1,[draft]);
 assert.equal((await service.markPending('alice',row.projectId,edited.revision,requestId)).claimed,true);
 assert.equal((await service.markPending('alice',row.projectId,edited.revision,requestId)).claimed,false);
 await assert.rejects(service.complete('alice',row.projectId,requestId),/RECEIPT_UNVERIFIED/);
 assert.equal((await service.open('alice',row.projectId)).payload.rows[0].sku,'0001');
 await assert.rejects(service.saveCatalogDrafts('alice',row.projectId,3,[draft]),/INVALID_DRAFT/);
 approveReceipt();
 const verified=await service.complete('alice',row.projectId,requestId);
 assert.equal(verified.payload,null);
 assert.equal(verified.receiptRef,'receipt-1');
 assert.deepEqual(await service.complete('alice',row.projectId,requestId),verified);
});

import {createProjectAutosave} from '../product-manager/operational/project-autosave.mjs';
test('autosave serializes edits during a save and keeps newer changes after a conflict',async()=>{
 let release;
 const calls=[],states=[];
 const first=new Promise(resolve=>{release=resolve});
 const controller=createProjectAutosave({
  project:{projectId:'one',revision:1},
  save:async args=>{calls.push(args);if(calls.length===1)return first;throw Error('PROJECT_CONFLICT')},
  onStatus:status=>states.push(status),
  clock:{setTimeout:()=>0,clearTimeout:()=>{}}
 });
 controller.change([{value:'old'}]);
 const settling=controller.flush();
 await Promise.resolve();
 controller.change([{value:'new'}]);
 release({projectId:'one',revision:2,updatedAt:'confirmed'});
 assert.equal(await settling,false);
 assert.equal(calls[1].revision,2);
 assert.equal(calls[1].snapshot[0].value,'new');
 assert.equal(states.at(-1).state,'conflict');
 assert.equal(states.at(-1).updatedAt,'confirmed');
 assert.equal(await controller.flush(),false);
 assert.equal(calls.length,2);
 controller.close();
});
