#!/usr/bin/env bash
# Remove every CUPS queue and recreate a single USB Rollo label printer.
# Safe to re-run. Requires lpadmin group membership (standard on Ubuntu).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PPD_SRC="$ROOT/ops/cups/manticore-rollo-labels.ppd"
QUEUE="ThermalPrinter"
USB_URI="usb://Printer/ThermalPrinter?serial=588U3024561"

if [[ ! -f "$PPD_SRC" ]]; then
  echo "Missing PPD: $PPD_SRC" >&2
  exit 1
fi

if ! lpinfo -v 2>/dev/null | grep -qF "$USB_URI"; then
  echo "WARNING: Rollo USB device not found at $USB_URI" >&2
  echo "Plug in the printer and re-run." >&2
  lpinfo -v 2>/dev/null | grep -i usb || true
fi

echo "Disabling mDNS / remote printer auto-add…"
cupsctl BrowseLocalProtocols=none 2>/dev/null || true
cupsctl BrowseRemoteProtocols=none 2>/dev/null || true
cupsctl CreateRemotePrinters=Never 2>/dev/null || true

echo "Removing all CUPS queues…"
mapfile -t ALL_QUEUES < <(lpstat -e 2>/dev/null | sort -u)
for q in "${ALL_QUEUES[@]}"; do
  [[ -z "$q" ]] && continue
  echo "  -x $q"
  lpadmin -x "$q" 2>/dev/null || true
done

# Catch any stragglers from lpstat -a
mapfile -t ACCEPTING < <(lpstat -a 2>/dev/null | awk '{print $1}' | sort -u)
for q in "${ACCEPTING[@]}"; do
  lpadmin -x "$q" 2>/dev/null || true
done

PPD_DST="$PPD_SRC"
if [[ $EUID -eq 0 ]] || [[ -w /usr/share/cups/model/ ]] 2>/dev/null; then
  PPD_DST="/usr/share/cups/model/manticore-rollo-labels.ppd"
  cp "$PPD_SRC" "$PPD_DST"
  chmod 644 "$PPD_DST"
fi

echo "Creating $QUEUE → $USB_URI"
lpadmin -p "$QUEUE" -E \
  -v "$USB_URI" \
  -P "$PPD_DST" \
  -D "Rollo Label Printer" \
  -L "USB thermal labels" \
  -o printer-is-shared=true \
  -o PageSize=w162h90

lpadmin -d "$QUEUE" 2>/dev/null || lpoptions -d "$QUEUE"
cupsenable "$QUEUE" 2>/dev/null || true
cupsaccept "$QUEUE" 2>/dev/null || true

sleep 1
mapfile -t GHOSTS < <(lpstat -e 2>/dev/null | grep -v "^${QUEUE}$" || true)
for q in "${GHOSTS[@]}"; do
  [[ -z "$q" ]] && continue
  lpadmin -x "$q" 2>/dev/null || true
done

echo ""
echo "Done. Single queue: $QUEUE (default)"
lpstat -d -p "$QUEUE" -v "$QUEUE" 2>&1
echo ""
lpoptions -p "$QUEUE" -l 2>&1 | head -3
echo ""
echo "Optional (DroidPrint media list): sudo $ROOT/ops/cups/configure-cupsd-label-ready.sh"
echo "Test: echo 'Rollo test' | lp -d $QUEUE -o PageSize=w162h90"
