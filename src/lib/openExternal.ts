import { Browser } from '@capacitor/browser'
import { isNativePlatform } from './platform'

/**
 * Open an external URL. Uses an in-app Custom Tab on native (window.open is
 * blocked by the Capacitor WebView) and a new browser tab on the web.
 */
export async function openExternal(url: string): Promise<void> {
  if (isNativePlatform()) {
    await Browser.open({ url })
  } else {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}
