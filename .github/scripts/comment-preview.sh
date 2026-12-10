#!/usr/bin/env bash
# Creates or updates the single preview comment on a pull request.
#
#   comment-preview.sh <pr-number> ready <preview-url>
#   comment-preview.sh <pr-number> removed
#
# Environment: GITHUB_REPOSITORY (owner/repo) and GH_TOKEN (pull-requests: write).
set -euo pipefail

MARKER='<!-- layerloft-demo-preview -->'

die() {
  echo "comment-preview: $*" >&2
  exit 1
}

pr="${1:-}"
state="${2:-}"
[[ "$pr" =~ ^[0-9]{1,9}$ ]] || die "invalid pull request number: $pr"
repo="${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required}"

case "$state" in
  ready)
    url="${3:-}"
    [[ "$url" =~ ^https://[A-Za-z0-9./_-]+$ ]] || die "invalid preview url: $url"
    body="$MARKER
**Demo preview:** $url

This is a read-only copy of the demo built from the latest commit of this pull request. It uses the sample models only, and it is removed when the pull request is closed."
    ;;
  removed)
    body="$MARKER
The demo preview of this pull request was removed."
    ;;
  *)
    die "usage: comment-preview.sh <pr-number> ready <url> | removed"
    ;;
esac

# Only the comment made by the workflow itself is ever edited.
existing="$(
  gh api "repos/$repo/issues/$pr/comments" --paginate \
    --jq ".[] | select(.user.login == \"github-actions[bot]\" and (.body | contains(\"$MARKER\"))) | .id" |
    head -n 1
)"

if [ -n "$existing" ]; then
  gh api -X PATCH "repos/$repo/issues/comments/$existing" -f "body=$body" >/dev/null
  echo "Updated comment $existing."
else
  gh api -X POST "repos/$repo/issues/$pr/comments" -f "body=$body" >/dev/null
  echo "Created a comment."
fi
