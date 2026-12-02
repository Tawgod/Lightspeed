// Isolated preview composition only; owner-supplied source copied byte-for-byte at reviewed pin.
import {pathToFileURL} from 'node:url';
import {createPortalServer} from './portal.mjs';
import {createTimeclockInteractiveMounts} from './fixtures/timeclock-v5/build.mjs';

export const timeclockSourceRevision='4c4f69f1336f66370b3670ba57852228f987f07c';
const expected=Object.freeze({
 timeclock:Object.freeze({sha256:'2fe93ee21056b913d8e51bac560bc04c6e4f379721a29ca8b2fb05c1319f903d',script:'ypmAc5/vnqjEM2jjLPOS4TcmhzsB0LR8qEUYxZSwT0s=',bytes:100232}),
 attendance:Object.freeze({sha256:'770aafcd7216a1664542465cf98d5a293a9cb74db770c82cae76c8230884b959',script:'I9lV5mFkiVMk9TmYvFAT35Fd5eOOyOL2Q0wpB9jFMH8=',bytes:100233})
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
