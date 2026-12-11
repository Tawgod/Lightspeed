import assert from 'node:assert/strict';
import test from 'node:test';
import {createProductEditStagingDispatch} from '../services/lightspeed/productEditStagingDispatch.mjs';

test('dispatches scanner intake and Product Manager edits through a fresh shared session', async () => {
    const calls = [];
    const staging = {
        stageInvoice: (...args) => calls.push(args),
        saveInvoiceReview: (...args) => calls.push(args)
    };
    let currentTool = 'scanner';
    const dispatch = createProductEditStagingDispatch({
        staging,
        resolveSession: token => token === 'transport' && {tool: currentTool, employeeId: 'employee'}
    });
    const invoice = {operation: 'stageInvoice', input: {sourceRef: 'invoice'}};
    const review = {operation: 'saveInvoiceReview', input: {
        projectId: 'project', revision: 3, lineId: 'line', choices: [], manualFields: []
    }};
    await assert.rejects(dispatch('expired', invoice), /DENIED/);
    await assert.rejects(dispatch('transport', review), /DENIED/);
    await dispatch('transport', invoice);
    currentTool = 'products';
    await dispatch('transport', review);
    assert.deepEqual(calls, [
        [{tool: 'scanner', employeeId: 'employee'}, {sourceRef: 'invoice'}],
        [{tool: 'products', employeeId: 'employee'}, 'project', 3, {lineId: 'line', choices: [], manualFields: []}]
    ]);
    await assert.rejects(dispatch('transport', {...invoice, employeeId: 'spoof'}), /INVALID_STAGING_COMMAND/);
    await assert.rejects(dispatch('transport', {operation: 'markPending', input: {}}), /INVALID_STAGING_COMMAND/);
});
