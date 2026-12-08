// Only the existing Settings page receives the exact reviewed admin client.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const client=readFileSync(new URL('./security-settings-client.mjs',import.meta.url),'utf8');
const ui=readFileSync(new URL('./security-settings-ui.mjs',import.meta.url),'utf8').replace(/^import \{createHcSecuritySettingsClient\} from '\.\/security-settings-client\.mjs';\n/m,'');
const entry=String.raw`
const requestRoot=document.querySelector('#security-computer-request');
if(requestRoot)mountHcDeviceRequest({root:requestRoot});
const panel=document.querySelector('#security-panel'),tab=document.querySelector('#security-tab'),mount=document.querySelector('#security-admin-live'),fallback=document.querySelector('#security-static-fallback');
if(panel&&tab&&mount&&fallback){
 const ctl=mountHcSecuritySettings({root:mount});
 let selected=false;
 const sync=()=>{const active=tab.getAttribute('aria-selected')==='true'&&document.visibilityState!=='hidden';if(active===selected)return;selected=active;if(active){fallback.hidden=true;mount.hidden=false;void ctl.load()}else ctl.deactivate()};
 new MutationObserver(sync).observe(tab,{attributes:true,attributeFilter:['aria-selected']});
 document.addEventListener('visibilitychange',sync);
 addEventListener('pagehide',()=>{selected=false;ctl.deactivate()});
 addEventListener('pageshow',e=>{if(e.persisted)sync()});
 sync();
}
`;
export const securitySettingsScript=client+'\n'+ui+'\n'+entry;
export const securitySettingsHash="'sha256-"+createHash('sha256').update(securitySettingsScript).digest('base64')+"'";
const paths=['device/request','device/status','devices','device/preview','device/confirm','device/change-status','roles','role/options','role/preview','role/confirm','role/change-status'].map(x=>'https://timcorp-projects.com/HobbyCorner/private/security/'+x).join(' ');
export function decorateSecuritySettingsShell(html,csp){
 if(!html.includes('id="security-admin-live"')||!csp.includes('connect-src https://timcorp-projects.com/HobbyCorner/private/session')||!csp.includes('script-src '))throw Error('REVIEWED_SETTINGS_REQUIRED');
 return {html:html.replace(/<body(?:\s[^>]*)?>/i,m=>m+'<details><summary>Authorize this computer</summary><div id="security-computer-request"></div><p>Only request authorization on the computer you intend to use. An authorized administrator must approve the request separately.</p></details>').replace('</body>','<script type="module">'+securitySettingsScript+'</script></body>'),csp:csp.replace(/(script-src [^;]+)/,m=>m+' '+securitySettingsHash).replace('connect-src https://timcorp-projects.com/HobbyCorner/private/session','connect-src https://timcorp-projects.com/HobbyCorner/private/session '+paths)};
}
