# December 8 — HC-TOOL-AUTH/1 actual session release (controlling)

The permanent Product Manager route is now live at https://timcorp-projects.com/HobbyCorner/tools/product-manager/ as the original data-free shell plus Shared Web's actual session banner. [Release confirmation](https://github.com/Tawgod/Hobby-Corner/issues/6#issuecomment-7518772748): Web exact 086111b85f276de86ce79479cd42b0e3ebed0e65 / Railway ff1a62f7, gateway 5de96ecc931dd0a5aca87c4d3ecd9b19171d070c / 034a8373, strict live 46/46 each origin. General PIN commissioning CLOSED. No additional login, no duplicate credential store. The initial policy was intentionally empty; actual product.read HTTP remains 503. Prior descriptions below of pending employee authentication are historical, not current blockers.

## Deployable consumer module

Use `authenticated-mount.mjs` export `mountAuthenticatedProductManager({root,status,createSharedToolSession,release,windowRef?,buildLabelPrintRequest?,renderLabelPdf?})`. This is the actual protected workspace, not another disconnected shell. Shared Web injects its **exact existing** `shared-web/tool-session-client.mjs` factory from 086111b8 (blob 4eccdd491789e1951011aab9d8279db4e4cf100d), not a copied implementation. Call once per exclusive root, with a distinct status element. Replace the existing auth-only banner controller rather than running both; keep shared sign-in/dashboard link. Do not mount from the public disconnected bundle on a failed login or product read. The configured release is an owner-reviewed deployment capability, not a browser permission claim or input from the URL.

- First actual test: `release:{mode:'bounded',target:{productId,variantId}}` from the independently reviewed Core/Catalog target (literal nullable variant ID). No renderer callbacks, lookup or writes. One explicit button requests only the exact reviewed pair. Source/grant/field projection checked server-side independently. Do not use a made-up target or infer a grant.
- Full workspace: `release:{mode:'full',operations:[...all ten read operations below...]}` ONLY after all ten have matching owner release/transport, current authority and field coverage. Existing product staging, labels if approved callbacks supplied, and layout behavior preserved; no actual write. A partial set is rejected; the bounded mode stays usable independently.
- One GET /HobbyCorner/private/session on opening or BFCache restore. No per-action status precheck, no automatic polling, no PIN in tool, no token storage. Shared client expiry timer/denials clear private workspace. Pagehide invalidates and clears; restored page uses fresh client. Do not attach another independent status component. If API 401/403/503, no retry or redirect loop; status explains shared session or protected product access ended.
- Use current host routes and immutable exact asset allowlist/CSP; coordinate Web and Timcorp reviewed manifest for this successor. Existing six owner modules plus authenticated-mount.mjs and exact shared client. No wildcard proxy, arbitrary module serving, raw cookie forwarding or broad CSP. Do not deploy just a client against an unavailable route.

## Exact browser requests (same origin, GET only)

The released client prefixes all relative /api/hc/v1 paths with /HobbyCorner/tools/product-manager. There is **no** unscoped public /HobbyCorner/api/hc/v1 alias. Internal Core service traffic stays on owner-approved service interface, not website.

| Browser path suffix after /HobbyCorner/tools/product-manager | Core operation | Release |
|---|---|---|
| /api/hc/v1/products/{productId}?variantId={literal-or-empty} | product.read (Security catalog.product.read) | first bounded read pending |
| /api/hc/v1/catalog/lookup?value={literal}&kind={namespace} | catalog.lookup | full read release pending |
| /api/hc/v1/catalog/search?q={name}&limit=100 | catalog.name | pending |
| /api/hc/v1/catalog/selection?productId={id}&variantId={literal-or-empty} | catalog.selection | pending |
| /api/hc/v1/categories | catalog.categories | pending |
| /api/hc/v1/brands | catalog.brands | pending |
| /api/hc/v1/tags | catalog.tags | pending |
| /api/hc/v1/suppliers | catalog.suppliers | pending |
| /api/hc/v1/catalog/custom-fields | catalog.customFields | pending |
| /api/hc/v1/products/{id}/custom-fields?variantId={literal-or-empty} | catalog.productCustomFields | pending |

Core operation names are not automatically Security grant names; each mapping is owner-reviewed. Same verified hc.alpha.read/1 envelope and field validation below. No broad search release inferred from a single successful GET.

## Server-side handoff (Core/Security/Web)

Reuse existing canonical lightspeed-api and exact Core f8bbb9656d021415b1fdae1b2959b754d74e80de candidate; `services/lightspeed/coreFirstProductReadPorts.mjs` createCoreCanonicalFirstProductReadPorts plus Catalog target-only proof and existing createHcInstoreProductAuthority. Owner-only connection reference, tenant/location/source/revision, canonical pair/provider mapping, allowed field set and expiration must come from independently approved real source. Core candidate has no released actual cross-project port or gateway route yet. Security PR152 exact 573c2b97 owner-local createDomainConsumer routes [{id,tool:'products',run}] and bindHcToolDomainSession provide same-request opaque {session,request,token,resolveTool,input}. This capability is local and not a transport credential; compose the actual Core authority with it in the reviewed owner runtime and use an independently authenticated scoped service boundary. Do not try to serialize it, export the owner token, or bind a generic remote relay. Core owns adaptation of its startup-bound read factory to request-local authority; do not reconstruct a vendor client per browser operation or use test-only launcher as live service.

Required first gate: Security current approved employee policy revision explicitly includes products and catalog.product.read for the actual target/source/fields; no global grants or permission inference from login. Core publishes exact actual canonical read service boundary and review, then Web/Gateway register the literal GET path and current request-bound authority; actual data and negative denial readback from admitted device. User's existing PIN and device are accepted; no repeat commissioning. No deployment/operation grant requested merely to show shell.

Writer: `staged-writer.mjs` new server-only `createProductManagerDomainStagedWriter({session,request,token,resolveTool,buildAuthorizedInvoker})` consumes exact Security domain callback binding (frozen opaque token passed unchanged) and existing Core authorizedCatalogWriter factory composed with same session/resolver. Accepts only already durable requestId/batchId/originalRequestId, one valid invocation per request, no raw bearer, browser authority, payload, approval fabrication, replay or retries. Core still owns current write grant, M8/M12 original, audit/idempotency, readback and restoration. Prior string-token and legacy adapters remain for previous compatible composition, not used by new shared binding. No actual write ingress or stage/receipt endpoints released; do not invent them. Avery callback remains separately approved, no new PIN.

## Testing and rollout

In a reviewed disposable checkout with exact Web 086111b8 at repository-root .web-source, run `node --test product-manager/operational/authenticated-mount.test.mjs product-manager/operational/staged-writer.test.mjs`. Existing suite and browser tests retained. Seven browser-consumer contract groups passed using exact upstream module and adapted DOM/timer/URL/assert shims (not native browser or actual provider); nine writer adapter groups passed with test doubles (not actual shared writer or ledger). Full workflow one session + lookup + selection + detail (4 total), stage no request. No automatic polling. Actual release owner must run native/reciprocal test, exact protected Web/Gateway composition, no-device/session/tool/target/field/withdrawal denial, real admitted target read and independent readback. Then actual full lookup and reversible selected edits with separate released writer. Keep public dashboard/auth-only shell working until real route enabled; rollback protected registration and exact mount to current Web ff1a62f7/gateway 034a8373 baseline, no data changes from client.

---

# Product Manager — permanent website connection map (December 3)

## Data-free shell release

Authoritative website https://timcorp-projects.com/HobbyCorner/ ; intended direct tool entry https://timcorp-projects.com/HobbyCorner/tools/product-manager/ . Existing route ID products, Store tools. Use the existing Hobby Corner Tools shared Web host. No separate permanent application service or PM database. The Railway upstream is internal deployment infrastructure, not the user-facing URL.

**Disconnected shell:** `Product_Manager_Shell.html` is a self-contained HTML file, generated from the same actual page body, CSS, view, workspace and mount modules used for protected PM. Open locally without a server, or Shared Web may serve this exact data-free file at the allocated route with no-store, nosniff, referrer-policy no-referrer and frame-ancestors none. Its CSP hash authorizes only the reviewed inline script and style; connect-src none, image-src none, form-action none. Do not serve the repository directory, fixtures, credentials or source maps. If the shared gateway adds a CSP header, preserve compatible hash directives (an additional script-src self-only header blocks this inline script). No network calls, fake products, demo roles, login, permission, cookies, persistence or API fallback. Empty table and product sections, layout profiles, visibility, reorder, width and filter controls are functional; product-dependent actions disabled. Use the modular alternative `mountProductManagerShell({root})` in an exclusive Shared Web page root and serve only the existing six owner assets. The explicit shell rejects all connection arguments and cannot coexist with the protected mount on the same root. Do not choose shell on failed login/read; switch only as a deliberate deployment/configuration decision. No PIN input here. No sample rows. Local changes are volatile.

Rebuild (Node 22, no dependencies): `node product-manager/operational/build-shell.mjs product-manager/operational/Product_Manager_Shell.html`. Test `node --test product-manager/operational/shell.test.mjs product-manager/operational/shell-build.test.mjs product-manager/operational/mount.test.mjs`. For local visual acceptance, open the standalone HTML. Actual website hosting and browser acceptance are Shared Web/gateway responsibilities; the permanent website directive allows routine data-free presentation deployment, NOT protected service activation.

## Attach real services — no second implementation

After authorized employee/device/session and tool admission, dispose the shell and explicitly call `mountProductManager({root,get,onSessionInvalidated,reviewedReadTarget?,buildLabelPrintRequest?,renderLabelPdf?})`. Existing host owns cookies, CSRF, device admission and reauthorization. No credentials, service tokens, direct vendor transport or public DB proxy in browser. Shared Web basePath /HobbyCorner; existing internal Railway service connections remain internal. PM passes base-relative paths below through the host-supplied protected GET port. Never concatenate a preview or arbitrary URL. Do not treat successful PIN login as writer authority. No automatic transition from shell on failed operation.

| HTTP method and path (relative to /HobbyCorner) | Required owner / purpose | State |
| --- | --- | --- |
| GET /private/session | Security/Web current session and tool admission; shared browser client | Existing candidate, live commissioning pending |
| POST /private/session/login | Security/Web existing Discord-assigned four-digit PIN only, gateway limiter, canonical Timeclock verify/authorize, approved device; exact current PIN-only body/CSRF/response owner release required | Pending, no employee picker/new PIN or PM login |
| POST /private/session/logout | Security/Web shared logout; existing X-HC-Action header; invalidation/removal | Candidate, operational release pending |
| GET /api/hc/v1/products/{productId}?variantId={literal-or-empty} | Core/Catalog exact product/nullable variant and source/field proof | Candidate first bounded product.read, actual access pending |
| GET /api/hc/v1/catalog/lookup?value={literal}&kind={namespace} | Core/Catalog exact typed match, no auto-selection of ambiguity | Candidate, separate admission |
| GET /api/hc/v1/catalog/search?q={name}&limit=100 | Core/Catalog name candidate search | Candidate |
| GET /api/hc/v1/catalog/selection?productId={id}&variantId={literal-or-empty} | Core/Catalog explicitly verified candidate, same revision | Candidate |
| GET /api/hc/v1/categories, /brands, /tags, /suppliers | Core/Catalog exact current reference projections (each under /api/hc/v1) | Candidate |
| GET /api/hc/v1/catalog/custom-fields | Core/Catalog custom definitions | Candidate |
| GET /api/hc/v1/products/{id}/custom-fields?variantId={literal-or-empty} | Core/Catalog selected values | Candidate |
| NOT RELEASED: individual/bulk/create/reconcile/restore HTTP mutation ingress | Core/Security/Web must publish reviewed method/path, CSRF and durable stage/approval/readback/restore contract | Do not invent or enable |
| NOT RELEASED: PDF renderer HTTP transport | Avery/Web existing canonical adapter Templates/label-print-request.mjs and approved renderer, exact path/body/response from owner | No new print engine |

Read response port `{status,body}`; HTTP 200 body `{version:'hc.alpha.read/1',readOnly:true,revision,complete,observedAt,data}`, ISO observation time, exact productId/variantId, exact string identifiers, decimal money with currency/basis, missing vs unknown vs empty vs zero; deny 401/403/503 and malformed/stale projection, no fallback. Explicit reviewedReadTarget optionally enables one read only without requiring full lookup/name/selection. Full workspace retains search, ambiguity, typed codes, detail/ref fields, layout, inline/popup staging, multi-identifier review, bulk retail/wholesale preview, creation preview and label queue. Live write permission/effects not released: shared standalone create/name/SKU/retail candidate only; cost, description, categories, supplier/brand/tags/custom values, identifiers, variants, images, dimensions/reorder require explicit shared capabilities. No claim of completed full editing or storage. Existing server-only staged-writer.mjs wraps Core authorized staged execute/reconcile/bulk/restore and original stage; no browser endpoint or grant. Persistent audit/originals/idempotency/receipt/recovery stay shared. Avery preserves current price and quantity, exact leading zeros and position; approved host renderer must return bounded PDF, physical acceptance separate.

Configuration: no PM environment variable, vendor token or storage. Web owns PORT, HC_PUBLIC_BASE_PATH=/HobbyCorner, HC_PRIVATE_PRODUCT_READ_ENABLED (disabled for disconnected shell), actual reviewed ports/locked build, permanent-origin ingress. Security/Timeclock owner credentials stay on existing services. Health /healthz dashboard-only; /readyz and actual PIN/product GET independently required for operational readiness. Website smoke: shell 200, zero product rows, no requests beyond document, no cookie, search/save/print disabled, layout controls active; actual protected routes remain denied. Rollback: restore prior exact Web/gateway presentation deployment or disable just shell route; no records changed. Core/HC Secure/Timeclock and Discord Bot untouched; PR139 HOLD.

