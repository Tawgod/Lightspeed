// Isolated preview composition only; owner-supplied source copied byte-for-byte at reviewed pin.
import {pathToFileURL} from 'node:url';
import {createPortalServer} from './portal.mjs';
import {createTimeclockInteractiveMounts} from './fixtures/timeclock/web-prototype-artifacts.mjs';

export const timeclockSourceRevision='8d9c56e328d847d0ea890ed72d0a4a000a51a10d';
const expected=Object.freeze({
 timeclock:Object.freeze({sha256:'b5877f9b3977dbdf1d53b04dbca9ee2b8e7a5373166ae788e5c846f07a068d5f',script:'VjpAuSmJeewzhnQcylQrDacB3MpXP5s8rBsd3Jrd8Dk=',bytes:33348}),
 attendance:Object.freeze({sha256:'a2d003750e3142253973df9e43694a83b93daf2b67c85bb1991061df51136549',script:'/QQI9KpvdqR1Gqxs0/ctdEQS7wxftQ5psYpj5JN0r9Q=',bytes:33349})
});
export function reviewedTimeclockMounts(){
 const mounts=createTimeclockInteractiveMounts(timeclockSourceRevision);
 if(mounts.length!==2||new Set(mounts.map(m=>m.routeId)).size!==2)throw Error('Timeclock artifact count mismatch');
 for(const m of mounts){const e=expected[m.routeId];if(!e||m.sourceRevision!==timeclockSourceRevision||m.sha256!==e.sha256||m.scriptHashes.length!==1||m.scriptHashes[0]!==e.script||Buffer.byteLength(m.html)!==e.bytes)throw Error('Timeclock artifact differs from owner pin');}
 return mounts;
}
export function createPreviewServer(config){
 if(config.fixtureOnly!==true)throw Error('Preview requires explicit fictional-only mode');
 return createPortalServer({...config,interactiveMounts:reviewedTimeclockMounts()});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const server=createPreviewServer({publicOrigin:process.env.HC_PUBLIC_ORIGIN,basePath:process.env.HC_PUBLIC_BASE_PATH??'',fixtureOnly:process.env.HC_WEB_FIXTURE_ONLY==='1'});
 server.listen(Number(process.env.PORT??8080),process.env.HOST??'127.0.0.1',()=>console.log('Hobby Corner isolated preview listening'));
}
