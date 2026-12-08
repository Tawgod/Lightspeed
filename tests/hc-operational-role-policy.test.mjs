import test from 'node:test';
import assert from 'node:assert/strict';
import {createHcOperationalRolePolicy} from '../services/security/hcOperationalRolePolicy.mjs';
import {createHcFirstProductPolicy} from '../services/security/hcFirstProductPolicy.mjs';
import {selectHcToolPolicySnapshot} from '../services/security/hcToolPolicySnapshot.mjs';
const scope={tenant:'hobby-corner',environment:'test',location:'shop',resourceType:'product',resourceId:'p1',field:'name'};
const ids=['42','43'],empty={roles:[],memberships:[],individual:[]},base={tools:[],operations:[],policy:{toolPolicies:{}}};
const productRelease={reference:'review-1',registryRevision:'registry-1',scope:{tenant:'hobby-corner',environment:'test',location:'shop',sourceRef:'catalog',revision:'r1'},target:{id:'p1',variantId:null},fields:['productId','variantId','name'],expiresAt:10000,sites:['store'],employeeIds:ids};
const readEmployees=async()=>ids.map(employeeId=>({employeeId,label:'Fixture '+employeeId}));
const product=createHcFirstProductPolicy({release:productRelease,readCurrentRelease:()=>productRelease,readEmployees,now:()=>1});
const scannerRules=['grant','restrict'].map(kind=>({toolId:'scanner',operationId:'catalog.product.read',scope,kind,expiresAt:null}));
const scanner={toolId:'scanner',resolvePolicy:({rules})=>({operations:['catalog.product.read'],policy:{fixtureFields:rules.map(x=>x.scope.field)}})};
const prod={toolId:'products',resolvePolicy:product.resolvePolicy};
async function rig(){
 const productRules=(await product.loadOptions({})).rules;
 const release={registryRevision:'registry-2',employeeIds:ids,expiresAt:10000,domains:[{toolId:'products',rules:productRules},{toolId:'scanner',rules:scannerRules}]};
 let current=release;const rows=Object.fromEntries(ids.map(employeeId=>[employeeId,{version:1,status:'ACTIVE',generation:'tc1-'+'a'.repeat(64),employment_hold:false,policy:{revision:'v1',...base}}]));
 const c={query:async(_sql,args)=>({rows:[rows[args[1]]]})};
 const api=createHcOperationalRolePolicy({release,readCurrentRelease:()=>current,readEmployees,domains:[prod,scanner],now:()=>1});
 const after={roles:[{id:'r',active:true,rules:[...productRules.filter(x=>x.kind==='grant'),scannerRules[0]]}],memberships:[{employeeId:'42',roleId:'r'}],individual:[]};
 return {api,c,rows,after,release,withdraw:()=>{current=null}};
}
test('existing product projection and separate explicit scanner policy coexist with same operation name',async()=>{
 const {api,c,after,rows}=await rig();
 const opts=await api.loadOptions(c);assert.equal(opts.rules.length,8);
 const p=await api.resolvePlan(c,{before:empty,after,intent:{kind:'membership.add',target:'42'}});
 const policy=p.affected[0].permissions;assert.deepEqual(policy.tools,['products','scanner']);assert.deepEqual(policy.operations,['catalog.product.read']);
 assert.equal(selectHcToolPolicySnapshot({revision:'v2',...policy},'products').snapshot.policy.profile,'hc.product.first-read/1');
 assert.deepEqual(selectHcToolPolicySnapshot({revision:'v2',...policy},'scanner').snapshot.policy,{fixtureFields:['name']});
 rows['42'].policy={revision:'v2',...policy};
 const restricted={...after,individual:[{employeeId:'42',rule:scannerRules[1]}]};
 const q=await api.resolvePlan(c,{before:after,after:restricted,intent:{kind:'individual.add',target:'42'}});
 assert.deepEqual(q.affected[0].permissions.tools,['products']);assert.deepEqual(q.affected[0].permissions.policy.toolPolicies.products,policy.policy.toolPolicies.products);
});
test('reject unknown, wildcard, mismatched tool, incomplete directory and stale/unmanaged policy',async()=>{
 const {api,c,after,rows,release,withdraw}=await rig();const intent={kind:'membership.add',target:'42'};
 for(const rule of [{...scannerRules[0],toolId:'orders'},{...scannerRules[0],scope:{...scope,resourceId:'*'}}]){
  assert.equal(await api.resolvePlan(c,{before:empty,after:{...after,individual:[{employeeId:'42',rule}]},intent}),null);
 }
 rows['42'].policy={revision:'v1',tools:['unmanaged'],operations:[],policy:{toolPolicies:{unmanaged:{operations:[],policy:{}}}}};
 assert.equal(await api.resolvePlan(c,{before:empty,after,intent}),null);
 const incomplete=createHcOperationalRolePolicy({release,readCurrentRelease:()=>release,readEmployees:async()=>[{employeeId:'42',label:'Only one'}],domains:[prod,scanner],now:()=>1});
 assert.equal(await incomplete.loadOptions(c),null);
 withdraw();assert.equal(await api.loadOptions(c),null);assert.equal(await api.resolvePlan(c,{before:empty,after,intent}),null);
});
test('owner resolver cannot introduce unregistered operation, duplicate or ambiguous rules rejected',async()=>{
 const {release,c,after}=await rig();
 const common={release,readCurrentRelease:()=>release,readEmployees,now:()=>1};
 const bad=createHcOperationalRolePolicy({...common,domains:[prod,{toolId:'scanner',resolvePolicy:()=>({operations:['catalog.product.price.modify'],policy:{}})}]});
 assert.equal(await bad.resolvePlan(c,{before:empty,after,intent:{kind:'membership.add',target:'42'}}),null);
 const malformed={...release,domains:[release.domains[0],{toolId:'scanner',rules:[scannerRules[0]]}]};
 assert.throws(()=>createHcOperationalRolePolicy({...common,release:malformed,domains:[prod,scanner]}));
 const duplicate={...release,domains:[release.domains[0],{toolId:'scanner',rules:[...scannerRules,scannerRules[0]]}]};
 assert.throws(()=>createHcOperationalRolePolicy({...common,release:duplicate,domains:[prod,scanner]}));
});
test('role update covers every affected active employee, stale employee stops entire plan',async()=>{
 const {api,c,rows,after}=await rig();const both={...after,memberships:[...after.memberships,{employeeId:'43',roleId:'r'}]};
 const p=await api.resolvePlan(c,{before:empty,after:both,intent:{kind:'membership.add',target:'42'}});assert.ok(p);
 const permissions=p.affected[0].permissions;for(const id of ids)rows[id].policy={revision:'v1',...permissions};
 const next={...both,roles:[{...both.roles[0],rules:both.roles[0].rules.filter(x=>x.toolId!=='scanner')}]};
 const q=await api.resolvePlan(c,{before:both,after:next,intent:{kind:'role.update',target:'r'}});assert.deepEqual(q.affected.map(x=>x.employeeId),ids);assert.ok(q.affected.every(x=>x.permissions.tools.length===1));
 rows['43'].employment_hold=true;assert.equal(await api.resolvePlan(c,{before:both,after:next,intent:{kind:'role.update',target:'r'}}),null);
});
