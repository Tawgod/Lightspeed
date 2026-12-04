# December 4 — public presentation mounts (current)

Actual permanent website https://timcorp-projects.com/HobbyCorner/. Web live source d708c62fb3c9742c5cc69069682a393b3f3d0c57 deployment cbbf03b2-1027-4b71-be0c-bb412004eee2 SUCCESS; Timcorp PR10 merge 2e18790d2706c586b639ffd70db9ea96b49fd7e7 deployment2127c9a3-3fbd-4ee2-8789-a890896a3efe SUCCESS. Owner-reviewed 12 data-free page mounts + six exact assets; owner blob pins and response generation in public-mounts.mjs, literal response MIME/CSP/SHA256 policy in public-mount-policy.json. No fictional business data or live records. Web native5/5/Docker pass run47386544645, gateway3/3 live upstream/manifest +9/9 regression run47387070551, Web reciprocal PIN regression run47386544750 SUCCESS (synthetic), live post-deploy smoke run47387401776. Existing gateway and Web host, no competing site or auth.

**Public navigation pages** (GET/HEAD only): downloads/, tools/product-manager/, tools/inventory-counting/, tools/product-scanner/, tools/labels/, tools/special-orders/, tools/preorders/, tools/gw-preorders/, tools/receiving/, tools/split-recall/, tools/rewards/, admin/settings/. The manifest is the exact allowlist, not a wildcard. Dashboard links available; Employee Home retains employee services and Downloads. All operations remain disconnected; public pages are deliberate presentation deployments, never a fallback on protected authorization denial.

**Downloads:** exact owner fragment at681e4c99, empty release table, installation and rollback help, no actual packages. Chrome owner must provide approved versioned immutable package, checksum, source/loaded-extension acceptance and exact delivery manifest. Shared Security/Web authorize protected package metadata and byte delivery (including reviewed Range behavior); no public archives or guessed paths. Chrome launchers may use actual verified public tool presentation routes, but must label connections unavailable and keep native Register actions separately gated. No additional host permissions by default.

**Next mounts:** remaining reserved paths from portal.mjs: timeclock/, employee/schedule/, employee/pto/, employee/pay-history/, tools/ordering/, admin/, admin/employees/, admin/permissions/, admin/timeclock/, admin/payroll/, admin/system-status/. Owners supply exact reviewed data-free assets (or separately authorized protected mount), route+methods, owner source revision/blob/hash, CSP, required supporting assets, browser tests and rollback. Discord member review remains proposed within existing admin, not a new standalone route. Protected tool data/operations use current Security session, precise tool/operation grants, reviewed Core/domain transport; no raw credential or wildcard proxy. New paths require Web and gateway exact manifest updates, routine presentation deployments under existing Owner authorization. No PR139/Bot/DB/production transaction change. Rollback only affected mounts or prior Web1f4b72a7/gateway PR10 revert, preserve PIN route denial and unrelated projects.

---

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
