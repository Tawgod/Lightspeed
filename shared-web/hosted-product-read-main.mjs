// Operational process entrypoint. The reviewed static adapter module is a
// required BUILD input, not an environment-selected module or fixture fallback.
// No secrets are logged, no runtime Git checkout, no startup DDL.
import {launchHostedProductReadProcess} from './hosted-product-read-process.mjs';
import {createReviewedPrivateRuntime} from './private-host-config/ports.mjs';
try{
 if(process.env.HC_PRIVATE_PRODUCT_READ_ENABLED!=='true')throw Error('disabled');
 // Factory constructs callbacks only. Owner connections are opened by the
 // existing commissioned lifecycle after independent admission.
 const {config,ports}=await createReviewedPrivateRuntime({environment:process.env});
 const runtime=await launchHostedProductReadProcess({config,ports});
 if(!runtime)throw Error('unavailable');
 console.log('HC_PRIVATE_PRODUCT_READ_READY');
}catch{
 // Deliberately exclude error detail: upstream exceptions may contain
 // database connection strings, provider URLs or credentials.
 console.error('HC_PRIVATE_PRODUCT_READ_UNAVAILABLE');
 process.exitCode=1;
}
