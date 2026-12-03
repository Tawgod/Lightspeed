import {mountSplitSharedReview} from './shared-review.generated.mjs';
// Data-free public shell. Never used as a denied-session fallback.
export function mountDisconnectedSplitRecall({root}={}){
  return mountSplitSharedReview({root,disconnected:true});
}
