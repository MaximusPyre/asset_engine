#!/usr/bin/env bash
# Merge every open GitHub PR titled fix(bugs): that is not already in HEAD.
# Each Capgo OTA replaces the whole web bundle; publishing from master without
# those PRs erases earlier phone fixes (receipt Add photo, photo editor, etc.).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

CHECK_ONLY="${CHECK_ONLY:-0}"
CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD)"

if ! command -v gh >/dev/null 2>&1; then
  echo "gh CLI is required to include unmerged fix(bugs) PRs" >&2
  exit 1
fi

git fetch origin --prune --quiet

mapfile -t ROWS < <(
  gh pr list --state open --limit 50 \
    --json number,title,headRefName \
    --jq '.[] | select(.title | startswith("fix(bugs):")) | "\(.number)\t\(.headRefName)"'
)

if [[ "${#ROWS[@]}" -eq 0 ]]; then
  echo "No open fix(bugs) PRs to merge."
  exit 0
fi

missing=0
for row in "${ROWS[@]}"; do
  [[ -z "$row" ]] && continue
  num="${row%%$'\t'*}"
  ref="${row#*$'\t'}"
  if [[ "$ref" == "$CURRENT_BRANCH" ]]; then
    echo "skip #$num (current branch $ref)"
    continue
  fi
  if ! git rev-parse --verify "origin/$ref" >/dev/null 2>&1; then
    git fetch origin "$ref" --quiet
  fi
  if ! git rev-parse --verify "origin/$ref" >/dev/null 2>&1; then
    echo "could not fetch origin/$ref for PR #$num" >&2
    missing=1
    continue
  fi
  if git merge-base --is-ancestor "origin/$ref" HEAD; then
    echo "already includes #$num ($ref)"
    continue
  fi
  echo "missing PR #$num ($ref) — Capgo would drop those fixes"
  missing=1
  if [[ "$CHECK_ONLY" != "1" ]]; then
    if [[ -n "$(git status --porcelain)" ]]; then
      echo "Working tree is dirty; commit or stash, then re-run $0" >&2
      exit 1
    fi
    echo "==> Merging origin/$ref"
    git merge --no-edit "origin/$ref" \
      -m "Merge PR #$num ($ref) so OTA does not drop prior bug fixes"
  fi
done

if [[ "$CHECK_ONLY" == "1" && "$missing" -ne 0 ]]; then
  echo "Run: bash scripts/merge-open-bug-prs.sh" >&2
  exit 1
fi
