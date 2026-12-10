// Exact fixed-scope launch consumer for canonical durable tool snapshots.
// This is a domain adapter for the existing role metadata/publisher, not a
// role registry, identity provider, grant issuer or alternative policy store.
// No older/narrower grant is widened. Full fixed route projections must be
// explicitly assigned; finer field projections require their own release.
import {isDeepStrictEqual as equal} from 'node:util';
import {selectHcToolPolicySnapshot} from './hcToolPolicySnapshot.mjs';
import {alphaWriteOperations,validAlphaIntent} from './hcAlphaWriteContract.mjs';
const profile='hc.launch.released-tool-policy/1';
const registryRevision='hc-launch-released-operations-20261209-v1';
const exact=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===k.length&&k.every(a=>Object.hasOwn(x,a));
const tools=['products','scanner','count','orders','receiving'];
const id=x=>typeof x==='string'&&/^[1-9][0-9]{0,18}$/.test(x);
const readRoutes=['lookup','selection','detail','references','customerSearch','customerDetail','nameSearch','poList','poDetail','itemBatch','inventory'];
// These named resources designate only the currently released store-catalog
// or customer projection, not arbitrary resources, other stores or tenants.
// "test" is the existing serialized session discriminator of the live site.
function scope(resourceType,resourceId,field){return {tenant:'hobby-corner',environment:'test',location:'store',resourceType,resourceId,field}}
const product=(operationId,field)=>({operationId,scope:scope('product','store-catalog',field)});
const customer=(operationId,field)=>({operationId,scope:scope('customer','store-customers',field)});
const receipt=tool=>({operationId:'mutation.receipt.read',scope:scope('mutation',tool,'actor-owned-receipt')});
const refs=kind=>({operationId:'catalog.reference.read',scope:scope('reference',kind,'released-id-name-parent')});
const catalogRead=product('catalog.product.read','released-product-projection');
const lookupRead=product('catalog.product.read','exact-identifier-candidates');
const selectionRead=product('catalog.product.read','exact-selection');
const poRead={operationId:'purchasing.po.read',scope:scope('purchase-order','store-purchase-orders','released-po-lines')};
const labelItem=product('catalog.product.read','released-item-name-sku-retail');
const stockRead={operationId:'inventory.snapshot.read',scope:scope('inventory','store-outlets','released-stock-reorder')};
const contacts=customer('customers.contacts.read','released-name-email-phone-mobile');
const baseCustomer=customer('customers.read','released-customer-profile');
const createBase=product('catalog.product.create','standard-product');
const createApproval=product('catalog.product.create.approve','standard-product');
const createExecution=product('catalog.product.create.execute','standard-product');
const updateFields=['name','retail','sku','codes','description','brand','category','supplier'];
const identity=field=>product('catalog.product.identity.modify',field);
const price=product('catalog.product.price.modify','retail-usd-ex-tax');
const cost=product('catalog.product.cost.modify','supplier-cost-usd-ex-tax');
const supplier=product('catalog.supplier.link.modify','supplier-association');
const dedup=a=>a.filter((x,i)=>!a.slice(0,i).some(y=>equal(x,y)));
function updateGrants(field){return [product('catalog.product.update',field),product('catalog.product.update.approve',field),product('catalog.product.update.execute',field),...(field==='retail'?[price]:['sku','codes'].includes(field)?[identity(field)]:field==='supplier'?[supplier,cost]:[])]}
const extraCreate={
 description:product('catalog.product.create','description'),brandId:product('catalog.product.create','brand'),categoryId:product('catalog.product.create','category'),
 codes:identity('codes'),suppliers:supplier,trackInventory:product('catalog.product.create','track-inventory')
};
function readRequired(tool,operation,input){
 if(!tools.includes(tool)||!readRoutes.includes(operation))return null;
 if(['poList','poDetail'].includes(operation))return tool!=='count'?[poRead]:null;
 if(operation==='itemBatch')return tool!=='count'?[labelItem]:null;
 if(operation==='inventory')return [stockRead];
 if(tool==='receiving')return null;
 if(operation==='lookup'||operation==='nameSearch')return [lookupRead];
 if(operation==='selection')return [selectionRead];
 if(operation==='detail')return [catalogRead];
 if(operation==='references')return tool!=='count'&&['categories','suppliers','brands','tags'].includes(input?.kind)?[refs(input.kind)]:null;
 if(tool!=='orders')return null;
 return operation==='customerSearch'?[customer('customers.search','released-candidate-projection'),baseCustomer,contacts]:[baseCustomer,contacts];
}
function writeRequired(tool,operation,input){
 if(operation==='status')return ['products','scanner','orders'].includes(tool)?[receipt(tool)]:null;
 if(!Object.hasOwn(alphaWriteOperations,operation)||!alphaWriteOperations[operation].includes(tool)||!validAlphaIntent(tool,operation,input))return null;
 if(operation==='customer.create')return [customer('customers.create','basic-customer'),customer('customers.create.approve','basic-customer'),customer('customers.create.execute','basic-customer'),...((input.email!==null||input.phone!==null)?[customer('customers.contacts.update','email-phone')]:[]),receipt(tool)];
 if(operation==='product.create'){
  const out=[createBase,createApproval,createExecution,identity('sku'),price,receipt(tool)];
  for(const k of Object.keys(extraCreate))if(Object.hasOwn(input,k))out.push(extraCreate[k]);
  // A supplier association with an explicitly supplied price (zero included)
  // is independently a cost effect. An omitted/empty association isn't one.
  if(input.suppliers?.some(x=>x.price!==null))out.push(cost);
  return dedup(out);
 }
 const field=operation.slice('product.'.length);
 return updateFields.includes(field)?[...updateGrants(field),receipt(tool)]:null;
}
function optionsFor(tool){
 if(tool==='receiving')return [poRead,labelItem,stockRead];
 const read=[lookupRead,selectionRead,catalogRead,stockRead,...(tool==='count'?[]:[poRead,labelItem]),...(tool==='count'?[]:['categories','suppliers','brands','tags'].map(refs)),...(tool==='orders'?[customer('customers.search','released-candidate-projection'),baseCustomer,contacts]:[])];
 if(tool==='count')return read;
 return dedup([...read,receipt(tool),createBase,createApproval,createExecution,identity('sku'),price,cost,...Object.values(extraCreate),...updateFields.flatMap(updateGrants),...(tool==='orders'?[customer('customers.create','basic-customer'),customer('customers.create.approve','basic-customer'),customer('customers.create.execute','basic-customer'),customer('customers.contacts.update','email-phone')]:[])]);
}
const registry=new Map(tools.map(tool=>[tool,optionsFor(tool)]));
const ruleShape=(tool,g,kind)=>({toolId:tool,operationId:g.operationId,scope:structuredClone(g.scope),kind,expiresAt:null});
const known=(tool,g)=>registry.get(tool)?.some(x=>equal(x,g))===true;
// Existing hcOperationalRolePolicy resolves restriction-over-grant FIRST and
// supplies only explicitly selected known grant rules. This adapter cannot
// persist, invent membership or elevate an older first-product policy.
export function createHcLaunchRoleDomains(){
 const domains=tools.map(toolId=>({toolId,rules:registry.get(toolId).flatMap(g=>[ruleShape(toolId,g,'grant'),ruleShape(toolId,g,'restrict')])}));
 const resolvers=tools.map(toolId=>({toolId,resolvePolicy({employeeId,rules}={}){
  if(!id(employeeId)||!Array.isArray(rules)||rules.length===0||rules.some(r=>!exact(r,['toolId','operationId','scope','kind','expiresAt'])||r.toolId!==toolId||r.kind!=='grant'||r.expiresAt!==null||!known(toolId,{operationId:r.operationId,scope:r.scope})))return null;
  const grants=dedup(rules.map(r=>({operationId:r.operationId,scope:structuredClone(r.scope)})));
  return {operations:[...new Set(grants.map(g=>g.operationId))],policy:{profile,registryRevision,grants}};
 }}));
 return {registryRevision,domains,resolvers};
}
export function allowDurableLaunchPolicy({employeeId,permissions,tool,operation,input,write=false}={}){
 if(!id(employeeId)||!registry.has(tool))return false;
 const selected=selectHcToolPolicySnapshot(permissions,tool);
 if(selected.status!=='SELECTED')return false;
 const snapshot=selected.snapshot,p=snapshot.policy;
 if(!exact(p,['profile','registryRevision','grants'])||p.profile!==profile||p.registryRevision!==registryRevision||!Array.isArray(p.grants)||p.grants.length>registry.get(tool).length||p.grants.some(g=>!exact(g,['operationId','scope'])||!known(tool,g)||!snapshot.operations.includes(g.operationId))||dedup(p.grants).length!==p.grants.length||snapshot.operations.some(op=>!p.grants.some(g=>g.operationId===op)))return false;
 const required=write?writeRequired(tool,operation,input):readRequired(tool,operation,input);
 return !!required&&required.every(g=>p.grants.some(x=>equal(x,g)));
}
