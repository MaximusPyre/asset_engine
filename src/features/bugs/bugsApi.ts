import { CapacitorHttp } from '@capacitor/core'
import { isNativePlatform, getPlatform } from '@/lib/platform'
import { BUGS_APP_KEY, BUGS_ENDPOINT, bugsConfigured } from './config'

export class BugsApiError extends Error {}

export interface BugReportPayload {
  title: string
  body: string
  appVersion: string
  route?: string
  deviceLabel?: string
  reporterEmail?: string
  /** data:image/...;base64,... */
  screenshotDataUrl?: string
}

async function postJson(path: string, body: unknown) {
  const url = `${BUGS_ENDPOINT}${path}`
  const headers = {
    'Content-Type': 'application/json',
    'X-MAE-App': BUGS_APP_KEY,
  }
  if (isNativePlatform()) {
    const res = await CapacitorHttp.request({
      method: 'POST',
      url,
      headers,
      data: body,
    })
    return { status: res.status, data: (res.data ?? {}) as Record<string, unknown> }
  }
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
  return {
    status: res.status,
    data: (await res.json().catch(() => ({}))) as Record<string, unknown>,
  }
}

/** Submit a bug ticket (optional screenshot data URL). */
export async function submitBugReport(payload: BugReportPayload): Promise<{ id: string }> {
  if (!bugsConfigured()) {
    throw new BugsApiError('Bug reporting is not configured on this build.')
  }
  const res = await postJson('/api/tickets', {
    ...payload,
    platform: getPlatform(),
  })
  if (res.status >= 400) {
    throw new BugsApiError(
      typeof res.data.error === 'string' ? res.data.error : `Submit failed (${res.status})`,
    )
  }
  const ticket = res.data.ticket as { id?: string } | undefined
  if (!ticket?.id) throw new BugsApiError('Server did not return a ticket id.')
  return { id: ticket.id }
}

/** Capture the current UI as a JPEG data URL (best-effort). */
export async function captureUiScreenshot(): Promise<string | null> {
  try {
    const mod = await import('html2canvas')
    const html2canvas = mod.default
    const canvas = await html2canvas(document.documentElement, {
      useCORS: true,
      allowTaint: true,
      scale: Math.min(1, 720 / Math.max(window.innerWidth, 1)),
      logging: false,
      windowWidth: document.documentElement.scrollWidth,
      windowHeight: Math.min(document.documentElement.scrollHeight, 2400),
    })
    return canvas.toDataURL('image/jpeg', 0.72)
  } catch {
    return null
  }
}
