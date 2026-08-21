import { Capacitor } from '@capacitor/core'

/**
 * Android WebViews often report env(safe-area-inset-top) as 0 even when content
 * draws under the status bar. Measure + apply a sensible floor on native.
 */
export function initSafeAreaInsets(): void {
  if (!Capacitor.isNativePlatform()) return

  const root = document.documentElement
  const probe = document.createElement('div')
  probe.style.cssText =
    'position:fixed;top:0;left:0;padding-top:env(safe-area-inset-top);visibility:hidden;pointer-events:none'
  document.body.appendChild(probe)
  const envTop = Number.parseFloat(getComputedStyle(probe).paddingTop) || 0
  probe.remove()

  const floor = Capacitor.getPlatform() === 'android' ? 32 : Capacitor.getPlatform() === 'ios' ? 20 : 0
  const top = Math.max(envTop, floor)
  root.style.setProperty('--safe-area-top', `${top}px`)
}
