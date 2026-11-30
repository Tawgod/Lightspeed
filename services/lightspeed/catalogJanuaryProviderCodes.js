// Internal read-shape inspection only; no source admission, authority or vendor I/O.
const kinds=new Set(['CUSTOM','UPC','EAN','ISBN','ITF','JAN']);
const exact=v=>typeof v==='string'&&v.length<=256&&v.trim().length>0&&!/[\u0000-\u001f\u007f]/u.test(v);
export function inspectJanuaryProviderCodes(row,{providerId,format}={}){
 if(!exact(providerId)||!['legacy','2026-10'].includes(format))throw new TypeError('Explicit provider ID and read format required');
 const field=format==='legacy'?'product_codes':'codes',other=format==='legacy'?'codes':'product_codes';
 const incomplete=()=>({status:'INCOMPLETE',providerId,format,field,codes:[],legacySku:null,duplicatePairs:false,coverageVerified:false,identityVerified:false});
 if(!row||typeof row!=='object'||Array.isArray(row)||row.id!==providerId||Object.hasOwn(row,other)||!Array.isArray(row[field]))return incomplete();
 if(format==='2026-10'&&!row[field].length)return incomplete();
 if(format==='legacy'&&Object.hasOwn(row,'sku')&&row.sku!==null&&!exact(row.sku))return incomplete();
 const codes=[],seen=new Set();let duplicatePairs=false;
 for(const entry of row[field]){
  if(!entry||typeof entry!=='object'||Array.isArray(entry)||!kinds.has(entry.type)||!exact(entry.code))return incomplete();
  const key=JSON.stringify([entry.type,entry.code]);if(seen.has(key))duplicatePairs=true;seen.add(key);
  codes.push({type:entry.type,code:entry.code});
 }
 return {status:'OBSERVED',providerId,format,field,codes,legacySku:format==='legacy'?row.sku??null:null,duplicatePairs,coverageVerified:false,identityVerified:false};
}
