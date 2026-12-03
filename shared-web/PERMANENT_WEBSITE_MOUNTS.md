# Permanent Hobby Corner application — mount contract

Owner-authorized actual website: https://timcorp-projects.com/HobbyCorner/. Existing Tools Web service 944b2fe6-0966-463c-8de7-765a4191d264 remains the application host. Its Railway-generated hostname is an upstream transport endpoint, not a second application or advertised preview. Keep server-to-server Core, Security, Timeclock and Orders connections on their approved internal/scoped interfaces; never substitute the website URL for a service origin.

## Current public interface

| Method | Path | State |
|---|---|---|
| GET/HEAD | /HobbyCorner/ | Dashboard |
| GET/HEAD | /HobbyCorner/employee/ | Employee Home |
| GET/HEAD | /HobbyCorner/portal-assets/portal.css | Shared stylesheet |
| GET/HEAD | /HobbyCorner or /HobbyCorner/employee | Same-origin trailing-slash redirect |
| GET/HEAD | /healthz | Railway upstream liveness only; not public gateway route |
| GET/HEAD | /readyz | Business readiness unavailable (503) |

No credentials, session cookies, query strings, raw business data or unsafe methods admitted. Gateway keeps fixed upstream and strips inbound credentials; public contract must remain compatible across routine website updates. HTML links and assets are prefix-relative; canonical metadata points only to the permanent HTTPS website. Production host startup rejects alternate prefix, existing disabled product-read flag mandatory. Root support is local development/test only.

## Reserved tool paths (not admission)

The single source of route allocation is `shared-web/portal.mjs` exported routes; `route-directory.mjs` supplies intendedOrigin/intendedBase. All 25 canonical paths are tested. Employee Home/timeclock/schedule/PTO/pay-history, tools/product-manager, product-scanner, inventory-counting, special-orders, preorders, gw-preorders, receiving, ordering, labels, rewards, split-recall, admin and downloads remain owned by their respective feature teams. Only dashboard and Employee Home are served now; reserved tool requests deny 503 and writes 405. Do not confuse route allocation with authorized access.

Existing fixture shared client keys products/scanner/count are not production grants. Each owner supplies exact source revision, mount assets, methods/routes, current Security tool key/operation scopes, data owner, failure/withdrawal and rollback. Core/Security must approve additional tool registry entries before Web mounts. No per-tool public service or independent PIN. For the gateway, request only reviewed explicit routes with method/body/MIME/size limits, stable origin, server-side current admission, CSRF/secure cookie namespace, independent revocation/denial and tested transport. Do not forward raw PIN or tokens via the current public adapter. Use existing Timeclock assigned PIN and durable existing gateway limiter as Security-approved, no vendor dependency.

Reference Timcorp gateway docs/HOBBY_CORNER_GATEWAY_AUTH_ROUTING_CONTRACT.md. Keep actual public website accessible throughout protected integration. Test changes before routine live deploy; no separate preview required. Rollback to exact last working dashboard revision; do not transfer DNS, affect unrelated services, or relax security. PR139 HOLD and Bot/DB/credential/transaction boundaries unchanged. Local fictional package alpha.2 and historical isolated tests remain for development only.
