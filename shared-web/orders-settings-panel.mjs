import {readFileSync} from 'node:fs';

const events = [
    ['special-order.ready', 'Special order ready'],
    ['special-order.ready-review', 'Special order review'],
    ['special-order.pickup-reminder', 'Special order pickup reminder'],
    ['preorder.announcement', 'Preorder announcement'],
    ['preorder.ready', 'Preorder ready'],
    ['gw-preorder.announcement', 'GW preorder announcement'],
    ['gw-preorder.confirmation', 'GW preorder confirmation'],
    ['gw-preorder.auto-submit-failure', 'GW automatic submission failure'],
    ['gw-preorder.update', 'GW preorder update'],
    ['gw-preorder.staff-submitted', 'GW staff submission'],
    ['gw-preorder.submission-summary', 'GW submission summary'],
    ['receiving.ready', 'Receiving ready']
];

const settingsPanel = `<p id="hc-orders-test-banner" class="notice" role="status" hidden></p>
<section class="panel hc-orders-settings" data-panel="orderSettings" id="orderSettings" hidden>
<h2>Special Orders settings</h2>
<p id="hc-orders-mode-status" role="status">Sign in to check notification settings.</p>
<details>
<summary>Discord notification preview</summary>
<p>Preview a test destination. These entries stay on this page and are cleared on sign-out.</p>
<form id="hc-orders-settings-form" autocomplete="off"><fieldset disabled>
<legend>Discord test destination</legend>
<div class="toolbar"><label class="field">Notification event<select name="event">${events.map(([key,label])=>`<option value="${key}">${label}</option>`).join('')}</select></label>
<label class="field">Server ID<input name="guildId" inputmode="numeric" maxlength="20" required></label>
<label class="field">Channel ID<input name="channelId" inputmode="numeric" maxlength="20" required></label>
<label class="field">User ID (optional)<input name="userId" inputmode="numeric" maxlength="20"></label>
<label class="field">Role ID (optional)<input name="roleId" inputmode="numeric" maxlength="20"></label></div>
<button type="submit">Preview test notification</button><button type="reset" class="secondary">Clear preview</button>
</fieldset></form>
<output id="hc-orders-preview" aria-live="polite"></output>
</details>
<p>Aging thresholds and saved notification routes require the shared settings service.</p>
</section>`;

export function mountOrdersSettings(html) {
    const button = '<button type="button" data-tab="orderAging" aria-pressed="false">Aging review</button>';
    const firstPanel = '<section class="panel" data-panel="orderList"';
    if (html.split(button).length !== 2 || html.split(firstPanel).length !== 2) throw Error('ORDERS_SETTINGS_SEAM_CHANGED');
    return html.replace(button, button + '<button type="button" data-tab="orderSettings" aria-pressed="false">Settings</button>')
        .replace(firstPanel, settingsPanel + firstPanel);
}

export function moveOrdersSettingsOutOfAdmin(html) {
    const start = html.indexOf('<section><h2>Special Orders settings</h2>');
    const end = html.indexOf('</section>',start) + '</section>'.length;
    if (start < 0 || end <= start) throw Error('ADMIN_ORDERS_SETTINGS_SEAM_CHANGED');
    const link = '<p><a href="/HobbyCorner/tools/special-orders/#orderSettings">Open Special Orders settings</a></p>';
    return (html.slice(0,start) + link + html.slice(end))
        .replace('<option value="unified-orders">Unified Orders / Preorders / Receiving</option>','')
        .replace(/<option>(?:special-order|preorder|gw-preorder|receiving)\.[a-z-]+<\/option>/g,'');
}

function connectOrdersSettings(resolveNotificationPreview, ordersNotificationMode) {
    const form = document.getElementById('hc-orders-settings-form');
    const output = document.getElementById('hc-orders-preview');
    const status = document.getElementById('hc-orders-mode-status');
    const banner = document.getElementById('hc-orders-test-banner');
    const tab = document.querySelector('[data-tab="orderSettings"]');
    let epoch = 0, liveTestMode = false;
    function showMode(preview = false) {
        banner.textContent = liveTestMode ? 'Test mode · Special Orders notifications' : 'Test preview · No notifications sent';
        banner.hidden = !liveTestMode && !preview;
    }
    function reset() {
        epoch++;
        form.reset();
        form.querySelector('fieldset').disabled = true;
        output.textContent = '';
        status.textContent = 'Sign in to check notification settings.';
        liveTestMode = false;
        showMode();
    }
    function openSettingsLink() {
        if (location.hash === '#orderSettings') tab.click();
    }
    addEventListener('hashchange',openSettingsLink);
    queueMicrotask(openSettingsLink);
    form.addEventListener('reset',()=>{output.textContent = '';showMode()});
    form.addEventListener('input',()=>{output.textContent = '';showMode()});
    form.addEventListener('keydown',event=>{
        if (event.key === 'Enter' && !event.isComposing && event.target.tagName === 'INPUT') {
            event.preventDefault();
            form.requestSubmit();
        }
    });
    form.addEventListener('submit',event=>{
        event.preventDefault();
        if (form.querySelector('fieldset').disabled) return;
        const fields = new FormData(form);
        const destination = Object.fromEntries(['guildId','channelId','userId','roleId'].map(key=>[key,fields.get(key)?.trim() || null]));
        const revision = 'browser-preview';
        const preview = resolveNotificationPreview({
            snapshot:{revision,mode:'test',testDefaults:destination,toolOverrides:{},eventOverrides:{}},
            tool:'unified-orders',event:fields.get('event'),expectedRevision:revision
        });
        showMode(preview.status === 'PREVIEW_ONLY');
        output.textContent = preview.status === 'PREVIEW_ONLY'
            ? preview.payload.content + ' · Channel ' + preview.destination.channelId + ' · Preview only'
            : 'Enter valid Discord server and channel IDs. User and role IDs are optional.';
    });
    addEventListener('hc:tool-session-ready',event=>{
        const session = event.detail;
        if (session?.tool !== 'orders') return;
        reset();
        const request = epoch;
        session.onSessionInvalidated(()=>{if(request === epoch) reset()});
        if (request !== epoch) return;
        form.querySelector('fieldset').disabled = false;
        status.textContent = 'Saved notification settings are unavailable. You can preview a test destination.';
        if (typeof session.ordersSettings?.readMode !== 'function') return;
        Promise.resolve().then(()=>session.ordersSettings.readMode()).then(snapshot=>{
            if (request !== epoch) return;
            const current = ordersNotificationMode(snapshot ?? {});
            if (current.state !== 'CURRENT') return;
            liveTestMode = current.mode === 'test';
            showMode(Boolean(output.textContent && output.textContent.endsWith('Preview only')));
            status.textContent = current.mode === 'test' ? 'Notification test mode is active.' : 'Notification mode is normal.';
        }).catch(()=>{});
    });
    addEventListener('pagehide',reset);
}

export function ordersSettingsScript() {
    const read = path => readFileSync(new URL(path,import.meta.url),'utf8').replaceAll('export const ','const ').replaceAll('export function ','function ');
    return '\n(function(){\n' + read('./orders-notification-test-mode.mjs') +
        '\n' + read('./orders-notification-preview.mjs') + '\n(' + connectOrdersSettings.toString() +
        ')(resolveNotificationPreview,ordersNotificationMode);\n})();';
}
