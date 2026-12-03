// GW supplier quantity preview only. No transport, storage, authority or submission.
// Caller must independently establish complete/current campaign snapshot, exact field mapping,
// and reviewed single-item quantities/pack sizes. Never infer entry IDs from question IDs.
// Surplus must be explicitly reviewed; this module cannot approve purchase or mark submitted.
export function planGwQuantityPreview({campaignId,sourceRevision,complete,rows}={}) {
  const literal=v=>typeof v==='string'&&v.length>0&&v.length<=200&&v.trim()===v;
  const qty=v=>Number.isSafeInteger(v)&&v>=0&&v<=2147483647;
  const hold=reason=>({state:'REVIEW_REQUIRED',reason,submissionAllowed:false,lines:[]});
  if(!literal(campaignId)||!literal(sourceRevision)||complete!==true||!Array.isArray(rows)||rows.length===0)return hold('INCOMPLETE_SNAPSHOT');
  const products=new Set(),external=new Set(),fields=new Set(),lines=[];
  for(const row of rows){
    if(!row||!literal(row.productId)||!literal(row.externalEntryId)||!literal(row.quantityFieldId)||row.mappingReviewed!==true)return hold('UNVERIFIED_FIELD');
    if(products.has(row.productId)||external.has(row.externalEntryId)||fields.has(row.quantityFieldId))return hold('AMBIGUOUS_MAPPING');
    products.add(row.productId);external.add(row.externalEntryId);fields.add(row.quantityFieldId);
    if(row.quantityUnit!=='SINGLE_ITEM'||!qty(row.customerUnits)||!qty(row.storeExtraUnits)||!qty(row.packSize)||row.packSize===0||row.packReviewed!==true)return hold('UNVERIFIED_QUANTITY_OR_PACK');
    const requiredUnits=row.customerUnits+row.storeExtraUnits;
    if(!qty(requiredUnits))return hold('QUANTITY_OVERFLOW');
    const supplierPacks=Math.ceil(requiredUnits/row.packSize);
    const supplierUnits=supplierPacks*row.packSize;
    if(!qty(supplierUnits))return hold('QUANTITY_OVERFLOW');
    const surplusUnits=supplierUnits-requiredUnits;
    if(!qty(row.reviewedSurplusUnits)||row.reviewedSurplusUnits!==surplusUnits)return hold('SURPLUS_REVIEW_REQUIRED');
    lines.push({productId:row.productId,externalEntryId:row.externalEntryId,quantityFieldId:row.quantityFieldId,customerUnits:row.customerUnits,storeExtraUnits:row.storeExtraUnits,packSize:row.packSize,requiredUnits,supplierPacks,supplierUnits,surplusUnits});
  }
  return {state:'PREVIEW_ONLY',campaignId,sourceRevision,submissionAllowed:false,lines};
}
