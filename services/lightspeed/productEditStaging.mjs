// Server-side repository for Product Manager, Scanner, and PO Scanner.
// The host supplies its existing protected PostgreSQL pool and authorization.
import {randomUUID} from 'node:crypto';
import {planInvoicePo,reviewResolution} from '../../extension/product-scanner/invoice-po-review.mjs';
import {buildInvoiceProductPrefill} from '../../extension/product-scanner/invoice-product-prefill.mjs';
import {createInvoiceFieldReview} from '../../product-manager/operational/invoice-field-review.mjs';

const id=value=>typeof value==='string'&&/^[A-Za-z0-9_.:-]{1,160}$/.test(value);
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const fail=code=>{throw new Error(code)};
const columns='project_id AS "projectId", source_kind AS "sourceKind", source_ref AS "sourceRef", revision, state, payload, request_id AS "requestId", receipt_ref AS "receiptRef", updated_at AS "updatedAt"';
const keys=(object,allowed)=>object&&Object.getPrototypeOf(object)===Object.prototype&&Object.keys(object).every(k=>allowed.includes(k));

function encode(value){
 const json=JSON.stringify(value);
 if(!json||Buffer.byteLength(json)>2*1024*1024)fail('PROJECT_TOO_LARGE');
 return json;
}
function revision(value){
 if(!Number.isSafeInteger(value)||value<1)fail('INVALID_REVISION');
 return value;
}
function catalogRows(rows){
 if(!Array.isArray(rows)||rows.length>2000)fail('INVALID_CATALOG_ROWS');
 const seen=new Set();
 return rows.map(row=>{
  if(!keys(row,['productId','variantId','name','sku','evidenceRef'])||
     !id(row.productId)||!(row.variantId===null||id(row.variantId))||!id(row.evidenceRef)||
     typeof row.name!=='string'||!row.name.trim()||row.name.length>256||
     !(row.sku===null||typeof row.sku==='string'&&row.sku.length<=256))fail('INVALID_CATALOG_ROW');
  const key=JSON.stringify([row.productId,row.variantId]);
  if(seen.has(key))fail('DUPLICATE_CATALOG_ROW');
  seen.add(key);
  return {...row};
 });
}

export function createProductEditStaging({pool,authorize,readVerifiedReceipt,readInvoiceDestinations,readInvoiceResolution,readInvoiceSource,readCatalogSource}={}){
 if(typeof pool?.query!=='function'||typeof authorize!=='function'||typeof readVerifiedReceipt!=='function'||typeof readInvoiceDestinations!=='function'||typeof readInvoiceResolution!=='function'||typeof readInvoiceSource!=='function'||typeof readCatalogSource!=='function')fail('STAGING_PORTS_REQUIRED');

 async function identity(context,operation,resource){
  const actor=await authorize(context,operation,resource);
  if(actor?.allowed!==true||!id(actor.scope)||!id(actor.employeeId))fail('DENIED');
  return [actor.scope,actor.employeeId];
 }
 async function one(sql,values){
  return (await pool.query(sql,values)).rows[0]??null;
 }
 async function current(context,projectId,operation){
  if(!uuid(projectId))fail('INVALID_PROJECT');
  const owner=await identity(context,operation,{projectId});
  const row=await one(`SELECT ${columns} FROM hc_product_edit_projects
    WHERE scope=$1 AND employee_id=$2 AND project_id=$3`,[...owner,projectId]);
  if(!row)fail('PROJECT_UNAVAILABLE');
  await identity(context,operation,{projectId,sourceKind:row.sourceKind,sourceRef:row.sourceRef})
   .then(actor=>{if(actor.some((value,i)=>value!==owner[i]))fail('DENIED')});
  return {owner,row};
 }
 async function create(context,sourceKind,sourceRef,payload){
  if(!id(sourceRef))fail('INVALID_SOURCE');
  const owner=await identity(context,'stage',{sourceKind,sourceRef});
  const stored=await one(`INSERT INTO hc_product_edit_projects (scope,employee_id,project_id,source_kind,source_ref,payload)
    VALUES ($1,$2,$3,$4,$5,$6::jsonb)
    ON CONFLICT (scope,employee_id,source_kind,source_ref) DO NOTHING RETURNING ${columns}`,
    [...owner,randomUUID(),sourceKind,sourceRef,encode(payload)]);
  if(stored)return stored;
  return one(`SELECT ${columns} FROM hc_product_edit_projects
    WHERE scope=$1 AND employee_id=$2 AND source_kind=$3 AND source_ref=$4`,[...owner,sourceKind,sourceRef]);
 }
 async function save(owner,row,expected,payload){
  const saved=await one(`UPDATE hc_product_edit_projects
    SET payload=$5::jsonb, revision=revision+1, updated_at=now()
    WHERE scope=$1 AND employee_id=$2 AND project_id=$3 AND revision=$4 AND state='draft'
    RETURNING ${columns}`,[...owner,row.projectId,revision(expected),encode(payload)]);
  if(!saved)fail('PROJECT_CONFLICT');
  return saved;
 }

 return Object.freeze({
  async list(context){
   const owner=await identity(context,'list',{});
   return (await pool.query(`SELECT project_id AS "projectId",source_kind AS "sourceKind",source_ref AS "sourceRef",state,revision,updated_at AS "updatedAt"
     FROM hc_product_edit_projects WHERE scope=$1 AND employee_id=$2 AND state<>'verified'
     ORDER BY updated_at DESC, project_id DESC LIMIT 100`,owner)).rows;
  },
  async open(context,projectId){
   return (await current(context,projectId,'read')).row;
  },
  async stageCatalog(context,{sourceKind,sourceRef}={}){
   if(!['catalog','po'].includes(sourceKind)||!id(sourceRef))fail('INVALID_SOURCE');
   await identity(context,'stage',{sourceKind,sourceRef});
   const {label,rows}=await readCatalogSource(context,{sourceKind,sourceRef})??{};
   if(typeof label!=='string'||!label.trim()||label.length>160)fail('INVALID_SOURCE');
   return create(context,sourceKind,sourceRef,{label,rows:catalogRows(rows),drafts:[]});
  },
  async stageInvoice(context,{sourceRef}={}){
   if(!id(sourceRef))fail('INVALID_SOURCE');
   await identity(context,'stage',{sourceKind:'invoice',sourceRef});
   const {draft,lines,charges,invoiceTotal,capabilities,po,prefillByLine={}}=
    await readInvoiceSource(context,{sourceRef})??{};
   if(draft?.draftId!==sourceRef)fail('INVALID_SOURCE');
   const plan=planInvoicePo({draft,lines,charges,invoiceTotal,capabilities,po});
   const prefill=lines.map(line=>buildInvoiceProductPrefill({
    ...prefillByLine[line.lineId],draft,line
   }));
   return create(context,'invoice',draft.draftId,{
    label:draft.invoiceReference,draft,lines,charges,invoiceTotal,capabilities:capabilities??{},po:po??null,plan,prefill,reviews:{}
   });
  },
  async saveCatalogDrafts(context,projectId,expected,drafts){
   const {owner,row}=await current(context,projectId,'edit');
   if(!['catalog','po'].includes(row.sourceKind)||row.state!=='draft'||!Array.isArray(drafts)||drafts.length>2000)fail('INVALID_DRAFT');
   const known=new Set(row.payload.rows.map(r=>JSON.stringify([r.productId,r.variantId,r.evidenceRef])));
   const seen=new Set();
   for(const d of drafts){
    if(!keys(d,['productId','variantId','evidenceRef','field','original','proposed'])||
       !id(d.field)||!Object.hasOwn(d,'original')||!Object.hasOwn(d,'proposed')||
       !known.has(JSON.stringify([d.productId,d.variantId,d.evidenceRef])))fail('DRAFT_TARGET_MISMATCH');
    const key=JSON.stringify([d.productId,d.variantId,d.field]);
    if(seen.has(key))fail('DUPLICATE_DRAFT_FIELD');
    seen.add(key);
   }
   return save(owner,row,expected,{...row.payload,drafts});
  },
  async saveInvoiceReview(context,projectId,expected,{lineId,choices,manualFields=[]}={}){
   const {owner,row}=await current(context,projectId,'edit');
   if(row.sourceKind!=='invoice'||row.state!=='draft'||!id(lineId)||!Array.isArray(choices)||choices.length>128||
      !Array.isArray(manualFields)||manualFields.length>128)fail('INVALID_INVOICE_REVIEW');
   const prefill=row.payload.prefill.find(item=>item.lineId===lineId);
   if(!prefill)fail('INVOICE_LINE_UNAVAILABLE');
   const destinations=await readInvoiceDestinations(context,{projectId,prefill});
   const model=createInvoiceFieldReview({prefill,context:prefill,destinations});
   try{
    for(const field of manualFields)model.addManual(field.label,field.value);
    for(const choice of choices)model.set(choice.key,choice.action,choice.destinationId);
    return await save(owner,row,expected,{...row.payload,reviews:{...row.payload.reviews,[lineId]:model.review()}});
   }finally{model.dispose()}
  },
  async saveInvoiceResolution(context,projectId,expected,{lineId,evidenceRef}={}){
   const {owner,row}=await current(context,projectId,'resolve');
   if(row.sourceKind!=='invoice'||row.state!=='draft')fail('INVALID_INVOICE_REVIEW');
   if(!id(lineId)||!id(evidenceRef))fail('INVALID_RESOLUTION');
   const line=row.payload.lines.find(item=>item.lineId===lineId);
   const resolution=await readInvoiceResolution(context,{projectId,lineId,evidenceRef,draft:row.payload.draft});
   const verified=reviewResolution({draft:row.payload.draft,line,resolution});
   const lines=row.payload.lines.map(item=>item===line?{...line,resolution:verified}:item);
   const {draft,charges,invoiceTotal,capabilities,po}=row.payload;
   const plan=planInvoicePo({draft,lines,charges,invoiceTotal,capabilities,po:po??undefined});
   return save(owner,row,expected,{...row.payload,lines,plan});
  },
  async invoiceAttention(context,projectId){
   const {row}=await current(context,projectId,'read');
   if(row.sourceKind!=='invoice'||!row.payload)fail('INVOICE_LINE_UNAVAILABLE');
   const {lines,prefill,plan,reviews}=row.payload;
   return {
    projectId,revision:row.revision,poId:row.payload.draft.poId,
    rows:lines.flatMap((line,index)=>{
     const source=prefill[index];
     const issues=[...plan.issues,...(plan.comparison?.differences??[])].filter(issue=>issue.lineId===line.lineId);
     const review=Object.hasOwn(reviews,line.lineId)?reviews[line.lineId]:null;
     const changed=Object.values(source.suggestions).some(field=>field.conflict===true);
     const missingComparison=source.productId!==line.resolution?.productId||source.variantId!==line.resolution?.variantId;
     const unresolved=(review?.dispositions??source.additionalSourceFields??[]).some(field=>
      (field.action??field.disposition)==='UNRESOLVED');
     return !line.resolution||missingComparison||issues.length||changed||unresolved
      ?[{lineId:line.lineId,prefill:source,issues,review}]:[];
    })
   };
  },
  async markPending(context,projectId,expected,requestId){
   if(!uuid(requestId))fail('INVALID_REQUEST');
   const {owner,row}=await current(context,projectId,'commit');
   if(row.requestId===requestId&&['pending','verified'].includes(row.state))return {claimed:false,project:row};
   const pending=await one(`UPDATE hc_product_edit_projects
     SET state='pending', request_id=$5, revision=revision+1, updated_at=now()
     WHERE scope=$1 AND employee_id=$2 AND project_id=$3 AND revision=$4 AND state='draft'
     RETURNING ${columns}`,[...owner,projectId,revision(expected),requestId]);
   if(!pending)fail('PROJECT_CONFLICT');
   return {claimed:true,project:pending};
  },
  async complete(context,projectId,requestId){
   if(!uuid(requestId))fail('INVALID_REQUEST');
   const {owner,row}=await current(context,projectId,'reconcile');
   if(row.requestId!==requestId||!['pending','verified'].includes(row.state))fail('REQUEST_MISMATCH');
   if(row.state==='verified')return row;
   const receipt=await readVerifiedReceipt(context,{
    projectId,requestId,stagedRevision:row.revision-1,sourceKind:row.sourceKind,sourceRef:row.sourceRef
   });
   if(receipt?.verified!==true||receipt.scope!==owner[0]||receipt.employeeId!==owner[1]||
      receipt.projectId!==projectId||receipt.requestId!==requestId||receipt.stagedRevision!==row.revision-1||
      receipt.sourceKind!==row.sourceKind||receipt.sourceRef!==row.sourceRef||
      receipt.allEffectsVerified!==true||!id(receipt.receiptRef))fail('RECEIPT_UNVERIFIED');
   const admitted=await identity(context,'reconcile',{projectId,sourceKind:row.sourceKind,sourceRef:row.sourceRef});
   if(admitted.some((value,i)=>value!==owner[i]))fail('DENIED');
   const done=await one(`UPDATE hc_product_edit_projects
     SET state='verified', payload=NULL, receipt_ref=$6, revision=revision+1, updated_at=now()
     WHERE scope=$1 AND employee_id=$2 AND project_id=$3 AND revision=$4 AND request_id=$5 AND state='pending'
     RETURNING ${columns}`,[...owner,projectId,row.revision,requestId,receipt.receiptRef]);
   if(!done)fail('PROJECT_CONFLICT');
   return done;
  }
 });
}
