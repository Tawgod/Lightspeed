import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {decodeAlphaWrite,validAlphaIntent} from '../services/security/hcAlphaWriteContract.mjs';
import {planCustomerVendorWrite} from '../services/lightspeed/customerVendorWriter.mjs';
import {fingerprintLightspeedPayload as hash} from '../services/lightspeed/idempotency.js';

const C='30000000-0000-4000-8000-000000000001';
const update={customerId:C,before:{email:'old@example.com'},value:{email:'new@example.com'}};

test('customer update allows only an explicit changed profile field set in Special Orders',()=>{
 assert.equal(validAlphaIntent('orders','customer.update',update),true);
 assert.ok(decodeAlphaWrite({actor:'42',tool:'orders',operation:'customer.update',requestId:randomUUID(),input:update}));
 assert.equal(validAlphaIntent('products','customer.update',update),false);
 assert.equal(validAlphaIntent('orders','customer.update',{...update,value:{email:'old@example.com'}}),false);
 assert.equal(validAlphaIntent('orders','customer.update',{...update,value:{credit:'0'}}),false);
 assert.equal(validAlphaIntent('orders','customer.update',{...update,before:{email:'old@example.com',phone:null}}),false);
 assert.equal(validAlphaIntent('orders','customer.update',{...update,value:{email:'bad'}}),false);
});

test('customer update plan sends only allowlisted fields to the exact customer, preserving required names',()=>{
 const command={tenant:'hobby-corner',requestId:randomUUID(),customerId:C,providerId:C,predecessor:'alpha2-before',values:update.value};
 const planned=planCustomerVendorWrite({command,digest:hash(command),before:{id:C,first_name:'First',last_name:'Last',email:'old@example.com',phone:null,credit_limit:'500'}});
 assert.equal(planned.method,'PUT');
 assert.equal(planned.path,'/api/2026-10/customers/'+C);
 assert.deepEqual(planned.body,{first_name:'First',last_name:'Last',email:'new@example.com'});
 assert.equal(Object.hasOwn(planned.body,'credit_limit'),false);
 assert.throws(()=>planCustomerVendorWrite({command,digest:hash(command),before:{id:C,first_name:'First',last_name:'Last'}}));
});
