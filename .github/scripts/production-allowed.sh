#!/usr/bin/env bash
# Production is only for when the owner has switched it on, and has put a
# reviewer on the environment. GitHub makes a missing environment by itself,
# without any protection, so that is checked here instead of trusted.
set -euo pipefail

refuse() {
  echo "::notice title=Production was not deployed::$1"
  echo 'ready=false' >> "$GITHUB_OUTPUT"
  exit 0
}

[ "${SWITCH:-}" = on ] || refuse 'The repository variable PRODUCTION_DEPLOYS is not "on". Only the owner turns it on.'
if grep -q '"REPLACE_PRODUCTION_' wrangler.jsonc; then
  refuse 'The production database ids in wrangler.jsonc are still placeholders. See docs/SETUP.md.'
fi
rules="$(gh api "repos/$GITHUB_REPOSITORY/environments/production" --jq '[.protection_rules[]?.type] | join(" ")' 2>/dev/null || true)"
case " $rules " in
  *' required_reviewers '*) echo 'ready=true' >> "$GITHUB_OUTPUT" ;;
  *) refuse 'The "production" environment has no required reviewer. See docs/SETUP.md.' ;;
esac
