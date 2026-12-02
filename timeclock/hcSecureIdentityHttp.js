// Dedicated TLS listener adapter; never mount behind an unverified proxy.
// No listener, credentials, database connection or authority is created here.
const prefix='/api/timeclock/integrations/hc-secure/';
const deny={error:'Employee verification denied.'};
const fingerprint=/^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/;
const single=(req,name)=>{
  const values=[];
  for(let i=0;i<req.rawHeaders.length;i+=2)if(req.rawHeaders[i].toLowerCase()===name)values.push(req.rawHeaders[i+1]);
  return values.length===1?values[0]:null;
};
export function createHcSecureIdentityHttp({enabled=false,provider,peerFingerprint}={}){
  const ready=enabled===true&&typeof provider?.handle==='function'&&typeof peerFingerprint==='string'&&fingerprint.test(peerFingerprint);
  return async function handle(req,res){
    let timer;
    const respond=(status,body=deny)=>{
      if(res.destroyed||res.headersSent)return;
      res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','Connection':'close'});
      res.end(JSON.stringify(body));
    };
    try{
      const op=req.url===prefix+'verify-pin'?'verify-pin':req.url===prefix+'authorize'?'authorize':null;
      const peer=req.socket.getPeerCertificate?.();
      const credential=single(req,'x-hc-identity-credential'),audience=single(req,'x-hc-identity-audience');
      const browser=req.rawHeaders.some((v,i)=>i%2===0&&/^(origin|sec-fetch-.*|cookie)$/i.test(v));
      const length=single(req,'content-length');
      if(!ready||!op||req.method!=='POST'||req.socket.encrypted!==true||req.socket.authorized!==true||peer?.fingerprint256!==peerFingerprint||browser||!credential||!audience||single(req,'content-type')!=='application/json'||req.headers['transfer-encoding']!==undefined||!length||!/^\d{1,4}$/.test(length)||Number(length)>1024||Number(length)<2){respond(403);return;}
      const chunks=[];let count=0;
      timer=setTimeout(()=>{respond(403);req.destroy();},1500);
      for await(const chunk of req){count+=chunk.length;if(count>1024){respond(403);req.destroy();return;}chunks.push(chunk);}
      clearTimeout(timer);
      if(count!==Number(length)||res.destroyed||res.headersSent)return respond(403);
      const raw=Buffer.concat(chunks).toString('utf8');
      const body=JSON.parse(raw);
      // Only compact JSON from the approved backend client; rejects duplicate keys.
      if(JSON.stringify(body)!==raw)return respond(403);
      const result=await provider.handle({operation:op,body,credential,audience,browserOrigin:false,transport:Object.freeze({authorized:true,fingerprint:peer.fingerprint256})});
      if(result?.status!==200)return respond(403);
      const employee=result.body?.employee;
      if(!employee||typeof employee.active!=='boolean'||(op==='verify-pin'&&employee.active!==true)||employee.id!==body?.employeeId||employee.employeeNumber!==null)return respond(403);
      return respond(200,{employee:{id:employee.id,active:employee.active,employeeNumber:null}});
    }catch{return respond(403);}finally{clearTimeout(timer);}
  };
}
