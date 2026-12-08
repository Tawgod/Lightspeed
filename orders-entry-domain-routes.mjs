import {validateOrderEntryDraft,validateOrderProductDraft} from './orders-entry-plan.mjs';
import {createOrdersSharedWriterConsumer} from './special-orders-shared-writer.mjs';
// Proposed owner-local HC-TOOL-AUTH/1 registration. All callbacks are
// canonical stage/writer ports, NOT an alternative authorization engine.
const operations=Object.freeze({productCreate:'catalog',productEdit:'catalog',orderCreate:'customerSales'});
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(y=>Object.hasOwn(x,y));
const key=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{8,100}$/.test(x);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const denied=()=>({state:'undisclosed',retryAllowed:false});
const unknown=()=>({state:'unknown',retryAllowed:false});
const validate=(operation,draft)=>{
 if(operation==='orderCreate')return validateOrderEntryDraft(draft);
 const d=validateOrderProductDraft(draft);
 if(d.kind!==(operation==='productCreate'?'create':'edit'))throw Error('Wrong staged operation');
 return d;
};
// Review is an exact immutable, projected owner summary. Do not disclose
// command, approval, token, raw provider data, or personal contact fields.
const summary=x=>typeof x==='string'&&x.trim().length>0&&x.length<=6000&&!x.includes('\0');
export function createOrdersEntryDomainRoutes({createPorts}={}){
 if(typeof createPorts!=='function')throw TypeError('Canonical stage and writer ports required');
 return Object.freeze(Object.keys(operations).flatMap(operation=>['stage','execute','reconcile'].map(mode=>Object.freeze({
  id:'orders-'+operation+'-'+mode,tool:'orders',
  async run({session,request,token,resolveTool,input}={}){
   if(typeof session?.beginRequest!=='function'||typeof resolveTool!=='function'||resolveTool(request)!=='orders')return denied();
   if(!exact(input,mode==='stage'?['requestId','draft']:['requestId','digest'])||!key(input.requestId)||mode!=='stage'&&!digest(input.digest))return denied();
   let draft;
   try{if(mode==='stage')draft=validate(operation,input.draft)}catch{return denied()}
   try{
    // Owner builds the actual request-bound scope from the opaque facade.
    // No employee, role, target approval or vendor path comes from the browser.
    const p=await createPorts({session,request,token,resolveTool,operation,mode});
    if(mode==='stage'){
     if(typeof p?.stage!=='function')return denied();
     const r=await p.stage({operation,domain:operations[operation],requestId:input.requestId,draft});
     if(!exact(r,['state','requestId','operation','digest','summary'])||r.state!=='staged'||r.requestId!==input.requestId||r.operation!==operation||!digest(r.digest)||!summary(r.summary))return denied();
     return structuredClone(r);
    }
    if(typeof p?.readAdmittedStage!=='function'||typeof p?.confirmCurrent!=='function')return denied();
    const consumer=createOrdersSharedWriterConsumer({writer:p.writer,readAdmittedStage:async q=>{
     const s=await p.readAdmittedStage(q);return s?.digest===input.digest?s:null;
    },confirmCurrent:q=>q.digest===input.digest&&p.confirmCurrent(q)});
    return await consumer[mode]({context:p.context,operation,request:{requestId:input.requestId}});
   }catch{return mode==='stage'?denied():unknown()}
  }
 }))));
}
