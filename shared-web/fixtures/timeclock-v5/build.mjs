import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=dirname(fileURLToPath(import.meta.url));
const read=p=>readFileSync(join(root,p),'utf8');
const sha=(s,encoding='hex')=>createHash('sha256').update(s,'utf8').digest(encoding);
const code=['base.js','model.js','ui.js'].map(read).join('\n');
const css=read('all.css');
const owners={timeclock:'Timeclock',attendance:'Timeclock + Admin'};
function htmlFor(page,standalone=false){
 const script=code+'\n'+(standalone?`const pageRoot=document.getElementById('timeclock-preview'),pageModel=createTimeclockDemo();let cleanupPage;function showPage(page){cleanupPage?.();cleanupPage=mountTimeclockPrototype(pageRoot,{page,model:pageModel});for(const b of document.querySelectorAll('[data-demo-page]'))b.setAttribute('aria-pressed',String(b.dataset.demoPage===page));}for(const b of document.querySelectorAll('[data-demo-page]'))b.addEventListener('click',()=>showPage(b.dataset.demoPage));showPage('attendance');\n`:`mountTimeclockPrototype(document.getElementById('timeclock-preview'),{page:${JSON.stringify(page)}});\n`);
 if(/<\/script/i.test(script)||/<\/style/i.test(css))throw Error('Invalid inline delimiter');
 const scriptHash=sha(script,'base64'),policy="default-src 'none'; script-src 'sha256-"+scriptHash+"'; style-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'";
 const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="'+policy+'"><title>Hobby Corner — Timeclock prototype v5</title><style>body{margin:0;background:#edf4fc}.demo-nav{display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:14px 18px;background:#102c49;color:white;font:15px system-ui}.demo-nav button{font:inherit;padding:9px 12px;border:1px solid #ccdced;border-radius:7px;background:white;color:#102b48}.demo-nav button[aria-pressed=true]{background:#1856a2;color:white}.demo-nav strong{margin-right:auto}'+css+'</style></head><body>'+(standalone?'<nav class="demo-nav" aria-label="Prototype pages"><strong>Hobby Corner · Timeclock rehearsal v5</strong><button type="button" data-demo-page="attendance">Administration</button><button type="button" data-demo-page="timeclock">My Timeclock</button></nav>':'')+'<main id="timeclock-preview"></main><script>'+script+'</script></body></html>';
 return {html,sha256:sha(html),scriptHashes:[scriptHash],bytes:Buffer.byteLength(html)};
}
// Host may call only after independently pinning this exact reviewed source in Git; not an approval or source authenticity proof.
export function createTimeclockInteractiveMounts(sourceRevision){if(typeof sourceRevision!=='string'||!/^[0-9a-f]{40}$/.test(sourceRevision))throw Error('Exact reviewed source revision required');return Object.entries(owners).map(([routeId,owner])=>{const {bytes,...artifact}=htmlFor(routeId);return {routeId,owner,sourceRevision,mode:'fictional-only',...artifact};});}
export function build(output){mkdirSync(output,{recursive:true});const artifacts=[['index.html',htmlFor('attendance',true)],['timeclock/index.html',htmlFor('timeclock')],['admin/timeclock/index.html',htmlFor('attendance')]];const manifest={mode:'fictional-only',gitRevision:null,files:[],source:[]};for(const [path,a] of artifacts){mkdirSync(dirname(join(output,path)),{recursive:true});writeFileSync(join(output,path),a.html);manifest.files.push({path,bytes:a.bytes,sha256:a.sha256,scriptHashes:a.scriptHashes});}for(const path of ['base.js','model.js','ui.js','all.css','test-model.cjs','build.mjs']){const content=read(path);mkdirSync(join(output,'source'),{recursive:true});writeFileSync(join(output,'source',path),content);manifest.source.push({path:'source/'+path,sha256:sha(content),bytes:Buffer.byteLength(content)});}writeFileSync(join(output,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');return manifest;}
if(process.argv[1]===fileURLToPath(import.meta.url))console.log(JSON.stringify(build(process.argv[2]??join(root,'dist')),null,2));
