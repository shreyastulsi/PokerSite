#!/usr/bin/env bash
# Shared-context helper. Keeps docs/context/ on the default branch so both
# teammates (and both Claudes) always see the same notes, no matter which
# code branch they are on. Used by the skills in .claude/skills/.
#
#   scripts/context.sh whoami              print your handle
#   scripts/context.sh set-handle <name>   save your handle for this clone
#   scripts/context.sh read [days]         print the shared context (default: last 7 days)
#   scripts/context.sh open                prepare an editable copy; prints its path
#   scripts/context.sh publish "<msg>"     commit + push docs/context from that copy
#   scripts/context.sh abort               discard the editable copy
set -euo pipefail

ROOT=$(git rev-parse --show-toplevel 2>/dev/null) || { echo "error: not inside a git repository" >&2; exit 1; }
cd "$ROOT"
CTX=docs/context
WT="$ROOT/.context-wt"

default_branch() {
  local b
  b=$(git symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null || true)
  b=${b#origin/}
  echo "${CONTEXT_BRANCH:-${b:-main}}"
}
MAIN=$(default_branch)

has_remote() {
  git remote get-url origin >/dev/null 2>&1 || return 1
  git rev-parse --verify --quiet "refs/remotes/origin/$MAIN" >/dev/null
}

fetch_main() {
  git remote get-url origin >/dev/null 2>&1 || return 0
  local i
  for i in 1 2 3 4; do
    git fetch --quiet origin "$MAIN" 2>/dev/null && return 0
    sleep $((i * 2))
  done
  echo "warning: could not fetch origin/$MAIN; showing the last copy on this machine" >&2
}

handle() {
  local h="${CONTEXT_HANDLE:-}"
  [ -n "$h" ] || h=$(git config --get context.handle 2>/dev/null || true)
  if [ -z "$h" ]; then
    echo "error: no handle set. Run: scripts/context.sh set-handle <your-first-name>" >&2
    exit 3
  fi
  echo "$h"
}

days_ago() {
  # GNU date, then BSD/macOS date
  date -d "-$1 days" +%F 2>/dev/null || date -v-"$1"d +%F
}

# List / print files either from origin's default branch or, before the repo
# has a remote, from the working tree.
ctx_ls() {
  if has_remote; then
    git ls-tree -r --name-only "origin/$MAIN" -- "$1" 2>/dev/null || true
  else
    [ -d "$1" ] && find "$1" -type f | sort || true
  fi
}
ctx_cat() {
  if has_remote; then git show "origin/$MAIN:$1" 2>/dev/null || true; else cat "$1" 2>/dev/null || true; fi
}

cmd_read() {
  local days="${1:-7}" cutoff f base shown
  fetch_main
  cutoff=$(days_ago "$days")
  echo "# Shared context (source: $(has_remote && echo "origin/$MAIN" || echo "working tree"), last $days days)"

  echo; echo "## Who is doing what right now"
  shown=0
  for f in $(ctx_ls "$CTX/now" | grep '\.md$' || true); do
    echo; echo "### $(basename "$f" .md)"; ctx_cat "$f"; shown=1
  done
  [ "$shown" = 1 ] || echo "(nothing yet)"

  echo; echo "## Handoff notes since $cutoff (oldest first)"
  shown=0
  for f in $(ctx_ls "$CTX/handoffs" | grep '\.md$' | sort || true); do
    base=$(basename "$f")
    if [ "${base:0:10}" \> "$cutoff" ] || [ "${base:0:10}" = "$cutoff" ]; then
      echo; echo "### $base"; ctx_cat "$f"; shown=1
    fi
  done
  [ "$shown" = 1 ] || echo "(none)"

  echo; echo "## Decisions (newest 15; open the file for the reasoning)"
  shown=0
  for f in $(ctx_ls "$CTX/decisions" | grep '\.md$' | sort -r | head -15 || true); do
    echo "- $f: $(ctx_cat "$f" | grep -m1 '^# ' | sed 's/^# //')"; shown=1
  done
  [ "$shown" = 1 ] || echo "(none)"

  echo; echo "## Inbox (notes waiting to be dealt with)"
  ctx_cat "$CTX/inbox.md" | sed '/^<!--/,/-->$/d' | grep -v '^# ' | grep . || echo "(empty)"

  if has_remote; then
    echo; echo "## Code and doc commits on $MAIN since $cutoff"
    git log "origin/$MAIN" --since="$cutoff" --no-merges --invert-grep --grep='^context:' --date=short --pretty='- %ad %an: %s' | head -40 | grep . || echo "(none)"
  fi
}

cmd_open() {
  if ! has_remote; then
    mkdir -p "$CTX/now" "$CTX/handoffs" "$CTX/decisions"
    echo "$ROOT"
    return 0
  fi
  fetch_main
  if [ -d "$WT" ]; then
    if [ -n "$(git -C "$WT" status --porcelain 2>/dev/null)" ] || [ "$(git -C "$WT" rev-list --count "origin/$MAIN..HEAD" 2>/dev/null || echo 0)" != "0" ]; then
      echo "error: an earlier set of notes in $WT was never published. Run 'scripts/context.sh publish \"<msg>\"' to send it, or 'scripts/context.sh abort' to throw it away." >&2
      exit 1
    fi
    git worktree remove --force "$WT" >/dev/null 2>&1 || rm -rf "$WT"
  fi
  git worktree prune
  git worktree add --quiet --detach "$WT" "origin/$MAIN"
  mkdir -p "$WT/$CTX/now" "$WT/$CTX/handoffs" "$WT/$CTX/decisions"
  echo "$WT"
}

cmd_publish() {
  local msg="${1:-}" i stray ahead pushed
  [ -n "$msg" ] || { echo "usage: scripts/context.sh publish \"<message>\"" >&2; exit 1; }

  if ! has_remote; then
    # No GitHub remote yet: commit the notes on the current branch.
    git add -A "$CTX"
    if git diff --cached --quiet -- "$CTX"; then echo "nothing to publish"; return 0; fi
    git commit --quiet -m "context: $msg" -- "$CTX"
    echo "committed locally (no GitHub remote yet): $msg"
    return 0
  fi

  [ -d "$WT" ] || { echo "error: nothing open. Run: scripts/context.sh open" >&2; exit 1; }
  cd "$WT"
  if [ -d "$(git rev-parse --git-path rebase-merge)" ] || [ -d "$(git rev-parse --git-path rebase-apply)" ]; then
    echo "error: a rebase is still in progress in $WT. Finish it (fix the files, git add, git rebase --continue), then run publish again." >&2
    exit 2
  fi
  stray=$(git status --porcelain --untracked-files=all | grep -v "^.. $CTX/" || true)
  if [ -n "$stray" ]; then
    echo "error: the context copy has changes outside $CTX/ (only shared notes go through this path; code and CLAUDE.md go through a pull request):" >&2
    echo "$stray" >&2
    exit 1
  fi
  git add -A "$CTX"
  git diff --cached --quiet -- "$CTX" || git commit --quiet -m "context: $msg" -- "$CTX"

  # Push if this copy holds anything origin does not have yet, including a
  # commit left over from an earlier attempt that hit a conflict.
  ahead=$(git rev-list --count "origin/$MAIN..HEAD")
  if [ "$ahead" = "0" ]; then
    echo "nothing to publish"
  else
    pushed=0
    for i in 1 2 3 4; do
      if git push --quiet origin "HEAD:$MAIN" 2>/dev/null; then pushed=1; break; fi
      git fetch --quiet origin "$MAIN" 2>/dev/null || true
      if ! git rebase --quiet "origin/$MAIN" >/dev/null 2>&1; then
        git rebase --abort 2>/dev/null || true
        echo "error: your notes conflict with notes your teammate just pushed. Nothing was lost: your commit is in $WT. There, run 'git rebase origin/$MAIN', fix the conflicting file, 'git add' it, 'git rebase --continue', then run publish again." >&2
        exit 2
      fi
      sleep $((i * 2))
    done
    if [ "$pushed" != 1 ]; then
      echo "error: push to origin/$MAIN failed after 4 tries (offline, or the branch requires pull requests?). Nothing was lost: your commit is in $WT. Run publish again once the cause is fixed." >&2
      exit 2
    fi
    echo "published to origin/$MAIN: $msg"
  fi

  cd "$ROOT"
  git worktree remove --force "$WT" >/dev/null 2>&1 || true
  # If you are sitting on the default branch with no local commits, fast-forward so files on disk match.
  if [ "$(git rev-parse --abbrev-ref HEAD)" = "$MAIN" ]; then git merge --quiet --ff-only "origin/$MAIN" 2>/dev/null || true; fi
}

cmd_abort() {
  [ -d "$WT" ] && { git worktree remove --force "$WT" >/dev/null 2>&1 || rm -rf "$WT"; }
  git worktree prune
  echo "discarded"
}

case "${1:-}" in
  whoami)     handle ;;
  set-handle) [ -n "${2:-}" ] || { echo "usage: scripts/context.sh set-handle <name>" >&2; exit 1; }
              git config --local context.handle "$(echo "$2" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9-')"; handle ;;
  read)       cmd_read "${2:-7}" ;;
  open)       cmd_open ;;
  publish)    cmd_publish "${2:-}" ;;
  abort)      cmd_abort ;;
  *)          sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
