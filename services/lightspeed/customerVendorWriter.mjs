// Canonical customer-domain vendor port, not a new mutation engine or HTTP route.
// Customer/Sales supplies immutable staged intent, exact grants, durable dispatch
// marker, acknowledgement and reconciliation through the shared writer.
import {createLightspeedTransport} from './client.js';
import {fingerprintLightspeedPayload as hash} from './idempotency.js';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(y=>Object.hasOwn(x,y));
const fields=new Set(['first_name','last_name','company_name','email','phone','mobile','physical_address_1','physical_address_2','physical_city','physical_state','physical_postcode','physical_country_id','postal_address_1','postal_address_2','postal_city','postal_state','postal_postcode','postal_country_id','note']);
const value=x=>x===null||typeof x==='string'&&x.length<=512&&!/[\x00-\x1f\x7f]/.test(x);
const copy=x=>{hash(x);return structuredClone(x)};
export function planCustomerVendorWrite({command,digest,before}={}){
 if(!exact(command,['tenant','requestId','customerId','providerId','predecessor','values'])||hash(command)!==digest||!uuid(command.providerId)||typeof command.customerId!=='string'||!command.customerId||typeof command.tenant!=='string'||!command.tenant||typeof command.requestId!=='string'||!command.requestId||typeof command.predecessor!=='string'||!command.predecessor||!before||before.id!==command.providerId)throw Error('Exact customer update required');
 const v=command.values;
 if(!v||Object.getPrototypeOf(v)!==Object.prototype||!Object.keys(v).length||Object.keys(v).some(k=>!fields.has(k)||!value(v[k])))throw Error('Unsupported customer fields');
 // PUT documents required names. Preserve their fresh values if unchanged;
 // never send the full raw customer row (credit, loyalty, consent etc.).
 const body={first_name:before.first_name,last_name:before.last_name,...copy(v)};
 if(!value(body.first_name)||!value(body.last_name)||Object.entries(v).some(([k,x])=>!Object.hasOwn(before,k)||!value(before[k])))throw Error('Missing original customer evidence');
 return {method:'PUT',path:'/api/2026-10/customers/'+command.providerId,body};
}
export function createCustomerVendorCallbacks({connection,readDispatchTarget,confirmDispatch,recordAcknowledgement,readInspectionTarget,confirmInspection,verifyObservation}={}){
 if(!connection||![readDispatchTarget,confirmDispatch,recordAcknowledgement,readInspectionTarget,confirmInspection,verifyObservation].every(f=>typeof f==='function'))throw TypeError('Existing customer writer owner ports required');
 const reader=createLightspeedTransport({...connection,mutationsAllowed:false,readRetries:0}),writer=createLightspeedTransport({...connection,mutationsAllowed:true,readRetries:0});
 return Object.freeze({
  async dispatch({command,digest,eventId}){
   const q={command:copy(command),digest,eventId};
   if(!uuid(eventId)||hash(q.command)!==digest||!uuid(q.command.providerId))throw Error('Invalid customer event');
   const target=copy(await readDispatchTarget(q));
   if(!exact(target,['verified','digest','providerId','predecessor','before'])||target.verified!==true||target.digest!==digest||target.providerId!==command.providerId||target.predecessor!==command.predecessor)throw Error('Customer target not admitted');
   const plan=planCustomerVendorWrite({...q,before:target.before});
   if(await confirmDispatch({...q,target,planDigest:hash(plan)})!==true)throw Error('Dispatch unavailable');
   const response=await writer.request(plan.path,{method:plan.method,body:plan.body,correlationId:eventId});
   // Successful body may vary by vendor; a contradictory ID is never accepted.
   const returned=response?.data?.id??response?.id;
   if(returned!==undefined&&returned!==command.providerId)throw Error('Uncertain acknowledgement');
   if(await recordAcknowledgement({...q,providerId:command.providerId,planDigest:hash(plan)})!==true)throw Error('Acknowledgement not recorded');
  },
  async observe({command,digest,eventId}){
   try{
    const q={command:copy(command),digest,eventId};
    if(!uuid(eventId)||hash(q.command)!==digest||!uuid(q.command.providerId))return null;
    const target=copy(await readInspectionTarget(q));
    if(!exact(target,['verified','digest','eventId','providerId'])||target.verified!==true||target.digest!==digest||target.eventId!==eventId||target.providerId!==command.providerId||await confirmInspection({...q,target})!==true)return null;
    const raw=await reader.request('/api/2026-10/customers/'+target.providerId,{correlationId:eventId});
    const row=raw?.data??raw;if(row?.id!==target.providerId||Object.entries(command.values).some(([k,v])=>!Object.hasOwn(row,k)||row[k]!==v))return null;
    const proof=await verifyObservation({...q,target,raw:copy(raw)});
    if(!proof||proof.complete!==true||proof.digest!==digest||proof.eventId!==eventId||proof.predecessor!==command.predecessor||typeof proof.revision!=='string'||!proof.revision||proof.revision===command.predecessor||proof.customerId!==command.customerId||hash(proof.values)!==hash(command.values)||await confirmInspection({...q,target})!==true)return null;
    // No raw PII is returned by this port.
    return {eventId,revision:proof.revision};
   }catch{return null}
  }
 });
}
