import { Capacitor } from '@capacitor/core'

/** True when running inside the native Android (Capacitor) shell. */
export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform()
}

/** Current platform identifier: 'android' | 'ios' | 'web'. */
export function getPlatform(): string {
  return Capacitor.getPlatform()
}

/** Browser build (not the Android/iOS shell). */
export function isWebPlatform(): boolean {
  return !isNativePlatform()
}

/** Wide-screen browser — sidebar layout + keyboard walk controls. */
export function isDesktopWeb(): boolean {
  if (!isWebPlatform()) return false
  if (typeof window === 'undefined') return false
  return window.matchMedia('(min-width: 1024px)').matches
}

/** Chrome/Edge expose the Shape Detection BarcodeDetector API. */
export function hasWebQrScan(): boolean {
  return typeof window !== 'undefined' && 'BarcodeDetector' in window
}

/** getUserMedia for webcam QR on desktop/laptop. */
export function hasWebCamera(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  )
}
