#!/bin/bash
# Guard: one version, written in VERSION and nowhere else.
# Fails when VERSION is missing or malformed, when the built artifact does not
# carry that version, or when a tag is passed and it disagrees with VERSION.
set -uo pipefail
cd "$(dirname "$0")/.."
fail(){ echo "VERSION MISMATCH: $*"; exit 1; }
[ -f VERSION ] || fail "no VERSION file at the repo root"
V=$(tr -d ' \n\r\t' < VERSION)
case "$V" in [0-9]*.[0-9]*.[0-9]*) ;; *) fail "VERSION is not x.y.z: '$V'" ;; esac
ART="${ARTIFACT:-dist/index.html}"
[ -f "$ART" ] || fail "no built artifact at $ART — run the build first"
grep -q "app-version: $V" "$ART" || fail "$ART does not carry version $V"
if [ "${1:-}" != "" ]; then
  T="${1#v}"
  [ "$T" = "$V" ] || fail "tag '$1' is not VERSION '$V'"
fi
echo "VERSION OK ($V)"
