# HC shared tool authentication v1 — operational consumer contract

One actual identity/session authority: HC Secure, existing Timeclock PIN and shared Orders limiter. Canonical origin https://timcorp-projects.com, base /HobbyCorner. Browser never sees device/session bearer, PIN verifier credential or service secret. Existing actual login/status/logout paths remain unchanged. No new identity provider, separate tool PIN, role inference or provider credential.

## Browser: reuse this module, not per-tool login
Use exact `shared-web/tool-session-client.mjs` from this release. Example (Product Manager):
```js
import {createSharedToolSession} from './tool-session-client.mjs';
const client=createSharedToolSession({tool:'products',basePath:'/HobbyCorner'});
client.onSessionInvalidated(()=>clearPrivateDataAndDisableActions());
if(await client.check()) {
  // The server still authorizes every protected request and its projection.
  // Only call a separately released Core route; no fictional fallback.
  const response=await client.get('/api/hc/v1/products/P?variantId=');
}
```
Mount only after current signed-in/assigned status. One initial check, coalesce simultaneous checks; no per-action status preflight, no one-second polling. `schedule()` optional visible-screen currentness checks at >=30 seconds, pauses when hidden, checks on visible/BFCache restoration; clear data on invalidation, on pagehide and on expiry, instantiate a fresh client on restored page. Do not store identity, grants or session in localStorage/sessionStorage, cookies or extension storage. Server state is authoritative; browser is presentation only. A local idle deadline is conservative; fresh authoritative status updates it. `getStatus()`: CHECKING, READY, TOOL_DENIED, DEVICE_DENIED, SESSION_REQUIRED, UNAVAILABLE; no raw employee identity. No automatic retry or separate PIN. `get` remains read-only and literal relative API path. Existing mutation interfaces retain their own explicit approved request/CSRF/idempotency contracts, never treat this browser client as a writer.

Tool IDs are exact navigation IDs only, not newly approved grants or operation aliases: products, scanner, count, orders, preorders, receiving, gw-preorders, ordering, rewards, split, downloads, timeclock, schedule, pto, pay-history, admin, employees, permissions, attendance, payroll, settings, system. See exported sharedToolPaths for route map. Count retains existing count permission ID rather than portal inventory display ID. Avery/labels remains no separate PIN; protected product data still needs approved server scope. Chrome launcher opens canonical website; extension must not extract cookies or receive raw bearer, and native overlay operations retain their separately reviewed bridge. Unmounted routes remain unavailable. Existing disconnected shells preserve business-disabled state.

## Server: one owner-local session integration
Security owns the exact current owner composition, `hcOwnerLocalPinSession.mjs` and `hcSharedToolReadGuard.mjs`. Static owner-reviewed route registration only after authenticated gateway/transport admits exact request, real device, original nonce, body/path and deadline. `createReadConsumer(routes)` composes generic read-only routes with exact tool/operation, input decoder, owner resource/field grant, bounded read, projection and disclosure/currentness fence. No raw or generic public endpoint. `createDomainConsumer(routes)` exposes a request-bound opaque session facade to existing `createHcInstoreProductAuthority` / `bindHcSharedWriterAuthority` adapters. One initial lease per request, no cross-request authorization cache; currentness checks remain at actual effect/disclosure boundaries, including existing Timeclock checks. Local opaque binding is not a transport credential. Existing Core exact source/target/field policies, writer effects, assurance/approval/audit/idempotency/readback and operation-specific gates remain mandatory. A tool membership is not operation authority. All unregistered/unreleased routes deny; no generic proxy or positive decision returned to browser.

## Current rollout scope and gates
Auth-only banner decorates 11 currently mounted data-free shells; identical common script, exact pinned CSP permits only canonical session-status endpoint, no business API. Public labels and six assets unchanged. Existing source owner blobs retained. Timcorp must accept exact old and new complete digest/CSP pairs before Web rollout; no extra upstream readiness checks. Actual Wedge PIN/persistence already accepted; no new live grants. Authentication-only display can report signed in but unassigned even before policy publication. Existing actual session policy publication requires authorized control-plane/custodian, exact current employee/permission revision and explicit grants; do not re-run commissioning, modify runtime DB grants or infer operations from role titles. Actual business API requires separately approved static route, domain source/transport and narrow policy; test PM exact read first; never mount arbitrary dispatch. No PR139 activation or production writer change.

Performance target: one browser status exchange on page open, none for public assets, no separate status request per API call. Actual operation authorization inside owner request; benchmark live protected path, not synthetic latency alone.
