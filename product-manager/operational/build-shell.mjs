// Build the actual disconnected shell; no fixtures, network, package install or secret input.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
export function assembleProductManagerShell({read,sha256}){
 const wrap=(path,dependencies,outputs)=>{
  const raw=read(path);
  if(typeof raw!=='string'||/\bimport\s*\(/.test(raw)||/<\/script/i.test(raw))throw Error('Invalid reviewed shell module '+path);
  const body=raw.replace(/^import[^\n]*\n/gm,'').replace(/^export (const|function) /gm,'$1 ');
  if(/^(?:import|export)\b/m.test(body))throw Error('Unsupported module syntax '+path);
  return '(()=>{\n'+dependencies+'\n'+body+'\nreturn Object.freeze({'+outputs.join(',')+'});\n})();\n';
 };
 const script="'use strict';\n(()=>{\n"+
  'const reader='+wrap('../rehearsal/core-alpha-consumer.mjs','',['createProductManagerReadConsumer','createReviewedProductReadConsumer'])+
  'const view='+wrap('../rehearsal/core-alpha-view.mjs','',['bindCoreAlphaView'])+
  'const workspace='+wrap('workspace.mjs','',['createWorkspace'])+
  'const body='+wrap('page-body.mjs','',['pageBody'])+
  'const mount='+wrap('mount.mjs','const {createProductManagerReadConsumer,createReviewedProductReadConsumer}=reader;const {bindCoreAlphaView}=view;const {createWorkspace}=workspace;const {pageBody}=body;',['mountProductManagerShell'])+
  'const {mountProductManagerShell}=mount;\n'+read('shell-entry.mjs').replace(/^import[^\n]*\n/gm,'')+'\n})();\n';
 const css=read('page.css');
 if(/<\/script/i.test(script)||/<\/style/i.test(css))throw Error('Unexpected closing tag');
 const scriptHash=sha256(script),styleHash=sha256(css);
 const raw=read('shell.html');
 const html=raw.replace("script-src 'self'","script-src 'sha256-"+scriptHash+"'").replace("style-src 'self'","style-src 'sha256-"+styleHash+"'").replace('<link rel="stylesheet" href="./page.css">',()=>'<style>'+css+'</style>').replace('<script type="module" src="./shell-entry.mjs"></script>',()=>'<script>'+script+'</script>');
 if(!html.includes(script)||!html.includes(css)||!html.includes(scriptHash)||!html.includes(styleHash)||!html.includes("connect-src 'none'")||html.includes('src="./shell-entry.mjs"'))throw Error('Shell build failed');
 return {html,script,css,scriptHash,styleHash};
}
export function buildProductManagerShell(){
 const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
 return assembleProductManagerShell({read,sha256:value=>createHash('sha256').update(value,'utf8').digest('base64')});
}
// CLI writes only the named data-free HTML file; no deployment.
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const dest=process.argv[2]??'Product_Manager_Shell.html';
 writeFileSync(dest,buildProductManagerShell().html,{encoding:'utf8'});
 console.log('Built '+dest);
}
