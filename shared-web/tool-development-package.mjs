// Local development composition; reuse the reviewed Web shell and exact owner
// fixture mounts. Does not instantiate operational services or use live data.
import {createPortalServer,routes} from './portal.mjs';
import {reviewedSettingsMount} from './settings-entry.mjs';
import {reviewedToolMounts} from './tool-preview-entry.mjs';
import {reviewedTimeclockMounts} from './preview-entry.mjs';
import {reviewedCountMount} from './count-preview-entry.mjs';
import {pathToFileURL} from 'node:url';
export {routes,sharedPortalStylesheet} from './portal.mjs';
export {createSharedToolSession} from './tool-session-client.mjs';
export function createToolDevelopmentServer({fixtureOnly=false,basePath='/HobbyCorner',ownerMounts=[]}={}){
 if(fixtureOnly!==true||!['','/HobbyCorner'].includes(basePath)||!Array.isArray(ownerMounts))throw Error('Explicit local fictional development required');
 const mounts=[reviewedSettingsMount(),...reviewedToolMounts(),...reviewedTimeclockMounts(),reviewedCountMount()];
 const seen=new Set();
 for(const m of ownerMounts){
  if(!m||seen.has(m.routeId)||routes.find(r=>r.id===m.routeId)?.owner!==m.owner||m.mode!=='fictional-only')throw Error('Exact unique owner fixture required');
  seen.add(m.routeId);
  const i=mounts.findIndex(v=>v.routeId===m.routeId);
  if(i===-1)mounts.push(m);else mounts[i]=m;
 }
 return createPortalServer({fixtureOnly:true,basePath,publicOrigin:'https://preview.invalid',interactiveMounts:mounts});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.env.HC_WEB_FIXTURE_ONLY!=='1')throw Error('Set HC_WEB_FIXTURE_ONLY=1 for fictional local preview');
 const port=Number(process.env.PORT??8080);
 if(!Number.isSafeInteger(port)||port<1||port>65535)throw Error('Invalid port');
 const basePath=process.env.HC_PUBLIC_BASE_PATH??'/HobbyCorner';
 createToolDevelopmentServer({fixtureOnly:true,basePath}).listen(port,'127.0.0.1',()=>console.log('Fictional tools: http://127.0.0.1:'+port+basePath+'/'));
}
