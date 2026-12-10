// Host adapter for one durable shared physical count. No count is stored here.
export function createCountEntryController({port,onChange=()=>{}}){
 let generation=0,selected=null,open=null,pending=null,busy=false,closed=false,lastMessage='';
 const validId=x=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,150}$/.test(x);
 const update=(message)=>{lastMessage=message;onChange({message,canSubmit:!!selected&&!!open&&!pending&&!busy&&!closed,canInspect:!!pending&&!busy&&!closed})};
 const current=(g)=>!closed&&generation===g;
 function clearSelection(){selected=null;update('Select a product to count.')}
 function select(p){selected=p&&p.active===true&&validId(p.productId)&&(p.variantId===null||validId(p.variantId))?{productId:p.productId,variantId:p.variantId}:null;update(selected?'Product selected. Enter quantity and count.':'Select an active product with a verified identity.')}
 async function refresh(){const g=generation;try{const c=await port.getOpenCount();if(!current(g))return;if(!c||!validId(c.sessionId)||!validId(c.outletId)||!Number.isSafeInteger(c.revision)||c.revision<0||c.state!=='open')throw Error();open={sessionId:c.sessionId,outletId:c.outletId,revision:c.revision};update('Shared count '+c.sessionId+' is open. Select a product.')}catch{if(current(g)){open=null;update('No authorized open shared count is available.')}}}
 async function submit(quantity){if(!selected||!open||pending||busy||closed)return;const q=typeof quantity==='string'&&/^[1-9]\d{0,4}$/.test(quantity)?Number(quantity):NaN;if(!Number.isSafeInteger(q))return update('Enter a whole quantity from 1 to 99,999.');
  const g=generation,snapshot={...selected},count={...open};busy=true;update('Checking for unresolved count requests…');
  try{if(await port.assertNoUnresolved()!==true){if(current(g))update('An earlier count needs reconciliation before adding another.');return}if(!current(g))return;
   const requestId=port.newRequestId();if(!validId(requestId)||requestId.length<8)throw Error('REQUEST_ID');pending={requestId,sessionId:count.sessionId};update('Saving count…');
   let result;try{result=await port.addEntry({requestId,sessionId:count.sessionId,outletId:count.outletId,expectedRevision:count.revision,selection:snapshot,quantity:q})}catch{result=null}
   if(!current(g))return;await handle(result,g);
  }catch{if(current(g))update('Count service unavailable. No new request was sent.')}finally{if(current(g)){busy=false;update(pending?'Count outcome unknown. Inspect the existing request before continuing.':lastMessage)}}
 }
 async function handle(r,g){if(!pending||!current(g))return;
  if(r?.requestId!==pending.requestId||r.sessionId!==pending.sessionId)return;
  if(r.state==='committed'&&r.readbackVerified===true&&validId(r.entryId)&&Number.isSafeInteger(r.revision)&&r.revision>open.revision){pending=null;selected=null;open.revision=r.revision;update('Count saved and verified.');return}
  if(r.state==='rejected'&&r.noEffect===true){pending=null;selected=null;open=null;update('Count rejected without a change. Refresh the shared count.');await refresh()}
 }
 async function inspect(){if(!pending||busy||closed)return;const g=generation;busy=true;update('Inspecting existing request…');try{const r=await port.inspect({...pending});if(current(g))await handle(r,g)}catch{}finally{if(current(g)){busy=false;update(pending?'Count outcome still unknown. Do not resubmit.':lastMessage)}}}
 function dispose(){generation++;closed=true;selected=null;open=null;pending=null;update('Shared session ended.')}
 return {select,clearSelection,refresh,submit,inspect,dispose};
}
