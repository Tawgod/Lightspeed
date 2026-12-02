// Ephemeral Core retrieval receipt, not independently admitted source evidence.
import {fingerprintLightspeedPayload as hash} from './idempotency.js';
export const receiptOperations=Object.freeze(['customer.search','customer.read','customer.credit','sale.search','sale.read','fulfillment.read','purchaseOrder.list','purchaseOrder.read','purchaseOrder.receipts','catalog.categories','catalog.brands','catalog.tags','catalog.suppliers','catalog.customFields','catalog.productCustomFields']);
const scopeKeys=['tenant','environment','location','sourceRef','revision'];
const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===k.length&&k.every(v=>Object.hasOwn(x,v));
const literal=x=>typeof x==='string'&&x.length>0&&x.length<=256&&!/[\x00-\x1f\x7f]/.test(x);
const equal=(a,b)=>hash(a)===hash(b);
export function createAlphaReadReceipt({clock=Date.now}={}){
 if(typeof clock!=='function')throw TypeError('Trusted retrieval clock required');
 let entry=null,closed=false;
 const close=()=>{entry=null;closed=true};
 return Object.freeze({
  capture({operation,input,providerInput,authority,raw,attemptedPaths}={}){
   try{
    if(closed||entry||!receiptOperations.includes(operation)||!exact(authority,['binding','scope'])||!literal(authority.binding)||!exact(authority.scope,scopeKeys)||!scopeKeys.every(k=>literal(authority.scope[k]))||authority.scope.environment!=='test'||!Array.isArray(attemptedPaths)||attemptedPaths.length<1||attemptedPaths.length>60||!attemptedPaths.every(p=>typeof p==='string'&&p.startsWith('/api/')&&p.length<=2048))throw Error('RETRIEVAL');
    const now=clock();if(!Number.isSafeInteger(now)||now<0)throw Error('CLOCK');
    // Digest canonical parsed JSON, never claim original wire-byte identity or coverage.
    entry=structuredClone({operation,input,providerInput,scope:authority.scope,binding:authority.binding,rawDigest:hash(raw),attemptedPathDigests:attemptedPaths.map(p=>hash(p)),retrievedAt:new Date(now).toISOString()});
    hash(entry);return true;
   }catch{close();return false}
  },
  read(q){
   try{
    if(closed||!entry||!exact(q,['operation','input','scope','rawDigest'])||q.operation!==entry.operation||!equal(q.input,entry.input)||!equal(q.scope,entry.scope)||q.rawDigest!==entry.rawDigest)return null;
    return structuredClone(entry);
   }catch{return null}
  },close
 });
}
