// Standalone static entrypoint for the same data-free owner shell.
// Serve only reviewed static assets via Shared Web (or a local static server).
// No fetch, session, storage, fixture, remote URL or product data.
import {mountProductManagerShell} from './mount.mjs';
const root=document.querySelector('#pm-shell');
const shell=mountProductManagerShell({root});
addEventListener('pagehide',()=>shell.dispose(),{once:true});
