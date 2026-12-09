import test from 'node:test';
import assert from 'node:assert/strict';
import {createHcLaunchRoleDomains,allowDurableLaunchPolicy} from '../services/security/hcLaunchRolePolicy.mjs';
import {createHcOperationalRolePolicy} from '../services/security/hcOperationalRolePolicy.mjs';
import {createAlphaCatalogTestGrant} from '../services/security/hcAlphaCatalogLaunchPorts.mjs';
const {domains,resolvers}=createHcLaunchRoleDomains();
const employeeId='17';
const uuid='01234567-89ab-4cde-8fab-0123456789ab';
function snapshot(tool,filter=()=>true){
 const rules=domains.find(d=>d.toolId===tool).rules.filter(r=>r.kind==='grant'&&filter(r));
 const cap=resolvers.find(d=>d.toolId===tool).resolvePolicy({employeeId,rules});
 return {revision:'fixture-1',tools:[tool],operations:cap.operations,policy:{toolPolicies:{[tool]:cap}}};
}
const input={productId:uuid,variantId:null,before:'0',value:'1'};
const q={employeeId,tool:'products',operation:'product.retail',input,write:true};
const env={HC_LAUNCH_PIN_ONLY:'true',HC_LAUNCH_ALPHA_CATALOG_ENABLED:'true',HC_LAUNCH_ALPHA_WRITE_ENABLED:'true',HC_LAUNCH_ALPHA_CATALOG_OWNER_TEST:'true',HC_OWNER_TIMECLOCK_EMPLOYEE_ID:'17',HC_LAUNCH_ALPHA_CATALOG_TEST_UNTIL:'2026-12-16T00:00:00Z',HC_LAUNCH_ALPHA_WRITE_TEST_UNTIL:'2026-12-16T00:00:00Z'};
test('released registry is bounded, exact, grant/restriction paired',()=>{
 assert.ok(domains.every(d=>d.rules.length<=120));
 assert.ok(domains.reduce((n,d)=>n+d.rules.length,0)<=400);
 for(const d of domains)assert.equal(d.rules.filter(r=>r.kind==='grant').length,d.rules.filter(r=>r.kind==='restrict').length);
});
test('explicit durable retail effects survive temporary Owner expiry, absent effects do not',()=>{
 const g=createAlphaCatalogTestGrant({environment:env,now:()=>Date.parse('2026-12-17T00:00:00Z')});
 const permissions=snapshot('products');
 assert.equal(g.allowWrite({...q,permissions}),true);
 assert.equal(g.allowWrite({...q,permissions:snapshot('products',r=>r.operationId!=='catalog.product.price.modify')}),false);
 assert.equal(g.allowWrite({...q,permissions:snapshot('scanner')}),false);
 assert.equal(g.allowWrite({...q,permissions,input:{...input,before:'1'}}),false);
 assert.equal(g.allowWrite({...q,permissions:{tools:[],operations:[]}}),false);
 assert.equal(createAlphaCatalogTestGrant({environment:{...env,HC_LAUNCH_ALPHA_WRITE_ENABLED:'false'}}).allowWrite({...q,permissions}),false);
});
test('fixed projection grants are exact; older and malformed policies fail closed',()=>{
 const a={employeeId,tool:'orders',operation:'customerSearch',input:{query:'sample'}};
 assert.equal(allowDurableLaunchPolicy({...a,permissions:snapshot('orders')}),true);
 assert.equal(allowDurableLaunchPolicy({...a,permissions:snapshot('orders',r=>r.operationId!=='customers.contacts.read')}),false);
 const old=snapshot('products');old.policy.toolPolicies.products.policy.profile='hc.product.first-read/1';
 assert.equal(allowDurableLaunchPolicy({...q,permissions:old}),false);
 assert.equal(allowDurableLaunchPolicy({...q,permissions:snapshot('products'),operation:'product.delete'}),false);
});
test('zero supplier price needs separate cost grant and receipt permission',()=>{
 const p={employeeId,tool:'scanner',operation:'product.create',write:true,input:{name:'Fixture',sku:'SKU',retail:'1',suppliers:[{supplierId:uuid,code:null,price:'0'}]}};
 assert.equal(allowDurableLaunchPolicy({...p,permissions:snapshot('scanner')}),true);
 assert.equal(allowDurableLaunchPolicy({...p,permissions:snapshot('scanner',r=>r.operationId!=='catalog.product.cost.modify')}),false);
 assert.equal(allowDurableLaunchPolicy({...p,permissions:snapshot('scanner',r=>r.operationId!=='mutation.receipt.read')}),false);
 assert.equal(allowDurableLaunchPolicy({...p,permissions:snapshot('scanner'),operation:'status'}),true);
});
test('temporary Owner access is unchanged and cannot bypass a nonempty policy',()=>{
 const g=createAlphaCatalogTestGrant({environment:env,now:()=>Date.parse('2026-12-10T00:00:00Z')});
 assert.equal(g.allowWrite({...q,permissions:{tools:[],operations:[]}}),true);
 assert.equal(g.allowWrite({...q,employeeId:'18',permissions:{tools:[],operations:[]}}),false);
 assert.equal(g.allowWrite({...q,permissions:snapshot('products',r=>r.operationId!=='catalog.product.price.modify')}),false);
});

test('canonical role composer retains restrictions over grants and no unintended membership',async()=>{
 const {domains,resolvers,registryRevision}=createHcLaunchRoleDomains();
 const release={registryRevision,employeeIds:[employeeId],expiresAt:10000,domains};
 const composer=createHcOperationalRolePolicy({release,readCurrentRelease:()=>release,readEmployees:async()=>[{employeeId,label:'Fixture employee'}],domains:resolvers,now:()=>1});
 const g=domains.find(d=>d.toolId==='products').rules.filter(r=>r.kind==='grant');
 const restricted=domains.find(d=>d.toolId==='products').rules.find(r=>r.kind==='restrict'&&r.operationId==='catalog.product.price.modify');
 const empty={roles:[],memberships:[],individual:[]};
 const after={roles:[],memberships:[],individual:[...g,restricted].map(rule=>({employeeId,rule}))};
 const c={query:async()=>({rows:[{version:1,status:'ACTIVE',generation:'tc1-'+ 'a'.repeat(64),employment_hold:false,policy:{revision:'fixture-1',tools:[],operations:[],policy:{toolPolicies:{}}}}]})};
 const plan=await composer.resolvePlan(c,{before:empty,after,intent:{kind:'individual.add',target:employeeId}});
 assert.ok(plan);const permissions={revision:'fixture-2',...plan.affected[0].permissions};
 assert.equal(allowDurableLaunchPolicy({...q,permissions}),false);
 assert.equal(allowDurableLaunchPolicy({employeeId,tool:'products',operation:'detail',input:{},permissions}),true);
});
