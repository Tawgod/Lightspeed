// Isolated composition only. No public ingress or production startup hook.
import {createServer} from 'node:https';
import {createHcSecureIdentityProvider} from '../hcSecureIdentity.js';
import {createHcSecureIdentityHttp} from '../hcSecureIdentityHttp.js';
import {buildRestrictedIdentityPoolOptions} from './restricted-identity-pool.mjs';

export async function startIdentityLoopback({environment={},createPool,pinHash,tls,peerFingerprint}={}) {
  const options=buildRestrictedIdentityPoolOptions(environment);
  if(!options)return null;
  if(typeof createPool!=='function'||typeof pinHash!=='function'||!tls?.key||!tls?.cert||!tls?.ca||
      typeof peerFingerprint!=='string'||! /^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(peerFingerprint))throw new Error('Invalid isolated identity composition.');
  let pool,server;
  try {
    pool=createPool(options);
    if(typeof pool?.query!=='function'||typeof pool?.end!=='function')throw new Error('Invalid restricted pool.');
    const provider=createHcSecureIdentityProvider({pool,pinHash,environment,verifyTransport:({transport,signal})=>
      !signal.aborted&&transport?.authorized===true&&transport.fingerprint===peerFingerprint});
    const handler=createHcSecureIdentityHttp({enabled:true,provider,peerFingerprint});
    server=createServer({key:tls.key,cert:tls.cert,ca:tls.ca,requestCert:true,rejectUnauthorized:true,
      minVersion:'TLSv1.2',handshakeTimeout:2000,headersTimeout:2000,requestTimeout:5000,keepAliveTimeout:1000,maxHeaderSize:4096},handler);
    server.maxConnections=8;
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>{server.removeListener('error',reject);resolve();});});
    let closing;
    return Object.freeze({origin:'https://127.0.0.1:'+server.address().port,close(){
      return closing??=(async()=>{await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});await pool.end();})();
    }});
  } catch {
    if(server?.listening)await new Promise(resolve=>server.close(resolve));
    if(typeof pool?.end==='function')await pool.end().catch(()=>{});
    throw new Error('Isolated identity composition failed.');
  }
}
