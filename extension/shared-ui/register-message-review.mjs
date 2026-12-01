// Isolated message review only. No navigation, network, authority or execution.
// Proposed completion fields require Split/Security agreement before wiring.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function createRegisterMessageReview({origin,frameSource,operationId,verifiedSaleId}={}){
 let closed=false;
 const valid=typeof origin==='string'&&origin.startsWith('https://')&&
   frameSource!=null&&typeof operationId==='string'&&operationId.length>0&&
   typeof verifiedSaleId==='string'&&uuid.test(verifiedSaleId);
 return Object.freeze({
  close(){closed=true;},
  review(event){
   if(!valid||closed||event?.origin!==origin||event.source!==frameSource)return null;
   const d=event.data;
   if(!d||d.operationId!==operationId||d.saleId!==verifiedSaleId||
      !['HCT_PICKUP_TO_REGISTER','HCT_SPLIT_COMPLETE'].includes(d.type))return null;
   closed=true;
   return Object.freeze({type:d.type,saleId:verifiedSaleId,operationId,executionEnabled:false});
  }
 });
}
