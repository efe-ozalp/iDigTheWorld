#!/usr/bin/env bash
# Says whether there is a Cloudflare account to deploy to, and if not, what is
# still missing. Give it the parts of wrangler.jsonc that need real ids.
#
#   ready.sh STAGING PREVIEW
set -euo pipefail

missing=()
[ "${HAS_TOKEN:-}" = true ] || missing+=('the secret CLOUDFLARE_API_TOKEN')
[ "${HAS_ACCOUNT:-}" = true ] || missing+=('the secret CLOUDFLARE_ACCOUNT_ID')
for part in "$@"; do
  if grep -q "\"REPLACE_${part}_" wrangler.jsonc; then
    missing+=("the $(tr '[:upper:]' '[:lower:]' <<<"$part") database ids in wrangler.jsonc")
  fi
done

if [ ${#missing[@]} -eq 0 ]; then
  echo 'ready=true' >> "$GITHUB_OUTPUT"
  exit 0
fi
printf -v list '%s, ' "${missing[@]}"
echo "::notice title=Nothing was deployed::Still missing: ${list%, }. docs/SETUP.md explains each step."
echo 'ready=false' >> "$GITHUB_OUTPUT"
