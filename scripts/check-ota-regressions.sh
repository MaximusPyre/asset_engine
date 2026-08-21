#!/usr/bin/env bash
# Fail OTA publish if a later patch dropped earlier web bug-fixes.
# Capgo replaces the entire web bundle, so missing files here would ship to phones.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
fail=0

require_file() {
  local rel="$1"
  if [[ ! -f "$ROOT/$rel" ]]; then
    echo "OTA regression: missing $rel (a prior bug fix would be wiped on publish)" >&2
    fail=1
  fi
}

require_file "src/components/PhotoEditor.tsx"
require_file "src/features/bugs/attachments.ts"
require_file "changelogs/v3.2.4.md"
require_file "changelogs/v3.2.5.md"
require_file "changelogs/v3.2.6.md"

ITEM_FORM="$ROOT/src/features/items/ItemsSection.tsx"
if [[ ! -f "$ITEM_FORM" ]]; then
  echo "OTA regression: missing src/features/items/ItemsSection.tsx" >&2
  exit 1
fi

# Receipt imports leave photos[] empty; gating the CTA on !item hides Add photo when editing.
if grep -qE '\{!item && photos\.length === 0 && \(' "$ITEM_FORM"; then
  echo "OTA regression: Add photo CTA is hidden when editing existing items (receipt imports)" >&2
  fail=1
fi

if ! grep -qE '\{photos\.length === 0 && \(' "$ITEM_FORM"; then
  echo "OTA regression: empty-gallery Add photo CTA missing from item editor" >&2
  fail=1
fi

if [[ "$fail" -ne 0 ]]; then
  echo "Merge open fix(bugs) PRs with scripts/merge-open-bug-prs.sh before publishing." >&2
  exit 1
fi
