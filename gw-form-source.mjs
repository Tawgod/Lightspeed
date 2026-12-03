// Existing GW importer support: bounded, allowlisted GETs and source identity review.
// No form submission, database, credentials or notification transport.
const hosts=new Set(['info.games-workshop.com','docs.google.com']);
const redirects=new Set([301,302,303,307,308]);
const maxBytes=8*1024*1024;
const err=(message,status=502)=>Object.assign(Error(message),{status});
function approvedUrl(raw,base,status){
 let url;try{url=base?new URL(raw,base):new URL(String(raw||'').trim());}catch{throw err('Invalid GW form URL.',status);}
 if(url.protocol!=='https:'||!hosts.has(url.hostname)||url.username||url.password||url.port)throw err('GW form URL is outside the approved source hosts.',status);
 if(url.hostname==='docs.google.com'&&!url.pathname.startsWith('/forms/'))throw err('GW source is not a Google Forms URL.',status);
 url.hash='';return url;
}
export async function fetchGwApprovedFormHtml(sourceUrl,{fetchImpl=globalThis.fetch}={}){
 if(typeof fetchImpl!=='function')throw TypeError('Existing fetch transport required');
 const input=approvedUrl(sourceUrl,null,400);let current=input;
 const seen=new Set();
 for(let hop=0;hop<=5;hop++){
  if(seen.has(current.href))throw err('GW form redirect loop.');seen.add(current.href);
  const response=await fetchImpl(current.href,{method:'GET',redirect:'manual',headers:{'User-Agent':'Mozilla/5.0 HobbyCorner-GW-Preorder-Scraper/1.0','Accept':'text/html,application/xhtml+xml'}});
  if(!response||response.redirected===true||(response.url&&approvedUrl(response.url,null,502).href!==current.href))throw err('Unverified GW form response URL.');
  if(redirects.has(response.status)){
   const location=response.headers?.get('location');if(!location||hop===5)throw err('GW form redirect limit or missing location.');
   current=approvedUrl(location,current,502);continue;
  }
  if(!response.ok)throw err('GW form fetch failed: '+response.status);
  if(current.hostname!=='docs.google.com')throw err('GW tracking URL did not resolve to an approved Google Form.');
  const length=response.headers?.get('content-length');if(length&&Number(length)>maxBytes)throw err('GW form response was unexpectedly large.');
  const html=await response.text();if(typeof html!=='string'||Buffer.byteLength(html)>maxBytes)throw err('GW form response was unexpectedly large.');
  return {html,finalUrl:current.href,sourceUrl:input.href,status:response.status};
 }
 throw err('GW form redirect limit.');
}
const normalized=v=>typeof v==='string'?v.toLowerCase().replace(/\s+/g,' ').trim():'';
// Keep established external keys stable. A question ID is not a submission-field ID.
export function gwSourceEntryKey(item,index){return (String(item.source_question_id||'q')+':'+normalized(item.name)).slice(0,900)||('item:'+index);}
export function reviewGwSourceCandidates(candidates){
 if(!Array.isArray(candidates))throw TypeError('GW candidates required');
 const unique=[],seen=new Set(),conflicts=[],reasons=new Map();
 const mark=(indexes,reason)=>{conflicts.push({reason,indexes:[...indexes]});for(const i of indexes){const a=reasons.get(i)||[];a.push(reason);reasons.set(i,a);}};
 for(const item of candidates){
  const exact=JSON.stringify(item);if(seen.has(exact))continue;seen.add(exact);unique.push(item);
 }
 const byKey=new Map(),byName=new Map(),byCode=new Map();
 const add=(map,key,i)=>{if(!key)return;const a=map.get(key)||[];a.push(i);map.set(key,a);};
 for(let i=0;i<unique.length;i++){
  const item=unique[i];if(!item||typeof item.source_question_id!=='string'||!item.source_question_id.trim()||!normalized(item.name)||!normalized(item.source_name)){mark([i],'Missing exact source identity');continue;}
  if((item.source_question_id+':'+normalized(item.name)).length>900)mark([i],'External entry identity exceeds stored key length');
  add(byKey,gwSourceEntryKey(item,i),i);add(byName,normalized(item.name),i);add(byCode,normalized(item.short_code),i);
 }
 for(const [map,reason] of [[byKey,'Conflicting external entry identity'],[byName,'Duplicate display name requires review'],[byCode,'Duplicate short code requires review']])for(const indexes of map.values())if(indexes.length>1)mark(indexes,reason);
 return {items:unique.map((item,i)=>reasons.has(i)?{...item,post_enabled:false,disposition:item?.disposition==='DO_NOT_POST'?'DO_NOT_POST':'REVIEW',reasons:[...(Array.isArray(item?.reasons)?item.reasons:[]),...reasons.get(i)]}:item),conflicts};
}
// A source-key match wins only when it does not conflict with another stored SKU.
// Legacy SKU-only migration is allowed solely with exact original source text.
// Caller must hold the existing campaign/row transaction locks; this is not a writer.
export function selectGwExistingSource({key,sku,sourceName,externalRows,skuRows}={}){
 const conflict=()=>{throw err('GW stored product identity requires review; no campaign changes were saved.',409);};
 if(typeof key!=='string'||!key||typeof sourceName!=='string'||!sourceName||!(sku===null||typeof sku==='string'&&sku)||!Array.isArray(externalRows)||!Array.isArray(skuRows)||externalRows.length>1||skuRows.length>1)conflict();
 const external=externalRows[0]||null, bySku=skuRows[0]||null;
 const rowId=r=>r&&((typeof r.id==='string'&&/^[1-9][0-9]*$/.test(r.id))||(Number.isSafeInteger(r.id)&&r.id>0));
 if(external&&(!rowId(external)||external.external_entry_id!==key))conflict();
 if(bySku&&(!rowId(bySku)||sku===null||typeof bySku.sku!=='string'||bySku.sku.toUpperCase()!==sku.toUpperCase()))conflict();
 if(external){if(bySku&&String(bySku.id)!==String(external.id))conflict();return {target:external,reconciled:false};}
 if(!bySku)return {target:null,reconciled:false};
 if(bySku.external_entry_id!==null||typeof bySku.gw_source_item_description!=='string'||bySku.gw_source_item_description!==sourceName)conflict();
 return {target:bySku,reconciled:true};
}
