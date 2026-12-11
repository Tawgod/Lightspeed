import assert from 'node:assert/strict';
import test from 'node:test';
import {createProductEditStagingPool, verifyProductEditStagingPool} from '../services/lightspeed/productEditStagingPool.mjs';

test('requires both a fixed Railway private host and a runtime credential', async () => {
    const password = 'abcdef12'.repeat(8);
    assert.equal(createProductEditStagingPool({}), null);
    for (const hostname of ['public.example.org', 'hc-product-edit-postgres.railway.internal.example.org', 'another.railway.internal']) {
        assert.throws(() => createProductEditStagingPool({
            HC_PRODUCT_EDIT_DB_HOST: hostname, HC_PRODUCT_EDIT_DB_PASSWORD: password
        }), /CONFIGURATION_INVALID/);
    }
    const pool = createProductEditStagingPool({
        HC_PRODUCT_EDIT_DB_HOST: 'hc-product-edit-postgres.railway.internal',
        HC_PRODUCT_EDIT_DB_PASSWORD: password
    });
    assert.equal(pool.options.database, 'hc_product_edit');
    assert.equal(pool.options.user, 'hc_product_edit_app');
    await pool.end();
});

test('requires an affirmative permission check', async () => {
    await verifyProductEditStagingPool({query: async (sql, values) => {
        assert.match(sql, /NOT has_table_privilege.*DELETE/);
        assert.deepEqual(values, ['hc_product_edit', 'hc_product_edit_app']);
        return {rows: [{ready: true}]};
    }});
    await assert.rejects(verifyProductEditStagingPool({query: async () => ({rows: [{ready: false}]})}), /NOT_READY/);
});
