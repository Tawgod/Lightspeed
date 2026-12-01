// Exact build-time allowlist. Empty until Core and Security approve a test origin.
export const APPROVED_ORIGINS=Object.freeze([]);
export const TEST_CONFIG=Object.freeze({mode:'isolated-test',origin:null,routes:Object.freeze({})});
export function testDestination(feature,config=TEST_CONFIG){
  try{
    if(config.mode!=='isolated-test'||!APPROVED_ORIGINS.includes(config.origin)||!Object.hasOwn(config.routes,feature))return null;
    const base=new URL(config.origin),path=config.routes[feature];
    if(base.protocol!=='https:'||base.origin!==config.origin||typeof path!=='string'||!path.startsWith('/')||path.startsWith('//')||path.includes('\\'))return null;
    const url=new URL(path,base);
    return url.origin===base.origin?url.href:null;
  }catch{return null;}
}
