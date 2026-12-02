#!/usr/bin/env bash
set -euo pipefail

deployment=$(gh api "repos/$GITHUB_REPOSITORY/deployments?environment=github-pages&per_page=1")
jq -e --arg id "$BLOG_DEPLOYMENT_ID" --arg sha "$BLOG_DEPLOYMENT_SHA" \
  '.[0] | (.id | tostring) == $id and .sha == $sha' <<< "$deployment" > /dev/null

gh api "repos/$GITHUB_REPOSITORY/deployments/$BLOG_DEPLOYMENT_ID/statuses?per_page=1" \
  --jq '.[0].state' | grep -Fx success
