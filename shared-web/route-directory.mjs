// Public fixture route directory; not an access grant or operational health probe.
// No remote probing, browser claims, arbitrary URLs or automatic branch deployment.
export const intendedOrigin='https://timcorp-projects.com';
export const intendedBase='/HobbyCorner';
export const summaryOwners=Object.freeze([
 Object.freeze({id:'special-orders',routeId:'orders',slots:Object.freeze(['open','needs-ordering','on-the-way','held'])}),
 Object.freeze({id:'preorders',routeId:'preorders',slots:Object.freeze(['preorders'])}),
 Object.freeze({id:'purchasing',routeId:'ordering',slots:Object.freeze([])}),
 Object.freeze({id:'receiving',routeId:'receiving',slots:Object.freeze([])}),
 Object.freeze({id:'gw-preorders',routeId:'gw-preorders',slots:Object.freeze([])})
]);
export function routeDirectory(routes,interactive,basePath,publicOrigin){
 return Object.freeze(routes.map(r=>{
  const m=interactive[r.id];
  const state=m?'interactive-preview':r.id==='downloads'?'locked':r.status==='fixture'?'shell-preview':'pending';
  return Object.freeze({id:r.id,label:r.label,owner:r.owner,path:r.path,state,navigable:state!=='pending',sourceRevision:m?.sourceRevision??null,previewUrl:publicOrigin+basePath+r.path,intendedProductionUrl:intendedOrigin+intendedBase+r.path,productionActivated:false});
 }));
}
export function summaryEndpoint(id,metrics,explicitFixture){
 const owner=summaryOwners.find(x=>x.id===id);if(!owner)return null;
 const values=explicitFixture?metrics.filter(m=>owner.slots.includes(m.id)).map(m=>({id:m.id,status:m.status,count:m.status==='unavailable'?null:Number(m.value)})):[];
 const available=values.some(v=>v.status!=='unavailable');
 return {status:available?200:503,body:{schemaVersion:1,mode:'fictional-only',source:id,status:available?'fictional':'unavailable',metrics:values,expectedSlots:owner.slots,observedAt:null,reason:available?'Host-selected fixture; not current store data':'Owner read projection not connected'}};
}
