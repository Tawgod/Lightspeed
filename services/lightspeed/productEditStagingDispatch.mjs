const toolOperations = Object.freeze({
    products: new Set(['list', 'open', 'stageCatalog', 'saveCatalogDrafts', 'invoiceAttention',
        'saveInvoiceReview', 'saveInvoiceResolution']),
    scanner: new Set(['list', 'open', 'stageInvoice', 'invoiceAttention'])
});

const keys = (value, expected) => value && Object.getPrototypeOf(value) === Object.prototype &&
    Object.keys(value).length === expected.length && expected.every(key => Object.hasOwn(value, key));

const inputs = Object.freeze({
    list: [],
    open: ['projectId'],
    stageCatalog: ['sourceKind', 'sourceRef'],
    stageInvoice: ['sourceRef'],
    saveCatalogDrafts: ['projectId', 'revision', 'drafts'],
    invoiceAttention: ['projectId'],
    saveInvoiceReview: ['projectId', 'revision', 'lineId', 'choices', 'manualFields'],
    saveInvoiceResolution: ['projectId', 'revision', 'lineId', 'evidenceRef']
});

// The protected host must resolve each request through the current employee
// session and tool assignment. Browser JSON is never treated as an actor.
export function createProductEditStagingDispatch({staging, resolveSession}) {
    if (!staging || typeof resolveSession !== 'function') throw Error('STAGING_PORTS_REQUIRED');
    return async (transportContext, command) => {
        if (!keys(command, ['operation', 'input']) ||
            !Object.hasOwn(inputs, command.operation) || !keys(command.input, inputs[command.operation])) {
            throw Error('INVALID_STAGING_COMMAND');
        }
        const context = await resolveSession(transportContext);
        if (!context || !Object.hasOwn(toolOperations, context.tool) ||
            !toolOperations[context.tool].has(command.operation)) throw Error('DENIED');

        const input = command.input;
        const {projectId, revision, ...change} = input;
        switch (command.operation) {
            case 'list': return staging.list(context);
            case 'open': return staging.open(context, projectId);
            case 'stageCatalog': return staging.stageCatalog(context, input);
            case 'stageInvoice': return staging.stageInvoice(context, input);
            case 'saveCatalogDrafts': return staging.saveCatalogDrafts(context, projectId, revision, input.drafts);
            case 'invoiceAttention': return staging.invoiceAttention(context, projectId);
            case 'saveInvoiceReview': return staging.saveInvoiceReview(context, projectId, revision, change);
            case 'saveInvoiceResolution': return staging.saveInvoiceResolution(context, projectId, revision, change);
        }
    };
}
