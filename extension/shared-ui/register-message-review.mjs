// Fixture review only: no navigation, network, authority or execution.
// Proposed completion fields require Split/Security agreement before wiring.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function exactHttpsOrigin(value){
 try{const u=new URL(value);return u.protocol==='https:'&&u.origin===value&&!u.username&&!u.password;}catch{return false;}
}
export function nativeRegisterPreview(origin,saleId){
 if(!exactHttpsOrigin(origin)||typeof saleId!=='string'||!uuid.test(saleId))return null;
 const u=new URL(origin);
 if(u.port||!/^([a-z0-9-]+\.)+retail\.lightspeed\.app$/i.test(u.hostname))return null;
 return origin+'/redirect/1.0/sales/'+encodeURIComponent(saleId)+'?platform=web';
}
export function createRegisterMessageReview({origin,frameSource,operationId,verifiedSaleId}={}){
 let closed=false;
 const valid=exactHttpsOrigin(origin)&&frameSource!=null&&
   typeof operationId==='string'&&operationId.length>0&&operationId.length<=256&&
   typeof verifiedSaleId==='string'&&uuid.test(verifiedSaleId);
 return Object.freeze({
  close(){closed=true;},
  review(event){
   if(!valid||closed||event?.origin!==origin||event.source!==frameSource)return null;
   const d=event.data;
   if(!d||typeof d!=='object'||Array.isArray(d)||d.operationId!==operationId||
      d.saleId!==verifiedSaleId||!['HCT_PICKUP_TO_REGISTER','HCT_SPLIT_COMPLETE'].includes(d.type))return null;
   closed=true;
   return Object.freeze({type:d.type,saleId:verifiedSaleId,operationId,executionEnabled:false});
  }
 });
}
