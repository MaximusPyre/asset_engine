import { CapacitorHttp } from '@capacitor/core'
import { isNativePlatform } from '@/lib/platform'
import { parseTour, type TourFile } from './tour'

/**
 * Manticore Tours cloud: publish a tour, get a 6-char visit code anyone can
 * enter. Backed by server/manticore-tours (Cloudflare Worker + KV).
 *
 * Until the worker is deployed (set the two constants below), the app falls
 * back to file sharing only and the Visit page says codes are coming online.
 */
export const TOURS_ENDPOINT = 'https://manticore-tours.manticoreassetengine.workers.dev'
export const TOURS_APP_KEY = 'Md95qEy95dAk3Bk9vw4pXrWvqNWS7ETvYRXT6LfCutW7FTq'

export const toursCloudEnabled = () => Boolean(TOURS_ENDPOINT)

export class TourCloudError extends Error {}

interface HttpResult {
  status: number
  data: { code?: string; tour?: unknown; error?: string }
}

async function request(method: 'GET' | 'POST', path: string, body?: unknown): Promise<HttpResult> {
  const url = `${TOURS_ENDPOINT}${path}`
  const headers = { 'Content-Type': 'application/json', 'X-MAE-App': TOURS_APP_KEY }
  if (isNativePlatform()) {
    const res = await CapacitorHttp.request({ method, url, headers, data: body })
    return { status: res.status, data: res.data }
  }
  const res = await fetch(url, {
    method,
    headers,
    body: body == null ? undefined : JSON.stringify(body),
  })
  return { status: res.status, data: await res.json().catch(() => ({})) }
}

/** Upload a tour; resolves to its visit code (e.g. "HX7K2P"). */
export async function publishTour(tour: TourFile): Promise<string> {
  if (!toursCloudEnabled()) {
    throw new TourCloudError('Tour codes are not online yet — share the tour file instead.')
  }
  const res = await request('POST', '/api/tours', tour)
  if (res.status === 413) {
    throw new TourCloudError('This tour is too large to publish — share it as a file instead.')
  }
  if (res.status >= 400 || !res.data.code) {
    throw new TourCloudError(res.data.error ?? 'Publishing failed — try again.')
  }
  return res.data.code
}

/** Download a tour by visit code. */
export async function fetchTour(code: string): Promise<TourFile> {
  if (!toursCloudEnabled()) {
    throw new TourCloudError('Tour codes are not online yet — import a tour file instead.')
  }
  const clean = code.replace(/[^a-z0-9]/gi, '').toUpperCase()
  if (clean.length < 4) throw new TourCloudError('Enter the full visit code.')
  const res = await request('GET', `/api/tours/${clean}`)
  if (res.status === 404) {
    throw new TourCloudError('No tour found for that code — it may have expired.')
  }
  if (res.status >= 400) {
    throw new TourCloudError(res.data.error ?? 'Could not fetch that tour.')
  }
  return parseTour(JSON.stringify(res.data.tour ?? res.data))
}
