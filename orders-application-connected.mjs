import {connectOrdersApplication} from './orders-application-connection.mjs';
import {mountSpecialOrdersAlpha} from './special-orders-alpha-ui.mjs';
import {mountAdmittedUnifiedOrderList} from './unified-orders-list-view.mjs';
import {mountGeneralPreorderCampaign} from './general-preorder-campaign-ui.mjs';
import {mountReceivingReview} from './special-orders-receiving.mjs';
// Mount only on a route already admitted by the canonical Security/Web host.
const controllers=Object.freeze({ordersList:mountAdmittedUnifiedOrderList,intake:mountSpecialOrdersAlpha,campaignCatalog:mountGeneralPreorderCampaign,receiving:mountReceivingReview});
export function mountConnectedOrdersApplication(options){return connectOrdersApplication({...options,controllers});}
