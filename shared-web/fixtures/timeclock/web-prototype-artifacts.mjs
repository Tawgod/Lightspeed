// Host-only reviewed fictional artifact builder for WEB-02. No arbitrary input files or HTML.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const modules=['attendance-validation.mjs','manual-entry-preview.mjs','attendance-display.mjs','daily-attendance.mjs','payroll-preview.mjs','web-prototype.mjs','web-prototype-ui.mjs'];
const read=file=>readFileSync(new URL(file,import.meta.url),'utf8');
const hash=(s,encoding)=>createHash('sha256').update(s,'utf8').digest(encoding);
export function createTimeclockInteractiveMounts(sourceRevision){
 if(typeof sourceRevision!=='string'||!/^[0-9a-f]{40}$/.test(sourceRevision))throw Error('Exact Timeclock source revision required');
 const code=modules.map(file=>read(file).replace(/^import .*?;\n/gm,'').replace(/^export (function|const) /gm,'$1 ')).join('\n');
 const css=read('web-prototype.css');
 return [['timeclock','Timeclock'],['attendance','Timeclock + Admin']].map(([routeId,owner])=>{
  const script=code+'\nmountTimeclockPrototype(document.getElementById("timeclock-preview"),{page:'+JSON.stringify(routeId)+'});\n';
  if(/<\/script/i.test(script)||/<\/style/i.test(css))throw Error('Unsafe reviewed inline artifact delimiter');
  const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Fictional Timeclock preview</title><style>body{margin:0;background:#edf2f5}'+css+'</style></head><body><main id="timeclock-preview"></main><script>'+script+'</script></body></html>';
  return {routeId,owner,sourceRevision,mode:'fictional-only',html,sha256:hash(html,'hex'),scriptHashes:[hash(script,'base64')]};
 });
}
