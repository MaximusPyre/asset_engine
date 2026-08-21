import { GOOGLE_CLIENT_ID } from './config'

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (cfg: {
            client_id: string
            callback: (res: { credential: string }) => void
            auto_select?: boolean
            cancel_on_tap_outside?: boolean
          }) => void
          renderButton: (
            parent: HTMLElement,
            options: Record<string, string | boolean | number>,
          ) => void
          prompt: (listener?: (n: GooglePromptNotification) => void) => void
          disableAutoSelect: () => void
        }
      }
    }
  }
}

interface GooglePromptNotification {
  isNotDisplayed: () => boolean
  isSkippedMoment: () => boolean
  getNotDisplayedReason: () => string
  getSkippedReason: () => string
}

let scriptPromise: Promise<void> | null = null

export function loadGoogleIdentityScript(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve()
  if (scriptPromise) return scriptPromise
  scriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-mae-gis]')
    if (existing) {
      existing.addEventListener('load', () => resolve())
      existing.addEventListener('error', () => reject(new Error('Google script failed')))
      return
    }
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.defer = true
    s.dataset.maeGis = '1'
    s.onload = () => resolve()
    s.onerror = () => reject(new Error('Google script failed'))
    document.head.appendChild(s)
  })
  return scriptPromise
}

/** Render the official Google sign-in button into a host element. */
export async function renderGoogleSignInButton(
  host: HTMLElement,
  onCredential: (credential: string) => void,
): Promise<void> {
  if (!GOOGLE_CLIENT_ID) {
    host.textContent = 'Google sign-in is not configured yet.'
    return
  }
  await loadGoogleIdentityScript()
  host.innerHTML = ''
  window.google!.accounts.id.initialize({
    client_id: GOOGLE_CLIENT_ID,
    callback: (res) => onCredential(res.credential),
    auto_select: false,
    cancel_on_tap_outside: true,
  })
  window.google!.accounts.id.renderButton(host, {
    type: 'standard',
    theme: 'outline',
    size: 'large',
    text: 'signin_with',
    shape: 'pill',
    width: 280,
  })
}

export async function promptGoogleOneTap(onCredential: (credential: string) => void): Promise<void> {
  if (!GOOGLE_CLIENT_ID) return
  await loadGoogleIdentityScript()
  window.google!.accounts.id.initialize({
    client_id: GOOGLE_CLIENT_ID,
    callback: (res) => onCredential(res.credential),
    auto_select: true,
  })
  window.google!.accounts.id.prompt()
}
