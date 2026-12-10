import {mountDisconnectedSplitRecall} from './shell.mjs';
// Literal public mount only: no session probing, storage, fetch or fallback.
const root=document.getElementById('hc-split-root');
if(root){const view=mountDisconnectedSplitRecall({root});window.addEventListener('pagehide',()=>view.destroy(),{once:true});}
