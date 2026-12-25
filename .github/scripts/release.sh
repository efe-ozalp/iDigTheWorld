#!/usr/bin/env bash
# Builds one environment, updates its databases, deploys it, and checks that the
# new version is the one answering.
#
#   release.sh staging
set -euo pipefail

target="$1"
version="${GITHUB_SHA::12}"

CLOUDFLARE_ENV="$target" npm run build

# Before the new code, which may need them. Migrations only ever add, so the old
# code keeps working until it is replaced (docs/MIGRATION.md, "Rolling back").
for database in CONTENT GAME; do
  npx wrangler d1 migrations apply "$database" --remote --env "$target" --config wrangler.jsonc
done

# The build left behind the settings for this environment alone, so no --env here.
export WRANGLER_OUTPUT_FILE_PATH="$RUNNER_TEMP/deploy.ndjson"
npx wrangler deploy --var "VERSION:$version" --message "Commit $version"

url="$(jq -rs '[.[] | select(.type == "deploy") | .targets[]? | select(startswith("https://"))][0] // empty' "$WRANGLER_OUTPUT_FILE_PATH")"
if [ -z "$url" ]; then
  echo '::warning::Deployed, but Cloudflare gave no address to check.'
  exit 0
fi
echo "url=$url" >> "$GITHUB_OUTPUT"

for _ in $(seq 12); do
  health="$(curl --silent --max-time 10 "$url/api/health" || true)"
  if [ "$(jq -r '.version? // empty' <<<"$health" 2>/dev/null || true)" = "$version" ]; then
    if [ "$(jq -r '.ok' <<<"$health")" != true ]; then
      echo '::warning title=Deployed, but not well::The database did not answer, or there is no live sticker today.'
    fi
    exit 0
  fi
  sleep 5
done
echo '::error title=The new version is not answering::To go back: npx wrangler rollback'
exit 1
