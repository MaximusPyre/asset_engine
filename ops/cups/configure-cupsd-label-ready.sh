#!/usr/bin/env bash
# Tell CUPS which label sizes are "loaded" (IPP media-ready). Without this,
# Mopria/DroidPrint falls back to Letter / A4 / 4x6 even when the PPD default
# is 2.25x1.25in.
set -euo pipefail

CONF=/etc/cups/cupsd.conf
LABEL_READY='w162h90'
DEFAULT_SIZE=w162h90
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"

if [[ $EUID -ne 0 ]]; then
  echo "Run with sudo: sudo $0" >&2
  exit 1
fi

if [[ ! -f "$CONF" ]]; then
  echo "Missing $CONF" >&2
  exit 1
fi

cp -a "$CONF" "${CONF}.bak.$(date +%Y%m%d%H%M%S)"

python3 - "$CONF" "$DEFAULT_SIZE" "$LABEL_READY" <<'PY'
import re, sys
path, default_size, ready = sys.argv[1:4]
text = open(path).read()

def upsert(key, value):
    global text
    pat = rf'^{re.escape(key)}\s+.*$'
    line = f'{key} {value}'
    if re.search(pat, text, re.M):
        text = re.sub(pat, line, text, count=1, flags=re.M)
    else:
        text = text.rstrip() + '\n\n# Manticore label printer media (DroidPrint / Mopria)\n' + line + '\n'

upsert('DefaultPaperSize', default_size)
upsert('ReadyPaperSizes', ready)
open(path, 'w').write(text)
print(f'Updated {path}:')
print(f'  DefaultPaperSize {default_size}')
print(f'  ReadyPaperSizes {ready}')
PY

echo "Stopping CUPS and clearing stale IPP/PPD cache…"
systemctl stop cups || service cups stop
if [[ -d /var/cache/cups ]]; then
  find /var/cache/cups -mindepth 1 -delete 2>/dev/null || rm -rf /var/cache/cups/*
fi
systemctl start cups || service cups start
sleep 2

echo "Re-applying label PPD to queues…"
bash "$ROOT/ops/cups/install-thermal-ppd.sh"

echo ""
echo "Active cupsd settings:"
cupsctl | grep -iE 'DefaultPaperSize|ReadyPaperSizes' || true

echo ""
echo "Verify IPP (Printer_ThermalPrinter):"
OUT="$(ipptool -tv ipp://localhost:631/printers/Printer_ThermalPrinter get-printer-attributes.test 2>&1 || true)"
echo "$OUT" | grep -iE 'media-ready|media-col-ready|media-default|media-supported' || true

if echo "$OUT" | grep -qi 'media-ready.*custom_2.25x1.25in'; then
  echo ""
  echo "SUCCESS: media-ready includes 2.25x1.25in label."
elif echo "$OUT" | grep -qi 'media-ready'; then
  echo ""
  echo "PARTIAL: media-ready is set but may not include 2.25x1.25in — check lines above."
else
  echo ""
  echo "NOTE: media-ready still missing from IPP (CUPS 2.4 quirk with custom sizes)."
  echo "      DroidPrint may still show Letter/A4 until you remove and re-add the printer."
  echo "      The app sends custom_2.25x1.25in_2.25x1.25in in the print job — try printing anyway."
  echo "      Or use Share PDF in the label designer and open in DroidPrint."
fi
