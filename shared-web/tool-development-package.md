# @hobby-corner/shared-web — alpha development package

One shared Web shell, route directory and browser-session consumer. The local package is fictional-only, not an actual private runtime, authentication authority, Core API or mutation gateway. Never insert real store records, employee PINs or credentials into the fixture host. Shared operational services must be independently commissioned.

## Start or consume

Node 22.16.0+. Download the exact private GitHub Actions shared-web-tool-package artifact from PR143, extract it, and use its tgz and SHA256SUMS. Verify the checksum. Install the local tarball in your tool workspace:

```sh
npm install --offline --ignore-scripts --no-audit --no-fund ./hobby-corner-shared-web-0.1.0-alpha.3.tgz
```

Or run from the reviewed repository checkout, with no dependency installation:
```sh
HC_WEB_FIXTURE_ONLY=1 node shared-web/tool-development-package.mjs
```
PowerShell: `$env:HC_WEB_FIXTURE_ONLY='1'; node shared-web/tool-development-package.mjs`.
Open http://127.0.0.1:8080/HobbyCorner/. Only localhost CLI binding. Root path is available with HC_PUBLIC_BASE_PATH empty. Existing accepted Timeclock, Settings, Product Manager, Orders, Receiving and Count mounts are retained. A new owner may replace its own mount or add an allocated pending route using the same descriptor.

```js
import {createToolDevelopmentServer} from '@hobby-corner/shared-web';
const server = createToolDevelopmentServer({
  fixtureOnly: true,
  basePath: '/HobbyCorner',
  ownerMounts: [] // exact routeId, owner, sourceRevision, mode, html, sha256, scriptHashes
});
server.listen(8080, '127.0.0.1');
```

Provide a reviewed fictional standalone HTML string and its exact UTF-8 SHA256 plus inline script base64 SHA256 values. The existing mount validator checks allocation, integrity and duplicate identities; sandbox restricts scripts, external assets, form submissions and network. Do not mount unknown/unreviewed HTML. Fixture route visibility is not a permission. No fake successful API or sign-in; live API requests fail closed.

## Protected tool browser interface

Import `createSharedToolSession` from `@hobby-corner/shared-web/session` in the owner module build or use the shared host's reviewed static asset. It consumes existing same-origin Security and Core routes only; server authorization remains mandatory. Tool IDs follow the exported sharedToolPaths map (products/scanner/count plus existing employee and tool routes), exact root or /HobbyCorner, GET only. Actual session responses use AUTHENTICATED with idleUntil/expiresAt; no per-action status preflight or stored credentials. schedule() is opt-in visible-screen revalidation no faster than 30 seconds. See SHARED_TOOL_AUTHENTICATION.md in the exact source revision for operational integration and deployment gates. Use `await client.check()` before mounting; pass `get: client.get` and `onSessionInvalidated: client.onSessionInvalidated` to owner UI; call `client.schedule()` for passive currentness, `client.invalidate()` on teardown and `client.logout()` for shared signout. No token exposure or direct vendor connection. Denials clear mounted state; late responses cannot redisplay data after invalidation. Do not use the client as an authorization check on the server. It does not make fictional preview API calls succeed. Further operations/tools require approved Core/Security interfaces, not a client-side allowlist extension.

## Shared PIN-only shell
The `@hobby-corner/shared-web/pin-only-presentation` export `createPinOnlyPresentation()` supplies the existing Core router's literal presentation and renderTool ports. It has been exercised with Security's isolated PIN-only fixture and actual loopback HTTPS/Chromium (ordinary, manager, restricted fictional employees). It mounts common employee picker, login, authorization-filtered dashboard and logout; only PM, Scanner, Count currently recognized by Core. Actual business operations unavailable. It is presentation, not an identity/session provider. Use Security's reviewed fixture for development and owner-approved actual adapters for deployment. Never expose fixture sign-in on a public URL.

## Operational deployment

Hobby Corner Tools shared host reservation 944b2fe6-0966-463c-8de7-765a4191d264. Existing lightspeed-api remains canonical server-side vendor service, HC Secure canonical Security, Timeclock employee identity. No credentials or databases in this package. The actual service requires approved remote owner ports, independent device/identity/operation admission and static locked build under CR-01–08. Do not deploy this local development artifact as the actual host or apply the shared staged patch. Preserve production and PR139 HOLD.
