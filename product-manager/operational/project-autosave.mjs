// Shared browser controller. The authorized host owns the save/read transport.
// Only draft snapshots go through this controller.
export function createProjectAutosave({project,save,onStatus,delayMs=1200,clock=globalThis}={}){
 if(!project?.projectId||!Number.isSafeInteger(project.revision)||typeof save!=='function'||typeof onStatus!=='function'){
  throw new TypeError('PROJECT_AUTOSAVE_PORTS_REQUIRED');
 }
 const projectId=project.projectId;
 let revision=project.revision, updatedAt=project.updatedAt, timer, running, pending, closed=false, conflict=false;
 function report(state){
  if(!closed)onStatus({state,projectId,revision,updatedAt,unsaved:pending!==undefined||!!running});
 }
 async function flush(){
  clock.clearTimeout(timer);
  if(closed||conflict)return false;
  if(running)return running;
  if(pending===undefined)return true;
  const snapshot=pending;
  pending=undefined;
  running=Promise.resolve().then(async()=>{
   report('saving');
   try{
    const result=await save({projectId,revision,snapshot});
    if(result?.projectId!==projectId||result.revision!==revision+1)throw Error('INVALID_SAVE_RECEIPT');
    revision=result.revision;updatedAt=result.updatedAt;
    return true;
   }catch(error){
    pending??=snapshot;
    conflict=error?.message==='PROJECT_CONFLICT';
    return false;
   }
  });
  const saved=await running;
  running=undefined;
  report(saved?(pending===undefined?'saved':'unsaved'):(conflict?'conflict':'unavailable'));
  if(saved&&!closed&&pending!==undefined)return flush();
  return saved;
 }
 return Object.freeze({
  change(snapshot){
   if(closed)throw Error('PROJECT_CLOSED');
   pending=structuredClone(snapshot);
   report(conflict?'conflict':'unsaved');
   clock.clearTimeout(timer);
   if(!running&&!conflict)timer=clock.setTimeout(()=>void flush(),delayMs);
  },
  flush,
  close(){closed=true;clock.clearTimeout(timer)}
 });
}
