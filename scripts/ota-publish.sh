#!/usr/bin/env bash
# Build web assets, Capgo-zip them, upload to manticore-ota, set production channel.
# Capgo replaces the entire web bundle — merge open fix(bugs) PRs and refuse
# to publish if earlier OTA fixes (receipt Add photo, PhotoEditor, attachments)
# are missing from the tree.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

# npm run sets npm_config_prefix, which nvm refuses to load under.
unset npm_config_prefix || true

if [[ -s "$HOME/.nvm/nvm.sh" ]]; then
  unset npm_config_prefix
  # shellcheck disable=SC1090
  . "$HOME/.nvm/nvm.sh"
  nvm use 22 >/dev/null 2>&1 || nvm use 20 >/dev/null 2>&1 || true
fi

OTA_ENDPOINT="${OTA_ENDPOINT:-https://manticore-ota.manticoreassetengine.workers.dev}"
SECRET_FILE="${OTA_PUBLISH_SECRET_FILE:-$HOME/.config/manticore/ota-publish-secret.txt}"
APP_ID="com.manticore.assetengine"

if [[ -z "${OTA_PUBLISH_SECRET:-}" ]]; then
  if [[ -f "$SECRET_FILE" ]]; then
    OTA_PUBLISH_SECRET="$(tr -d '\n\r' < "$SECRET_FILE")"
  else
    echo "Missing OTA_PUBLISH_SECRET (or $SECRET_FILE)" >&2
    exit 1
  fi
fi

echo "==> Folding in open fix(bugs) PRs (Capgo replaces the whole web bundle)"
bash "$ROOT/scripts/merge-open-bug-prs.sh"
echo "==> Checking prior OTA bug fixes are still in the tree"
bash "$ROOT/scripts/check-ota-regressions.sh"

VERSION="$(node -p "require('./package.json').version")"
echo "==> Building web bundle for OTA $VERSION"
npm run build

echo "==> Zipping with Capgo CLI"
ZIP_JSON="$(npx --yes @capgo/cli@latest bundle zip "$APP_ID" --path dist --bundle "$VERSION" --json --no-code-check)"
echo "$ZIP_JSON"

# Capgo prints JSON; parse checksum + zip path
CHECKSUM="$(node -e "const j=JSON.parse(process.argv[1]); console.log(j.checksum||'')" "$ZIP_JSON")"
ZIP_NAME="$(node -e "const j=JSON.parse(process.argv[1]); console.log(j.filename||'')" "$ZIP_JSON")"
ZIP_PATH=""
if [[ -n "$ZIP_NAME" && -f "$ROOT/$ZIP_NAME" ]]; then
  ZIP_PATH="$ROOT/$ZIP_NAME"
elif [[ -n "$ZIP_NAME" && -f "$ZIP_NAME" ]]; then
  ZIP_PATH="$ZIP_NAME"
fi

if [[ -z "$CHECKSUM" ]]; then
  echo "Capgo zip did not return checksum" >&2
  exit 1
fi

if [[ -z "$ZIP_PATH" || ! -f "$ZIP_PATH" ]]; then
  ZIP_PATH="$(find "$ROOT" -maxdepth 2 -name "*${VERSION}*.zip" -printf '%T@ %p\n' 2>/dev/null | sort -nr | head -1 | cut -d' ' -f2-)"
fi
if [[ -z "$ZIP_PATH" || ! -f "$ZIP_PATH" ]]; then
  echo "Could not locate Capgo zip file" >&2
  exit 1
fi

echo "==> Uploading $ZIP_PATH ($CHECKSUM)"
curl -fsS -X PUT "$OTA_ENDPOINT/api/bundles/$VERSION" \
  -H "Authorization: Bearer $OTA_PUBLISH_SECRET" \
  -H "Content-Type: application/zip" \
  --data-binary @"$ZIP_PATH"

echo
echo "==> Setting production channel"
curl -fsS -X PUT "$OTA_ENDPOINT/api/channel" \
  -H "Authorization: Bearer $OTA_PUBLISH_SECRET" \
  -H "Content-Type: application/json" \
  -d "$(node -e "console.log(JSON.stringify({version:process.argv[1],checksum:process.argv[2],notes:process.argv[3]}))" "$VERSION" "$CHECKSUM" "ota publish")"

echo
echo "OTA $VERSION published → $OTA_ENDPOINT"
curl -fsS "$OTA_ENDPOINT/api/channel"
echo
