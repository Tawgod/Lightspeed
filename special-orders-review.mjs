// Feature-only aging review helpers and fictional UI. No storage or network.
export function orderSnoozeUntil({now,amount,unit}) {
  if(typeof now!=='number'||!Number.isFinite(now)||!Number.isInteger(amount)||amount<1||amount>365||!['days','weeks','months'].includes(unit))throw Error('Invalid snooze duration');
  const d=new Date(now);
  if(!Number.isFinite(d.getTime()))throw Error('Invalid snooze date');
  if(unit==='months'){
    if(amount>24)throw Error('Invalid snooze duration');
    const day=d.getUTCDate();
    d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+amount);
    const end=new Date(d.getTime());end.setUTCMonth(end.getUTCMonth()+1,0);
    d.setUTCDate(Math.min(day,end.getUTCDate()));
  }else d.setUTCDate(d.getUTCDate()+amount*(unit==='weeks'?7:1));
  if(!Number.isFinite(d.getTime()))throw Error('Invalid snooze date');
  return d.toISOString();
}

export function orderReviewState({status,createdAt,snoozeUntil=null,supplierId=null,settings,now}) {
  if(!['PREORDER','OOS','READY_TO_ORDER','ORDERED','BACKORDERED','RECEIVED','HELD','CUSTOMER_NOTIFIED','COMPLETED','CANCELLED'].includes(status))return {state:'UNKNOWN'};
  if(!['PREORDER','OOS','READY_TO_ORDER','ORDERED','BACKORDERED'].includes(status))return {state:'NOT_APPLICABLE'};
  if(typeof now!=='number'||!Number.isFinite(now))return {state:'UNKNOWN'};
  const time=v=>typeof v==='string'&&v.trim()?Date.parse(v):NaN;
  const created=time(createdAt);
  if(!Number.isFinite(created)||created>now)return {state:'UNKNOWN'};
  const override=supplierId!==null&&Object.hasOwn(settings?.suppliers||{},supplierId)?settings.suppliers[supplierId]:null;
  const threshold=override?.[status]??settings?.defaults?.[status];
  const valid=v=>Number.isSafeInteger(v)&&v>=0&&v<=730;
  if(!valid(threshold?.reviewDays)||!valid(threshold?.overdueDays)||threshold.overdueDays<threshold.reviewDays)return {state:'UNKNOWN'};
  const ageDays=Math.floor((now-created)/86400000);
  if(snoozeUntil!==null){
    const until=time(snoozeUntil);
    if(!Number.isFinite(until))return {state:'UNKNOWN',ageDays};
    if(until>now)return {state:'SNOOZED',ageDays,reviewAt:new Date(until).toISOString()};
  }
  return {state:ageDays>=threshold.overdueDays?'OVERDUE':ageDays>=threshold.reviewDays?'REVIEW':'NORMAL',ageDays};
}

const agingStatuses=['PREORDER','OOS','READY_TO_ORDER','ORDERED','BACKORDERED'];
const reviewStates=['OVERDUE','REVIEW','NORMAL','SNOOZED','NOT_APPLICABLE','UNKNOWN'];
const validId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const validThreshold=x=>Number.isSafeInteger(x?.reviewDays)&&Number.isSafeInteger(x?.overdueDays)&&x.reviewDays>=0&&x.overdueDays>=x.reviewDays&&x.overdueDays<=730;
const clone=x=>JSON.parse(JSON.stringify(x));

// Explicit local preview only. No persistence, shared settings, authorization,
// receipt or fulfillment effects. Host supplies fictional rows/settings.
export function createOrderReviewPreview({mode,rows,settings,clock=Date.now}={}){
  if(mode!=='fictional'||!Array.isArray(rows)||typeof clock!=='function'||!settings||rows.some(x=>!validId(x?.id)||typeof x.status!=='string'||!(x.supplierId===null||validId(x.supplierId)))||new Set(rows.map(x=>x.id)).size!==rows.length)throw Error('Fictional review data required');
  const original=clone(rows),config=clone(settings),snoozes=new Map();
  config.defaults??={};config.suppliers??={};
  const suppliers=new Set(original.map(x=>x.supplierId).filter(x=>x!==null));
  const rowFor=id=>original.find(x=>x.id===id);
  function threshold({supplierId=null,status,reviewDays,overdueDays,inherit=false}){
    if(!agingStatuses.includes(status)||supplierId!==null&&!suppliers.has(supplierId))throw Error('Choose a known supplier and aging status.');
    if(inherit){
      if(supplierId===null)throw Error('Global threshold cannot inherit.');
      if(Object.hasOwn(config.suppliers,supplierId))delete config.suppliers[supplierId][status];
      return;
    }
    if(!validThreshold({reviewDays,overdueDays}))throw Error('Use whole days: 0–730, overdue at or after review.');
    if(supplierId===null)config.defaults[status]={reviewDays,overdueDays};
    else{
      if(!Object.hasOwn(config.suppliers,supplierId))Object.defineProperty(config.suppliers,supplierId,{value:{},writable:true,enumerable:true,configurable:true});
      config.suppliers[supplierId][status]={reviewDays,overdueDays};
    }
  }
  function snooze(id,amount,unit){
    const row=rowFor(id);if(!row||!agingStatuses.includes(row.status))throw Error('This item is not eligible for an aging snooze.');
    const now=clock(),prior=orderReviewState({...row,settings:config,now});
    if(prior.state==='UNKNOWN')throw Error('Resolve missing age or settings evidence before snoozing.');
    const until=orderSnoozeUntil({now,amount,unit});snoozes.set(id,until);return until;
  }
  function unsnooze(id){if(!rowFor(id))throw Error('Unknown order item.');snoozes.set(id,null);}
  function list({query='',status='',supplierId='',showSnoozed=false,attentionOnly=false,sort='attention'}={}){
    const now=clock(),q=String(query).trim().toLowerCase();
    const projected=original.map(row=>{
      const snoozeUntil=snoozes.has(row.id)?snoozes.get(row.id):row.snoozeUntil??null;
      return {...row,snoozeUntil,review:orderReviewState({...row,snoozeUntil,settings:config,now})};
    });
    const filtered=projected.filter(x=>(!status||x.status===status)&&(!supplierId||x.supplierId===supplierId)&&(!q||[x.id,x.customerName,x.itemName,x.sku,x.supplierName].some(v=>String(v??'').toLowerCase().includes(q)))&&(showSnoozed||q||x.review.state!=='SNOOZED')&&(!attentionOnly||['REVIEW','OVERDUE','UNKNOWN'].includes(x.review.state)||x.review.state==='SNOOZED'&&(showSnoozed||q)));
    filtered.sort((a,b)=>{
      const age=(b.review.ageDays??-1)-(a.review.ageDays??-1);
      if(sort==='customer')return String(a.customerName??'').localeCompare(String(b.customerName??''))||a.id.localeCompare(b.id);
      if(sort==='age')return age||a.id.localeCompare(b.id);
      return reviewStates.indexOf(a.review.state)-reviewStates.indexOf(b.review.state)||age||a.id.localeCompare(b.id);
    });
    return clone({rows:filtered,total:projected.length,snoozed:projected.filter(x=>x.review.state==='SNOOZED').length,settings:config});
  }
  return Object.freeze({threshold,snooze,unsnooze,list});
}

// Mount the feature panel only in the explicitly fictional host page. No calls
// to the legacy client; all proposed edits disappear on dispose/reload.
export function mountOrderReviewPreview({root,mode,rows,settings,clock=Date.now}={}){
  const model=createOrderReviewPreview({mode,rows,settings,clock});
  if(!root?.ownerDocument||typeof root.querySelector!=='function')throw Error('Review panel required');
  const names=['reviewQuery','reviewStatus','reviewSupplier','reviewShowSnoozed','reviewAttention','reviewSort','reviewSettingsStatus','reviewSettingsSupplier','reviewDays','reviewOverdueDays','reviewApplyThreshold','reviewInherit','reviewRows','reviewNotice','reviewSummary'];
  const el=Object.fromEntries(names.map(n=>[n,root.querySelector('#'+n)]));
  if(names.some(n=>!el[n]))throw Error('Review panel contract unavailable');
  const doc=root.ownerDocument,listeners=[];let disposed=false;
  const make=(tag,text)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=String(text);return n;};
  const option=(label,value)=>{const n=make('option',label);n.value=value;return n;};
  const bind=(n,t,f)=>{n.addEventListener(t,f);listeners.push([n,t,f]);};
  const msg=text=>{if(!disposed)el.reviewNotice.textContent=text;};
  const suppliers=new Map(rows.filter(x=>x.supplierId!==null).map(x=>[x.supplierId,x.supplierName||x.supplierId]));
  for(const [name,label] of [['reviewSupplier','All suppliers'],['reviewSettingsSupplier','Global defaults']]){
    el[name].replaceChildren(option(label,''),...[...suppliers].map(([id,label])=>option(label,id)));
  }
  function syncSettings(){
    const cfg=model.list({showSnoozed:true}).settings,s=el.reviewSettingsStatus.value,supplier=el.reviewSettingsSupplier.value;
    const t=(supplier&&Object.hasOwn(cfg.suppliers,supplier)?cfg.suppliers[supplier][s]:undefined)??cfg.defaults[s];
    el.reviewDays.value=t?.reviewDays??'';el.reviewOverdueDays.value=t?.overdueDays??'';el.reviewInherit.disabled=!supplier;
  }
  function render(){
    if(disposed)return;
    const view=model.list({query:el.reviewQuery.value,status:el.reviewStatus.value,supplierId:el.reviewSupplier.value,showSnoozed:el.reviewShowSnoozed.checked,attentionOnly:el.reviewAttention.checked,sort:el.reviewSort.value});
    el.reviewSummary.textContent=view.rows.length+' of '+view.total+' items · '+view.snoozed+' snoozed';
    el.reviewRows.replaceChildren();
    for(const row of view.rows){
      const tr=make('tr');
      for(const v of [row.customerName,row.itemName,row.sku,row.status,row.supplierName,row.review.ageDays??'Unknown',row.review.state,row.review.reviewAt??'—'])tr.append(make('td',v??'—'));
      const td=make('td');
      if(agingStatuses.includes(row.status)){
        const amount=make('input');amount.type='number';amount.min='1';amount.value='1';amount.setAttribute('aria-label','Snooze amount for '+row.itemName);
        const unit=make('select');unit.setAttribute('aria-label','Snooze unit');unit.append(...['days','weeks','months'].map(x=>option(x,x)));unit.value='days';
        const apply=make('button','Preview snooze');apply.type='button';
        apply.onclick=()=>{if(disposed)return;try{const until=model.snooze(row.id,Number(amount.value),unit.value);msg('Preview only: snoozed until '+until);render()}catch(e){msg(e.message)}};
        td.append(amount,unit,apply);
        if(row.review.state==='SNOOZED'){const undo=make('button','Unsnooze');undo.type='button';undo.onclick=()=>{if(!disposed){model.unsnooze(row.id);render()}};td.append(undo)}
      }
      tr.append(td);el.reviewRows.append(tr);
    }
  }
  for(const name of ['reviewQuery','reviewStatus','reviewSupplier','reviewShowSnoozed','reviewAttention','reviewSort'])bind(el[name],name==='reviewQuery'?'input':'change',render);
  for(const name of ['reviewSettingsStatus','reviewSettingsSupplier'])bind(el[name],'change',syncSettings);
  bind(el.reviewApplyThreshold,'click',()=>{try{if(!el.reviewDays.value.trim()||!el.reviewOverdueDays.value.trim())throw Error('Enter both thresholds.');model.threshold({supplierId:el.reviewSettingsSupplier.value||null,status:el.reviewSettingsStatus.value,reviewDays:Number(el.reviewDays.value),overdueDays:Number(el.reviewOverdueDays.value)});msg('Threshold preview updated; not saved.');render();syncSettings()}catch(e){msg(e.message)}});
  bind(el.reviewInherit,'click',()=>{try{model.threshold({supplierId:el.reviewSettingsSupplier.value||null,status:el.reviewSettingsStatus.value,inherit:true});render();syncSettings();msg('Using global threshold in this preview.')}catch(e){msg(e.message)}});
  root.hidden=false;msg('Fictional preview — settings and snoozes are not saved.');syncSettings();render();
  return Object.freeze({dispose(){if(disposed)return;disposed=true;for(const [n,t,f] of listeners)n.removeEventListener(t,f);el.reviewRows.replaceChildren();el.reviewNotice.textContent='';el.reviewSummary.textContent='';root.hidden=true;}});
}
