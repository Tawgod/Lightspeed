// Closed fictional demo only. Never import from production or package into the addon.
// Static canned responses exercise UI, not a replacement Catalog resolver.
import {mountScannerLookup} from './scanner-lookup-ui.mjs';
const scope={tenant:'fictional',environment:'test',location:'fictional',sourceRef:'canned-demo',revision:'r1'};
const a={productId:'fictional-1',variantId:null,name:'Fictional model kit',active:true},b={productId:'fictional-2',variantId:'blue',name:'Fictional blue model',active:true},c={productId:'fictional-3',variantId:null,name:'Fictional retired item',active:false};
const canned=new Map([['000123',[a]],['000124',[a]],['012345',[a]],['SHARED',[a,b]],['9780000000001',[b]],['INACTIVE',[c]]]);
const response=candidates=>({scope:{...scope},complete:true,status:candidates.length>1?'AMBIGUOUS':candidates.length?'EXACT_UNIQUE':'NO_MATCH',candidates:candidates.map(x=>({...x}))});
mountScannerLookup(document,{fixture:true,resolve:({value})=>response(canned.get(value)||[]),verifySelection:({productId,variantId})=>response([a,b,c].filter(x=>x.productId===productId&&x.variantId===variantId))});
