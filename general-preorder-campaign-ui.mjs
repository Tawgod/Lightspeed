import {createGeneralPreorderDraft} from './general-preorder-draft.mjs';
// Feature body for the existing protected Web host. No separate login or endpoint.
// Store-local cutoff conversion refuses ambiguous/nonexistent Central times.
export function centralCutoffToUtc(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))throw Error('Enter a Central Time cutoff.');
 const f=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const matches=[];
 for(const offset of ['-05:00','-06:00']){
  const d=new Date(value+offset);if(!Number.isFinite(d.getTime()))continue;
  const p=Object.fromEntries(f.formatToParts(d).map(x=>[x.type,x.value]));
  if(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`===value)matches.push(d.toISOString());
 }
 if(matches.length!==1)throw Error('Cutoff is invalid or ambiguous in Central Time. Choose a different time.');
 return matches[0];
}
export function mountGeneralPreorderCampaign({root,scopeRevision,dispatch,subscribeInvalidation,clock=()=>new Date().toISOString()}={}){
 if(!root?.ownerDocument||typeof dispatch!=='function'||typeof subscribeInvalidation!=='function'||typeof clock!=='function')throw Error('Protected campaign host required.');
 const d=root.ownerDocument,make=(tag,t)=>{const e=d.createElement(tag);if(t!==undefined)e.textContent=t;return e;};
 const panel=make('section'),header=make('div'),find=make('div'),results=make('div'),rows=make('div'),notice=make('p'),review=make('div');
 panel.className='panel';header.className=find.className='toolbar';notice.setAttribute('role','status');
 const add=(parent,label,control)=>{const l=make('label',label+' ');l.append(control);parent.append(l);return control;};
 const input=(parent,label,type='text',value='')=>{const e=make('input');e.type=type;e.value=value;return add(parent,label,e);};
 const select=(parent,label,values)=>{const e=make('select');for(const [v,t] of values){const o=make('option',t);o.value=v;e.append(o);}return add(parent,label,e);};
 const button=(parent,t)=>{const e=make('button',t);e.type='button';parent.append(e);return e;};
 const name=input(header,'Campaign name'),game=input(header,'Game (optional)'),cutoff=input(header,'Customer cutoff (Central Time)','datetime-local'),release=input(header,'Release date','date'),pickup=input(header,'Pickup window (days)','number','7'),method=select(header,'Allocation',[['QUEUE','Queue'],['FAIR_SHARE','Fair share'],['MANUAL','Manual']]),notes=add(header,'Notes',make('textarea'));
 pickup.min='1';name.maxLength=256;game.maxLength=256;notes.maxLength=2000;
 const query=input(find,'Product name','search'),search=button(find,'Find products'),price=input(find,'MSRP ($)','text'),limit=input(find,'Order limit (optional)','number');price.inputMode='decimal';limit.min='1';
 const controls=make('div');controls.className='toolbar';const reviewButton=button(controls,'Review campaign'),save=button(controls,'Save campaign'),clear=button(controls,'Clear draft');save.disabled=true;save.title='Persistent shared campaign writer not commissioned.';
 panel.append(make('h2','Create General Preorder campaign'),make('p','Draft only. Saving and customer notifications are not commissioned.'),header,find,results,rows,controls,notice,review);root.replaceChildren(panel);
 let disposed=false,seq=0,unsubscribe;
 const dispose=()=>{if(disposed)return;disposed=true;seq++;model.dispose();root.replaceChildren();if(typeof unsubscribe==='function')unsubscribe();};
 const revoked=r=>r?.status===401||(r?.status===200&&r.body?.revision!==scopeRevision);
 const read=async(operation,input)=>{const r=await dispatch({method:'GET',operation,input});if(revoked(r))dispose();return r;};
 const model=createGeneralPreorderDraft({scopeRevision,verifyProduct:x=>read('productSelection',x)});
 const invalidateReview=()=>review.replaceChildren();
 const message=t=>{if(!disposed)notice.textContent=t;};
 const renderRows=()=>{
  rows.replaceChildren();invalidateReview();
  for(const [i,p] of model.state().products.entries()){
   const line=make('div');line.className='toolbar';line.append(make('strong',p.name+' · '+(p.sku??p.productId)+(p.variantId===null?'':' · '+p.variantId)));
   const m=input(line,'MSRP ($)','text',p.msrp),l=input(line,'Limit','number',p.orderLimit===null?'':String(p.orderLimit));m.inputMode='decimal';l.min='1';
   const edit=button(line,'Update'),remove=button(line,'Remove');edit.onclick=()=>{try{model.editProduct(i,{msrp:m.value,orderLimit:l.value===''?null:Number(l.value)});renderRows();message('Product updated.');}catch(e){message(e.message);}};
   remove.onclick=()=>{model.removeProduct(i);renderRows();message('Product removed.');};rows.append(line);
  }
 };
 const findProducts=async()=>{
  const q=query.value.trim(),s=++seq;results.replaceChildren();invalidateReview();if(!q||q.length>200){message('Enter a product name.');return;}
  message('Searching…');let r;try{r=await read('productSearch',{q});}catch{if(!disposed&&s===seq)message('Product search unavailable.');return;}
  if(disposed||s!==seq)return;const b=r?.body,v=b?.value;
  if(r?.status!==200||b?.coverage!=='COMPLETE'||typeof b.observedAt!=='string'||!Number.isFinite(Date.parse(b.observedAt))||v?.complete!==true||!['CANDIDATES','AMBIGUOUS','NO_MATCH'].includes(v.status)||!Array.isArray(v.candidates)||(v.status==='NO_MATCH'&&v.candidates.length)||(v.status==='CANDIDATES'&&!v.candidates.length)||(v.status==='AMBIGUOUS'&&v.candidates.length<2)){message('Complete product results unavailable.');return;}
  const ids=new Set();for(const p of v.candidates){const id=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x),k=JSON.stringify([p?.productId,p?.variantId]);if(!id(p?.productId)||!(p.variantId===null||id(p.variantId))||typeof p.name!=='string'||!p.name.trim()||ids.has(k)){message('Product identities require review.');return;}ids.add(k);}
  for(const p of v.candidates.filter(x=>x.active===true)){
   const choose=button(results,p.name+' · '+(p.productId)+(p.variantId===null?'':' · '+p.variantId));choose.onclick=async()=>{if(disposed||s!==seq)return;choose.disabled=true;try{const added=await model.addProduct({productId:p.productId,variantId:p.variantId,msrp:price.value,orderLimit:limit.value===''?null:Number(limit.value)});if(!disposed&&added.state==='ADDED'){renderRows();results.replaceChildren();message('Product added to campaign.');}}catch(e){if(!disposed){choose.disabled=false;message(e.message);}}};
  }
  message(results.childElementCount?'Enter MSRP and optional limit, then choose an exact product.':'No active product matches.');
 };
 search.onclick=()=>{void findProducts();};query.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();void findProducts();}};
 for(const e of [name,game,cutoff,release,pickup,method,notes])e.addEventListener('input',invalidateReview);
 reviewButton.onclick=()=>{try{model.setHeader({name:name.value.trim(),game:game.value.trim()||null,orderDueAt:centralCutoffToUtc(cutoff.value),releaseDate:release.value,pickupWindowDays:Number(pickup.value),allocationMethod:method.value,notes:notes.value});const r=model.review(clock());review.replaceChildren(make('h3','Review before saving'),make('p',r.campaign.name+' · cutoff '+cutoff.value.replace('T',' ')+' Central · release '+r.campaign.releaseDate+' · '+r.campaign.pickupWindowDays+' pickup days · '+r.campaign.allocationMethod),make('p',r.products.length+' product(s). Persistent save is disabled.'));message('Draft reviewed. No campaign was saved.');}catch(e){invalidateReview();message(e.message);}};
 clear.onclick=()=>{seq++;model.clear();for(const e of [name,game,cutoff,release,notes,query,price,limit])e.value='';pickup.value='7';method.value='QUEUE';results.replaceChildren();renderRows();message('Draft cleared.');};
 try{unsubscribe=subscribeInvalidation(dispose);if(typeof unsubscribe!=='function')throw Error('Host invalidation subscription required.');if(disposed)unsubscribe();}catch(e){dispose();throw e;}
 return Object.freeze({dispose});
}
