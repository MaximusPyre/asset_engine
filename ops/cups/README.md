# CUPS — Manticore thermal labels (Rollo)

DroidPrint / Mopria shows **Letter, A4, 4×6, 5×7** when CUPS does not advertise
**`media-ready`** for your label sizes. That is a **server config** issue, not the
app picking the wrong preset.

## Reset CUPS (one Rollo queue only)

```bash
./ops/cups/reset-cups-rollo.sh
```

Removes all queues, turns off network printer auto-discovery, creates **`ThermalPrinter`**
(USB, default, Manticore label PPD). Wi‑Fi HP/Canon entries may still show as disabled
ghosts — ignore them; only `ThermalPrinter` accepts jobs.

## Two-step install (DroidPrint media sizes)

```bash
./ops/cups/install-thermal-ppd.sh
sudo ./ops/cups/configure-cupsd-label-ready.sh
```

1. **PPD** — label sizes + default `w162h90` (2.25×1.25″)
2. **cupsd.conf** — sets `ReadyPaperSizes` so IPP reports those rolls as *loaded*
   (without this, Mopria falls back to generic office paper sizes)

Then on the phone: **remove the printer in DroidPrint**, re-add it, print again.

## Verify on the CUPS server

```bash
lpoptions -p ThermalPrinter -l | head -1
# *w162h90 first, no 4x6

ipptool -tv ipp://localhost:631/printers/ThermalPrinter get-printer-attributes.test 2>&1 | grep media
# media-ready should include custom_2.25x1.25in_2.25x1.25in
```

Use queue **`ThermalPrinter`** only.

## Label size in the PPD

Only **w162h90** (2.25 × 1.25″ Dymo 30334) is exposed — no other media presets in the
print dialog.

| CUPS PageSize | IPP keyword | Label |
|---|---|---|
| **w162h90** | custom_2.25x1.25in_2.25x1.25in | 2.25 × 1.25″ Dymo 30334 |

The Android app sends the **IPP keyword** (not `w162h90`) to Mopria/DroidPrint.

## Printer

USB Rollo (`usb://Printer/ThermalPrinter?serial=588U3024561`).
