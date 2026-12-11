import pg from 'pg';

const database = 'hc_product_edit';
const user = 'hc_product_edit_app';

export function createProductEditStagingPool(environment = process.env) {
    const {HC_PRODUCT_EDIT_DB_HOST: host, HC_PRODUCT_EDIT_DB_PASSWORD: password} = environment;
    if (host === undefined && password === undefined) return null;
    if (!/^hc-product-edit-postgres\.railway\.internal$/.test(host ?? '') ||
        !/^[a-fA-F0-9]{64}$/.test(password ?? '')) {
        throw Error('PRODUCT_EDIT_DB_CONFIGURATION_INVALID');
    }
    return new pg.Pool({
        host, password, user, database, port: 5432, max: 4,
        connectionTimeoutMillis: 3000, statement_timeout: 4000,
        idleTimeoutMillis: 30000, application_name: 'hc-product-edit-staging'
    });
}

export async function verifyProductEditStagingPool(pool) {
    const result = await pool.query(`
        SELECT current_database() = $1 AND current_user = $2
          AND has_table_privilege('public.hc_product_edit_projects', 'SELECT')
          AND has_table_privilege('public.hc_product_edit_projects', 'INSERT')
          AND has_table_privilege('public.hc_product_edit_projects', 'UPDATE')
          AND NOT has_table_privilege('public.hc_product_edit_projects', 'DELETE') AS ready
    `, [database, user]);
    if (result.rows[0]?.ready !== true) throw Error('PRODUCT_EDIT_DB_NOT_READY');
}
