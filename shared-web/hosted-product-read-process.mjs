// Reviewed runtime process composition. Owner factories are static build inputs,
// not runtime checkout or environment-selected modules.
import {startCoreHostedProductReads} from '../.core-source/services/lightspeed/alphaHostedProductReads.mjs';
import {createHcHostedSessionOwner} from '../.security-source/services/security/hcHostedBrowserSession.mjs';
import {startHostedProductReadWeb} from './hosted-product-read-entry.mjs';

export async function launchHostedProductReadProcess({config,ports,environment=process.env,signals=process}={}){
 // Railway metadata checks prevent accidentally launching this package elsewhere.
 // They are NOT evidence of ingress, identity, permissions or source admission;
 // Core independently invokes the approved verifyCommissioning port.
 if(config?.enabled!==true)return null;
 if(environment.RAILWAY_PROJECT_ID!==config.deployment?.projectId||environment.RAILWAY_ENVIRONMENT_ID!==config.deployment?.environmentId||!/^\d{1,5}$/.test(environment.PORT??'')||Number(environment.PORT)!==config.port)throw Error('Private deployment metadata mismatch');
 return startHostedProductReadWeb({config,ports,startCoreHostedProductReads,createHcHostedSessionOwner,signals});
}
