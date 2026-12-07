#!/usr/bin/env bash
# Private local development distribution only; no operational owner ports or secrets.
set -euo pipefail
umask 077
rev="${1:?exact commit required}"
out="${2:?output directory required}"
[[ "$rev" =~ ^[a-f0-9]{40}$ && "$(git rev-parse HEAD)" = "$rev" && ! -e "$out" ]]
temp="$(mktemp -d)"
trap 'rm -rf -- "$temp"' EXIT
mkdir -p "$temp/package" "$temp/output"
git archive "$rev" services/publicBasePath.js \
 shared-web/portal.mjs shared-web/route-directory.mjs shared-web/dashboard-presentation.mjs \
 shared-web/interactive-mount.mjs shared-web/fixture-mount.mjs \
 shared-web/settings-entry.mjs shared-web/settings-layout.mjs shared-web/tool-preview-entry.mjs \
 shared-web/preview-entry.mjs shared-web/count-preview-entry.mjs \
 shared-web/tool-session-client.mjs shared-web/tool-session-client.test.mjs \
 shared-web/tool-development-package.mjs shared-web/tool-development-package.test.mjs \
 shared-web/pin-only-presentation.mjs shared-web/pin-only-presentation.test.mjs \
 shared-web/fixtures/admin-settings shared-web/fixtures/product-manager \
 shared-web/fixtures/unified-orders shared-web/fixtures/timeclock-v5 shared-web/fixtures/inventory-counting \
 | tar -x -C "$temp/package"
git show "$rev:shared-web/tool-development-package.json" > "$temp/package/package.json"
git show "$rev:shared-web/tool-development-package.md" > "$temp/package/README.md"
printf '%s\n' "$rev" > "$temp/package/SOURCE-REVISION"
(cd "$temp/package" && npm test && npm pack --ignore-scripts --offline --pack-destination "$temp/output")
tgz="$temp/output/hobby-corner-shared-web-0.1.0-alpha.3.tgz"
test -f "$tgz"
# Prove actual installation and public exports in an empty consumer workspace.
mkdir "$temp/consumer"
(cd "$temp/consumer" && printf '{"private":true,"type":"module"}\n' > package.json && npm install --offline --ignore-scripts --no-audit --no-fund "$tgz" && node --input-type=module -e "import {createToolDevelopmentServer} from '@hobby-corner/shared-web'; import {createSharedToolSession} from '@hobby-corner/shared-web/session'; import {createPinOnlyPresentation} from '@hobby-corner/shared-web/pin-only-presentation'; if(!createPinOnlyPresentation().presentation.paths.includes('/login.js'))throw Error('missing PIN shell export'); if(typeof createSharedToolSession!=='function')throw Error('missing session export'); const s=createToolDevelopmentServer({fixtureOnly:true}); await new Promise(r=>s.listen(0,'127.0.0.1',r)); try {const r=await fetch('http://127.0.0.1:'+s.address().port+'/HobbyCorner/portal-api/v1/routes'); if(!r.ok||(await r.json()).routes.filter(x=>x.state==='interactive-preview').length!==7)throw Error('installed mount mismatch');} finally{await new Promise(r=>s.close(r));}")
cp "$temp/package/SOURCE-REVISION" "$temp/output/"
(cd "$temp/output" && sha256sum *.tgz SOURCE-REVISION > SHA256SUMS && cat SHA256SUMS)
mkdir "$out"
cp "$temp/output/"* "$out/"
echo 'Verified private local tool package; not an operational deployment image'
