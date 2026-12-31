#!/usr/bin/env bash
# First step of a deploy: stops one that would put an older commit over a newer one. A run whose checks took longer than a later
# push's reaches the deploy queue second. It compares with what is live (/health's sha), not with main's head: a later push that
# changes nothing this Worker is built from starts no deploy, and the older commit must still ship.
set -euo pipefail
health=$1
live=$(curl -s --max-time 20 "$health" | sed -n 's/.*"sha":"\([0-9a-f]\{40\}\)".*/\1/p') || live=
# Nothing to compare with (the site is down, or was deployed by hand): deploy.
if [ -z "$live" ] || [ "$live" = "$GITHUB_SHA" ]; then exit 0; fi
if [ "$(git rev-parse --is-shallow-repository)" = true ]; then
  git fetch -q --unshallow origin main
else
  git fetch -q origin main
fi
if git merge-base --is-ancestor "$GITHUB_SHA" "$live" 2>/dev/null; then
  echo "::error::$live is live and is newer than $GITHUB_SHA. Not deploying the older commit."
  exit 1
fi
