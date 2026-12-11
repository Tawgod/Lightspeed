import {createProductEditStagingPool, verifyProductEditStagingPool} from './productEditStagingPool.mjs';

let pool;
try {
    if (process.env.RAILWAY_PROJECT_ID !== 'bb6eb74e-5990-44d0-abb5-d65ed89e4154' ||
        process.env.RAILWAY_ENVIRONMENT_ID !== '64f32196-52c6-4f42-a299-406e181adde8') {
        throw Error('WRONG_TARGET');
    }
    pool = createProductEditStagingPool();
    if (!pool) throw Error('PRODUCT_EDIT_DB_CONFIGURATION_INVALID');
    await verifyProductEditStagingPool(pool);
    console.log('HC_PRODUCT_EDIT_TOOLS_DB_CONNECTION_VERIFIED');
} catch (error) {
    const allowed = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', '28P01', '42501']);
    console.error('HC_PRODUCT_EDIT_TOOLS_DB_CONNECTION_FAILED', allowed.has(error.code) ? error.code : 'UNAVAILABLE');
    process.exitCode = 1;
} finally {
    await pool?.end();
}
