#!/usr/bin/env bash
# Export only reviewed committed runtime sources. No fixture or credential fallback.
set -euo pipefail
umask 077
[ "$#" = 3 ] || { echo 'usage: prepare-gateway-pin-runtime.sh WEB_COMMIT APPROVED_PORTS_BLOB OUTPUT_DIR'; exit 2; }
web="$1"; ports="$2"; out="$3"; security=e161d341448ddc87b35e50c8cf1099029111d030
[[ "$web" =~ ^[a-f0-9]{40}$ && "$ports" =~ ^[a-f0-9]{40}$ && ! -e "$out" ]] || exit 2
[[ "$(git rev-parse HEAD)" = "$web" && "$(git -C .security-source rev-parse HEAD)" = "$security" ]] || { echo 'Exact owner revisions required'; exit 2; }
cfg=shared-web/private-pin-config
if ! git cat-file -e "$web:$cfg/ports.mjs" 2>/dev/null; then echo 'Approved existing PIN authority adapter absent; no operational image built'; exit 3; fi
[[ "$(git rev-parse "$web:$cfg/ports.mjs")" = "$ports" ]] || { echo 'Reviewed authority blob mismatch'; exit 3; }
for f in package.json package-lock.json; do git cat-file -e "$web:$cfg/$f" || { echo 'Reviewed dependency lock absent'; exit 3; }; done
tmp="$(mktemp -d "${out}.tmp.XXXXXXXX")"; trap 'rm -rf -- "$tmp"' EXIT
mkdir -p "$tmp/runtime/.security-source"
git archive "$web" services/publicBasePath.js shared-web/portal.mjs shared-web/fixture-mount.mjs shared-web/interactive-mount.mjs shared-web/dashboard-presentation.mjs shared-web/route-directory.mjs shared-web/commissioning-dashboard.mjs shared-web/gateway-pin-browser.mjs shared-web/gateway-pin-runtime.mjs shared-web/gateway-pin-main.mjs shared-web/public-mounts.mjs shared-web/public-mount-assets "$cfg/ports.mjs" "$cfg/package.json" "$cfg/package-lock.json" | tar -x -C "$tmp/runtime"
git -C .security-source archive "$security" services/security | tar -x -C "$tmp/runtime/.security-source"
mv "$tmp/runtime/$cfg/package.json" "$tmp/runtime/package.json"
mv "$tmp/runtime/$cfg/package-lock.json" "$tmp/runtime/package-lock.json"
git show "$web:shared-web/Dockerfile.gateway-pin" > "$tmp/Dockerfile"
printf 'web=%s\nsecurity=%s\nauthority_blob=%s\n' "$web" "$security" "$ports" > "$tmp/SOURCE-REVISIONS"
(cd "$tmp" && find runtime -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum > SHA256SUMS)
mv "$tmp" "$out"; trap - EXIT
echo 'Reviewed PIN runtime context prepared; acceptance required before enablement'
