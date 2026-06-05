import { Capacitor } from '@capacitor/core'

/** True when running inside the native Android (Capacitor) shell. */
export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform()
}

/** Current platform identifier: 'android' | 'ios' | 'web'. */
export function getPlatform(): string {
  return Capacitor.getPlatform()
}
