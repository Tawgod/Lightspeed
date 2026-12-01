// Visual shell selectively adapted from PR22; no backend, iframe URL or message authority.
export function openSplitOverlayShell(document,{title='Hobby Corner — Recall / Split Order',onClose=()=>{}}={}){
 if(!document?.body||document.getElementById('hct-split-overlay'))return null;
 const previous=document.activeElement;
 const overlay=document.createElement('div');overlay.id='hct-split-overlay';
 Object.assign(overlay.style,{position:'fixed',inset:'0',zIndex:'2147483646',background:'rgba(16,44,72,.72)',display:'flex',alignItems:'center',justifyContent:'center',padding:'28px'});
 const panel=document.createElement('div');
 panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-labelledby','hct-split-title');
 Object.assign(panel.style,{width:'min(1180px, 96vw)',height:'min(820px, 92vh)',background:'#fff',borderRadius:'12px',overflow:'hidden',boxShadow:'0 20px 60px rgba(0,0,0,.45)',display:'flex',flexDirection:'column'});
 const bar=document.createElement('div');
 Object.assign(bar.style,{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'10px 14px',background:'#102c48',color:'#fff',fontFamily:'Arial,sans-serif',fontWeight:'700'});
 const heading=document.createElement('div');heading.id='hct-split-title';heading.textContent=title;
 const button=document.createElement('button');button.type='button';button.textContent='Close';
 Object.assign(button.style,{border:'1px solid rgba(255,255,255,.45)',background:'#fff',color:'#111827',borderRadius:'6px',padding:'7px 11px',cursor:'pointer',fontWeight:'700'});
 const content=document.createElement('div');Object.assign(content.style,{flex:'1',minHeight:'0',display:'flex',flexDirection:'column'});
 let closed=false;
 function key(event){if(event.key==='Escape'){event.preventDefault();close();}}
 function close(){
  if(closed)return;closed=true;
  document.removeEventListener('keydown',key);overlay.remove();
  try{onClose();}finally{if(previous?.isConnected)previous.focus();}
 }
 button.addEventListener('click',close);
 overlay.addEventListener('click',event=>{if(event.target===overlay)close();});
 bar.append(heading,button);panel.append(bar,content);overlay.append(panel);
 document.body.append(overlay);document.addEventListener('keydown',key);button.focus();
 return Object.freeze({content,close});
}
