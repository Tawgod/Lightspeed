// Deterministic, offline Shared Web owner content build. No shell or network.
const routes=['orders','receiving'];
const css=String.raw`*{box-sizing:border-box}body{margin:0;padding:12px;background:#edf4fc;color:#14283e;font:15px/1.45 system-ui,sans-serif}main{min-width:0;max-width:100%}h2,h3,h4{color:#102b48;margin:.35rem 0 .65rem}h2{font-size:18px}h3{font-size:16px}h4{font-size:15px}.panel{background:white;border:1px solid #ccdced;border-radius:12px;padding:14px;margin:0 0 14px;min-width:0}.toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:8px 0;min-width:0}.toolbar>*{min-width:0;max-width:100%}input,select,button,textarea{font:inherit;color:inherit;border:1px solid #ccdced;border-radius:7px;padding:7px 9px;max-width:100%;min-width:0}button{background:#1856a2;color:white;cursor:pointer}button:disabled{background:#e6f0fb;color:#53657a;cursor:not-allowed}input:disabled,select:disabled,textarea:disabled{opacity:.65}button:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #3489e9;outline-offset:2px}label{max-width:100%;overflow-wrap:anywhere}.pill{background:#e6f0fb;border-radius:7px;padding:5px 8px}.form-note,#ordersFixtureNotice{color:#455d74;font-size:14px}.section-heading{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}table{border-collapse:collapse;width:100%;font-size:14px}td,th{text-align:left;vertical-align:top;padding:8px;border-bottom:1px solid #ccdced;overflow-wrap:anywhere}th{background:#e6f0fb;color:#102b48}td input{width:70px}td select{max-width:100px}#reviewRows td:last-child{min-width:180px}#customerResults,#newProductResults,#stagedItems{display:flex;flex-wrap:wrap;gap:8px;min-width:0}#stagedItems{flex-direction:column}#reviewRows,#receivingDetail,#receivingDeliveries{max-width:100%}[hidden]{display:none!important}p{overflow-wrap:anywhere} @media(max-width:520px){body{padding:6px}.panel{padding:10px}.toolbar>input,.toolbar>select,.toolbar>label{max-width:100%}.toolbar{gap:6px}input[size]{width:100%}}`;
// Extract the existing exact element subtree, never the legacy page scripts/nav.
export function section(html,id){
 const start=html.match(new RegExp('<(div|section)\\b[^>]*\\bid="'+id+'"[^>]*>','i'));
 if(!start)throw Error('Missing '+id);
 const tag=start[1],re=new RegExp('<\\/?'+tag+'\\b[^>]*>','gi');
 re.lastIndex=start.index;let depth=0,m;
 while((m=re.exec(html))){depth+=m[0][1]==='/'?-1:1;if(depth===0)return html.slice(start.index,re.lastIndex).replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*')/gi,'');}
 throw Error('Unclosed '+id);
}
function moduleBody(source,names){
 if(/^\s*import\s/m.test(source))throw Error('External module import');
 const body=source.replace(/^export\s+(?=(?:async\s+)?function\b|const\b)/gm,'');
 if(/^\s*export\s/m.test(body)||/<\/script/i.test(body))throw Error('Unsupported module source');
 return '(()=>{\n'+body+'\nreturn {'+names.join(',')+'};\n})()';
}
export function buildOrdersFrame({route,html,alpha,review,receiving,fixture}={}){
 if(!routes.includes(route)||typeof html!=='string')throw Error('Unsupported owner route');
 const fixtureCode=moduleBody(fixture,['fixtureRevision','fixtureTime','fictionalOrdersDispatch','reviewRows','reviewSettings']);
 let body,script='const fixture='+fixtureCode+';\n';
 if(route==='orders'){
  body='<p class="form-note">Fictional offline preview. Use 000123 (exact), 000999 (ambiguous), or a product name for ranked examples. Customer query "same name" gives two distinct candidates. Staged items and snoozes reset on reload; persistent Save is disabled.</p><p id="ordersFixtureNotice" role="status"></p>'+section(html,'specialOrderEntry')+section(html,'specialOrderReviewPreview');
  script+='const alpha='+moduleBody(alpha,['mountSpecialOrdersAlpha'])+';\nconst review='+moduleBody(review,['mountOrderReviewPreview'])+';\n';
  script+=String.raw`const root=document.getElementById('specialOrderEntry');
for(const id of ['newCustomerPanel','customerModal','createProductPanel','productMatchModal']){const x=document.getElementById(id);if(x)x.hidden=true;}
for(const el of root.querySelectorAll('button,input,select,textarea'))el.disabled=true;
const draft=alpha.mountSpecialOrdersAlpha({root,dispatch:fixture.fictionalOrdersDispatch,scopeRevision:fixture.fixtureRevision,notify:s=>{document.getElementById('ordersFixtureNotice').textContent=s}});
const aging=review.mountOrderReviewPreview({root:document.getElementById('specialOrderReviewPreview'),mode:'fictional',rows:fixture.reviewRows,settings:fixture.reviewSettings,clock:()=>Date.parse(fixture.fixtureTime)});
addEventListener('pagehide',()=>{draft.dispose();aging.dispose()},{once:true});`;
 }else{
  body='<p class="form-note">Fictional offline preview. Enter PO 0007 to inspect separate cumulative and delivery evidence. Allocation is disabled.</p>'+section(html,'specialOrderReceivingReview');
  script+='const receiving='+moduleBody(receiving,['mountReceivingReview'])+';\n'+String.raw`const mounted=receiving.mountReceivingReview({root:document.getElementById('specialOrderReceivingReview'),dispatch:fixture.fictionalOrdersDispatch,scopeRevision:fixture.fixtureRevision});
addEventListener('pagehide',()=>mounted.dispose(),{once:true});`;
 }
 if(/<script\b|<link\b|<iframe\b|\son[a-z]+\s*=/i.test(body)||/<\/script/i.test(script))throw Error('Unsafe owner content');
 return {html:'<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+ (route==='orders'?'Special Orders':'Receiving')+'</title><style>'+css+'</style></head><body><main>'+body+'</main><script>'+script+'</script></body></html>\n',script};
}
