// Visual shell selectively adapted from PR22; no backend, iframe URL or message authority.
export function openSplitOverlayShell(document,{title='Hobby Corner — Recall / Split Order',onClose=()=>{}}={}){
 if(!document?.body||document.getElementById('hct-split-overlay'))return null;
 const previous=document.activeElement;
 const overlay=document.createElement('dialog');overlay.id='hct-split-overlay';
 if(typeof overlay.showModal!=='function'||typeof overlay.close!=='function')return null;
 overlay.setAttribute('aria-labelledby','hct-split-title');
 Object.assign(overlay.style,{position:'fixed',inset:'0',margin:'0',width:'100%',height:'100%',maxWidth:'none',maxHeight:'none',boxSizing:'border-box',border:'0',background:'rgba(16,44,72,.72)',display:'flex',alignItems:'center',justifyContent:'center',padding:'min(28px, 3vw)'});
 const panel=document.createElement('div');
 Object.assign(panel.style,{width:'min(1180px, 96vw)',height:'min(820px, 92vh)',background:'#fff',borderRadius:'12px',overflow:'hidden',boxShadow:'0 20px 60px rgba(0,0,0,.45)',display:'flex',flexDirection:'column'});
 const bar=document.createElement('div');
 Object.assign(bar.style,{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'10px 14px',background:'#102c48',color:'#fff',fontFamily:'Arial,sans-serif',fontWeight:'700'});
 const heading=document.createElement('div');heading.id='hct-split-title';heading.textContent=title;
 const button=document.createElement('button');button.type='button';button.textContent='Close';
 Object.assign(button.style,{border:'1px solid rgba(255,255,255,.45)',background:'#fff',color:'#111827',borderRadius:'6px',padding:'7px 11px',cursor:'pointer',fontWeight:'700'});
 const content=document.createElement('div');Object.assign(content.style,{flex:'1',minHeight:'0',display:'flex',flexDirection:'column'});
 let closed=false;
 function close(){
  if(closed)return;closed=true;
  if(overlay.open)overlay.close();overlay.remove();
  try{onClose();}finally{if(previous?.isConnected)previous.focus();}
 }
 button.addEventListener('click',close);
 overlay.addEventListener('click',event=>{if(event.target===overlay)close();});
 overlay.addEventListener('cancel',event=>{event.preventDefault();close();});
 overlay.addEventListener('close',close);
 bar.append(heading,button);panel.append(bar,content);overlay.append(panel);
 document.body.append(overlay);
 try{overlay.showModal();}catch{overlay.remove();return null;}
 button.focus();
 return Object.freeze({content,close});
}
