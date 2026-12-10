#!/usr/bin/env bash
# Publishes the static demo build to the gh-pages branch.
#
#   publish-demo.sh deploy-main <site-dir>       demo of main, at the site root
#   publish-demo.sh deploy-pr <site-dir> <n>     preview of PR n, at pr/<n>/
#   publish-demo.sh remove-pr <n>                delete the preview of PR n
#
# Environment:
#   GITHUB_REPOSITORY  owner/repo, used to build the remote when PAGES_REMOTE is unset
#   PAGES_REMOTE       git remote to publish to (default: https://github.com/$GITHUB_REPOSITORY.git)
#   PAGES_BRANCH       branch to publish to (default: gh-pages)
#   GH_TOKEN           token with contents: write, sent as an HTTP header (https remotes only)
#
# This script runs with write access, so it never executes anything from the site
# it publishes. It only copies files, after checking them.
set -euo pipefail

MAX_BYTES=$((50 * 1024 * 1024))
MAX_ATTEMPTS=5
branch="${PAGES_BRANCH:-gh-pages}"
remote="${PAGES_REMOTE:-}"
if [ -z "$remote" ]; then
  remote="https://github.com/${GITHUB_REPOSITORY:?GITHUB_REPOSITORY or PAGES_REMOTE is required}.git"
fi

die() {
  echo "publish-demo: $*" >&2
  exit 1
}

git_auth=()
if [ -n "${GH_TOKEN:-}" ] && [[ "$remote" == https://* ]]; then
  header="$(printf 'x-access-token:%s' "$GH_TOKEN" | base64 | tr -d '\n')"
  git_auth=(-c "http.extraheader=Authorization: Basic $header")
fi

check_pr_number() {
  [[ "$1" =~ ^[0-9]{1,9}$ ]] || die "invalid pull request number: $1"
}

check_site() {
  local site="$1"
  [ -d "$site" ] || die "site folder not found: $site"
  [ -f "$site/index.html" ] || die "no index.html in $site"
  if [ -n "$(find "$site" -type l -print -quit)" ]; then
    die "the site contains a symbolic link"
  fi
  local bytes
  bytes="$(du -sb "$site" | cut -f1)"
  [ "$bytes" -le "$MAX_BYTES" ] || die "the site is $bytes bytes, over the $MAX_BYTES byte limit"
}

# Clones the publish branch into $1, or starts an empty one when it does not exist yet.
checkout_branch() {
  local dir="$1"
  if git "${git_auth[@]}" ls-remote --exit-code --heads "$remote" "$branch" >/dev/null 2>&1; then
    git "${git_auth[@]}" clone --quiet --depth 1 --branch "$branch" "$remote" "$dir"
  else
    git init --quiet -b "$branch" "$dir"
    git -C "$dir" remote add origin "$remote"
  fi
}

# Runs one clone, change, commit, push cycle. Returns 0 when published or nothing changed.
attempt() {
  local message="$1" apply="$2"
  shift 2
  local work
  work="$(mktemp -d)"
  trap 'rm -rf "$work"' RETURN
  # Every step checks itself: errexit does not apply when attempt runs inside an if.
  checkout_branch "$work/repo" || return 1
  (cd "$work/repo" && "$apply" "$@") || return 1
  touch "$work/repo/.nojekyll" || return 1
  git -C "$work/repo" add -A || return 1
  if git -C "$work/repo" diff --cached --quiet; then
    echo "Nothing to publish, $branch is already up to date."
    return 0
  fi
  git -C "$work/repo" \
    -c user.name='github-actions[bot]' \
    -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
    commit --quiet -m "$message" || return 1
  git "${git_auth[@]}" -C "$work/repo" push --quiet origin "HEAD:refs/heads/$branch" || return 1
}

# Retries the whole attempt, because a push can lose a race with another publish.
publish() {
  local n=1
  while true; do
    if (attempt "$@"); then
      return 0
    fi
    if [ "$n" -ge "$MAX_ATTEMPTS" ]; then
      die "could not publish after $MAX_ATTEMPTS attempts"
    fi
    n=$((n + 1))
    echo "Push failed, trying again ($n of $MAX_ATTEMPTS)." >&2
    sleep 2
  done
}

apply_main() {
  local site="$1"
  find . -mindepth 1 -maxdepth 1 ! -name .git ! -name pr -exec rm -rf {} +
  cp -R "$site"/. .
}

apply_pr() {
  local site="$1" n="$2"
  rm -rf "pr/$n"
  mkdir -p "pr/$n"
  cp -R "$site"/. "pr/$n/"
}

apply_remove() {
  rm -rf "pr/$1"
}

cmd="${1:-}"
case "$cmd" in
  deploy-main)
    [ $# -eq 2 ] || die "usage: deploy-main <site-dir>"
    site="$(cd "$2" 2>/dev/null && pwd)" || die "site folder not found: $2"
    check_site "$site"
    publish "Deploy demo from main" apply_main "$site"
    ;;
  deploy-pr)
    [ $# -eq 3 ] || die "usage: deploy-pr <site-dir> <pr-number>"
    check_pr_number "$3"
    site="$(cd "$2" 2>/dev/null && pwd)" || die "site folder not found: $2"
    check_site "$site"
    publish "Deploy preview for pull request #$3" apply_pr "$site" "$3"
    ;;
  remove-pr)
    [ $# -eq 2 ] || die "usage: remove-pr <pr-number>"
    check_pr_number "$2"
    publish "Remove preview for pull request #$2" apply_remove "$2"
    ;;
  *)
    die "usage: publish-demo.sh deploy-main|deploy-pr|remove-pr ..."
    ;;
esac
