#!/usr/bin/env bash
# Install Manticore label PPD on the local CUPS server and apply to Rollo queues.
# Works without sudo when your user is in the lpadmin group (standard on Ubuntu).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PPD_SRC="$ROOT/ops/cups/manticore-rollo-labels.ppd"
PPD_DST="/usr/share/cups/model/manticore-rollo-labels.ppd"

QUEUE="ThermalPrinter"
QUEUES=("$QUEUE")

if [[ ! -f "$PPD_SRC" ]]; then
  echo "Missing PPD: $PPD_SRC" >&2
  exit 1
fi

if command -v cupstestppd >/dev/null 2>&1; then
  echo "Validating PPD…"
  cupstestppd "$PPD_SRC" || true
fi

# Optional system-wide copy (needs sudo); lpadmin can use the repo path directly.
if [[ $EUID -eq 0 ]]; then
  cp "$PPD_SRC" "$PPD_DST"
  chmod 644 "$PPD_DST"
  echo "Installed $PPD_DST"
elif [[ -w /usr/share/cups/model/ ]] 2>/dev/null; then
  cp "$PPD_SRC" "$PPD_DST"
else
  echo "Using PPD from repo (skip /usr/share/cups/model without sudo)."
  PPD_DST="$PPD_SRC"
fi

for q in "${QUEUES[@]}"; do
  if lpstat -p "$q" >/dev/null 2>&1; then
    echo "Updating queue: $q"
    lpadmin -p "$q" -P "$PPD_DST" -o PageSize=w162h90
    cupsaccept "$q" 2>/dev/null || true
    cupsenable "$q" 2>/dev/null || true
  else
    echo "Skipping missing queue: $q"
  fi
done

echo ""
echo "Done. Default media: w162h90 (2.25 x 1.25 inch / Dymo 30334)."
echo ""
echo "IMPORTANT for DroidPrint: also run (once, needs sudo):"
echo "  sudo ./ops/cups/configure-cupsd-label-ready.sh"
echo ""
echo "ThermalPrinter options:"
lpoptions -p ThermalPrinter -l | head -1 || true
