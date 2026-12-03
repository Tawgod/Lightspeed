#!/usr/bin/env bash
# Build-time only: export exact reviewed committed sources, never live checkout
# content or .git, and never accept a fixture or missing reviewed adapter.
set -euo pipefail
umask 077
if [ "$#" != 3 ]; then echo "usage: bash shared-web/prepare-hosted-product-read.sh WEB_COMMIT APPROVED_PORTS_BLOB OUTPUT_DIR" >&2; exit 2; fi
web="$1"; ports="$2"; out="$3"
[[ "$web" =~ ^[a-f0-9]{40}$ && "$ports" =~ ^[a-f0-9]{40}$ ]] || { echo 'Exact reviewed revisions required' >&2; exit 2; }
[[ ! -e "$out" ]] || { echo 'Output must not exist' >&2; exit 2; }
core=ffc0e422ce1aae6071e038aaa78b400eeb246a8f
security=ca5af026895c954c14e01bec537829f4ca7c9aea
catalog=f5bdb315081c0f3a2689a398938a81ab75f5a097
pm=09e128ed4651c4a7415ce2490dea1d05adb8151f
check(){ [[ "$(git -C "$1" rev-parse HEAD)" = "$2" ]] || { echo "Pinned checkout mismatch: $1" >&2; exit 2; }; }
check . "$web"; check .core-source "$core"; check .security-source "$security"; check .catalog-source "$catalog"; check .pm-source "$pm"
# RM-02: both independent owner modules must have migrated their exact
# deployment guard before an operational context is emitted. This is only
# a build compatibility check, not evidence of owner admission.
project=bb6eb74e-5990-44d0-abb5-d65ed89e4154
environment=64f32196-52c6-4f42-a299-406e181adde8
for spec in ".core-source:$core:services/lightspeed/alphaHostedProductReads.mjs" ".security-source:$security:services/security/hcHostedBrowserSession.mjs"; do
  IFS=: read -r checkout revision module <<< "$spec"
  body="$(git -C "$checkout" show "$revision:$module")"
  if ! grep -Fq "$project" <<< "$body" || ! grep -Fq "$environment" <<< "$body"; then
    echo "RM-02 owner target compatibility pending: $module" >&2; exit 4
  fi
done
cfg=shared-web/private-host-config
# Config source is a reviewed commit-specific artifact, never generated
# from a template, local environment, credential value or test fixture.
if ! git cat-file -e "$web:$cfg/ports.mjs" 2>/dev/null; then echo 'Approved private owner adapter absent; no runtime package built' >&2; exit 3; fi
[[ "$(git rev-parse "$web:$cfg/ports.mjs")" = "$ports" ]] || { echo 'Approved adapter blob mismatch' >&2; exit 3; }
for p in package.json package-lock.json; do git cat-file -e "$web:$cfg/$p" || { echo 'Reviewed runtime dependency lock absent' >&2; exit 3; }; done
# Make package in an adjacent temporary directory; failed builds never publish.
temp="$(mktemp -d "${out}.tmp.XXXXXXXX")"
trap 'rm -rf -- "$temp"' EXIT
mkdir -p "$temp/runtime/.core-source" "$temp/runtime/.security-source" "$temp/runtime/.catalog-source" "$temp/runtime/.pm-source"
git archive "$web" shared-web/hosted-product-read-entry.mjs shared-web/hosted-product-read-process.mjs shared-web/hosted-product-read-main.mjs shared-web/hosted-product-read-presentation.mjs shared-web/tool-session-client.mjs "$cfg/ports.mjs" "$cfg/package.json" "$cfg/package-lock.json" | tar -x -C "$temp/runtime"
git -C .core-source archive "$core" package.json services/lightspeed routes/alphaSharedReads.js | tar -x -C "$temp/runtime/.core-source"
git -C .security-source archive "$security" services/security | tar -x -C "$temp/runtime/.security-source"
git -C .catalog-source archive "$catalog" package.json services/lightspeed | tar -x -C "$temp/runtime/.catalog-source"
git -C .pm-source archive "$pm" product-manager/operational/mount.mjs product-manager/operational/page-body.mjs product-manager/operational/page.css product-manager/operational/workspace.mjs product-manager/rehearsal/core-alpha-consumer.mjs product-manager/rehearsal/core-alpha-view.mjs | tar -x -C "$temp/runtime/.pm-source"
# Only a committed approved lock may supply runtime packages.
mv "$temp/runtime/$cfg/package.json" "$temp/runtime/package.json"
mv "$temp/runtime/$cfg/package-lock.json" "$temp/runtime/package-lock.json"
git show "$web:shared-web/Dockerfile.hosted-product-read" > "$temp/Dockerfile"
printf 'project=%s\nenvironment=%s\nweb=%s\ncore=%s\nsecurity=%s\ncatalog=%s\npm=%s\nports_blob=%s\n' "$project" "$environment" "$web" "$core" "$security" "$catalog" "$pm" "$ports" > "$temp/SOURCE-REVISIONS"
(cd "$temp" && find runtime -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum > SHA256SUMS)
mv "$temp" "$out"
trap - EXIT
echo 'Static runtime context prepared; image/deployment require separate verified acceptance'
