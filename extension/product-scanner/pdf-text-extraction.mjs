// Server-side isolated acquisition helper. No upload route, storage or provider authority.
import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

export async function extractSupplierPdfText(bytes){
 if(!Buffer.isBuffer(bytes)||bytes.length<5||bytes.length>5_000_000||bytes.subarray(0,5).toString()!=='%PDF-')return {status:'INVALID_PDF'};
 const input=Buffer.from(bytes);
 const sha256=createHash('sha256').update(input).digest('hex');
 let dir;
 try{
  dir=await mkdtemp(join(tmpdir(),'hc-scanner-pdf-'));
  const path=join(dir,'document.pdf');
  await writeFile(path,input,{mode:0o600,flag:'wx'});
  const result=await new Promise(resolve=>{
   let output=[],size=0,finished=false,timer,limit=false;
   const child=spawn('pdftotext',['-f','1','-l','21','-layout','-enc','UTF-8',path,'-'],{shell:false,stdio:['ignore','pipe','ignore'],env:{PATH:'/usr/bin:/bin',LANG:'C.UTF-8'},cwd:dir});
   const done=value=>{if(finished)return;finished=true;clearTimeout(timer);resolve(value)};
   timer=setTimeout(()=>{limit=true;child.kill('SIGKILL')},5000);
   child.stdout.on('data',chunk=>{size+=chunk.length;if(size>1_000_000){limit=true;child.kill('SIGKILL')}else if(!limit)output.push(chunk)});
   child.on('error',()=>done({status:'UNAVAILABLE'}));
   child.on('close',code=>{if(limit)return done({status:'LIMIT_EXCEEDED'});if(code!==0)return done({status:'EXTRACTION_FAILED'});done({status:'EXTRACTED',text:Buffer.concat(output).toString('utf8')})});
  });
  if(result.status!=='EXTRACTED')return result;
  const pages=result.text.split('\f');if(pages.at(-1)==='')pages.pop();
  if(pages.length>20)return {status:'LIMIT_EXCEEDED'};
  if(!pages.some(p=>p.trim()))return {status:'NO_TEXT_OCR_REQUIRED',sha256};
  return {status:'REVIEW_REQUIRED',sha256,pages:pages.map((text,i)=>({page:i+1,text})),complete:false};
 }catch{return {status:'UNAVAILABLE'}}finally{if(dir)await rm(dir,{recursive:true,force:true})}
}
