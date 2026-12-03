import {startSplitRecallPage} from './page.mjs';
import {mountSplitRecall} from './mount.mjs';

// Actual standalone tool entrypoint for an admitted Shared Web page.
// The existing approved shared session client is supplied by the host.
export function launchSplitRecall({root,status,client,signOut,back,pageTarget}={}){
  return startSplitRecallPage({root,status,client,signOut,back,pageTarget,mount:mountSplitRecall});
}
