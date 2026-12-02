#!/usr/bin/env bash
# Build-time only: export exact reviewed committed sources, never live checkout
# content or .git, and never accept a fixture or missing reviewed adapter.
set -euo pipefail
umask 077
if [ "$#" != 3 ]; then echo "usage: bash shared-web/prepare-hosted-product-read.sh WEB_COMMIT APPROVED_PORTS_BLOB OUTPUT_DIR" >&2; exit 2; fi
web="$1"; ports="$2"; out="$3"
[[ "$web" =~ ^[a-f0-9]{40}$ && "$ports" =~ ^[a-f0-9]{40}$ ]] || { echo 'Exact reviewed revisions required' >&2; exit 2; }
[[ ! -e "$out" ]] || { echo 'Output must not exist' >&2; exit 2; }
core=779c3cb5c9a0fb2c413b0068453086d408345961
security=fc68f28f05d163767957381432fe79677f60818e
catalog=f5bdb315081c0f3a2689a398938a81ab75f5a097
check(){ [[ "$(git -C "$1" rev-parse HEAD)" = "$2" ]] || { echo "Pinned checkout mismatch: $1" >&2; exit 2; }; }
check . "$web"; check .core-source "$core"; check .security-source "$security"; check .catalog-source "$catalog"
cfg=shared-web/private-host-config
# Config source is a reviewed commit-specific artifact, never generated
# from a template, local environment, credential value or test fixture.
if ! git cat-file -e "$web:$cfg/ports.mjs" 2>/dev/null; then echo 'Approved private owner adapter absent; no runtime package built' >&2; exit 3; fi
[[ "$(git rev-parse "$web:$cfg/ports.mjs")" = "$ports" ]] || { echo 'Approved adapter blob mismatch' >&2; exit 3; }
for p in package.json package-lock.json; do git cat-file -e "$web:$cfg/$p" || { echo 'Reviewed runtime dependency lock absent' >&2; exit 3; }; done
# Make package in an adjacent temporary directory; failed builds never publish.
temp="$(mktemp -d "${out}.tmp.XXXXXXXX")"
trap 'rm -rf -- "$temp"' EXIT
mkdir -p "$temp/runtime/.core-source" "$temp/runtime/.security-source" "$temp/runtime/.catalog-source"
git archive "$web" shared-web/hosted-product-read-entry.mjs shared-web/hosted-product-read-process.mjs shared-web/hosted-product-read-main.mjs "$cfg/ports.mjs" "$cfg/package.json" "$cfg/package-lock.json" | tar -x -C "$temp/runtime"
git -C .core-source archive "$core" package.json services/lightspeed routes/alphaSharedReads.js | tar -x -C "$temp/runtime/.core-source"
git -C .security-source archive "$security" services/security | tar -x -C "$temp/runtime/.security-source"
git -C .catalog-source archive "$catalog" package.json services/lightspeed | tar -x -C "$temp/runtime/.catalog-source"
# Only a committed approved lock may supply runtime packages.
mv "$temp/runtime/$cfg/package.json" "$temp/runtime/package.json"
mv "$temp/runtime/$cfg/package-lock.json" "$temp/runtime/package-lock.json"
git show "$web:shared-web/Dockerfile.hosted-product-read" > "$temp/Dockerfile"
printf 'web=%s\ncore=%s\nsecurity=%s\ncatalog=%s\nports_blob=%s\n' "$web" "$core" "$security" "$catalog" "$ports" > "$temp/SOURCE-REVISIONS"
(cd "$temp" && find runtime -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum > SHA256SUMS)
mv "$temp" "$out"
trap - EXIT
echo 'Static runtime context prepared; image/deployment require separate verified acceptance'
