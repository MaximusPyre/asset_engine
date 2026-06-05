import {
  BarcodeScanner,
  BarcodeFormat,
} from '@capacitor-mlkit/barcode-scanning'

export class ScanError extends Error {}

/**
 * Launch the native Google code scanner and return the raw value of the first
 * QR code found, or null if the user dismissed the scanner.
 *
 * Only call on the native Android platform.
 */
export async function scanQrCode(): Promise<string | null> {
  // The scanner relies on a downloadable Google Play Services module.
  const { available } =
    await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable()
  if (!available) {
    await BarcodeScanner.installGoogleBarcodeScannerModule()
    throw new ScanError(
      'Preparing the scanner for first use. Please try again in a moment.',
    )
  }

  const { barcodes } = await BarcodeScanner.scan({
    formats: [BarcodeFormat.QrCode],
  })
  return barcodes[0]?.rawValue ?? null
}
