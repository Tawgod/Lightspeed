// Isolated preview composition only; owner-supplied source copied byte-for-byte at reviewed pin.
import {pathToFileURL} from 'node:url';
import {createPortalServer} from './portal.mjs';
import {createTimeclockInteractiveMounts} from './fixtures/timeclock-v5/build.mjs';

export const timeclockSourceRevision='c89c8007ae7fcfa8ff164a47b8158a98acecec09';
const expected=Object.freeze({
 timeclock:Object.freeze({sha256:'d0cfc27fc91682143fdff674135e05ddacc4ea9bc2a0065f285bc860a853878c',script:'jDaOsYFh/ByS7D1yWKKFo1tq2iziu/FVZ56kKgSydeY=',bytes:101608}),
 attendance:Object.freeze({sha256:'4c9437298ce416614c85a4a875d3bce9a05da1dd797494fe07290ec7519c02bb',script:'zlb1V49dKYC9xJVfURd9B76Y2flpSI6wX7ukHGlgJT0=',bytes:101609})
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
