import { CapacitorHttp } from '@capacitor/core'
import { isNativePlatform } from '@/lib/platform'
import { parsePrintPack, type PrintPack } from './types'

/**
 * Print Station cloud — Pro users publish label manifests, enter the code on a PC
 * browser, and print to a wired thermal printer (no DroidPrint/CUPS Link).
 *
 * Deploy server/manticore-print-station, then set the constants below.
 */
export const PRINT_STATION_ENDPOINT =
  'https://manticore-print-station.manticoreassetengine.workers.dev'
export const PRINT_STATION_APP_KEY = 'Md95qEy95dAk3Bk9vw4pXrWvqNWS7ETvYRXT6LfCutW7FTq'

export const printStationCloudEnabled = () => Boolean(PRINT_STATION_ENDPOINT)

export class PrintStationCloudError extends Error {}

interface HttpResult {
  status: number
  data: { code?: string; pack?: unknown; error?: string }
}

async function request(
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
  auth = false,
): Promise<HttpResult> {
  const url = `${PRINT_STATION_ENDPOINT}${path}`
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (auth) headers['X-MAE-App'] = PRINT_STATION_APP_KEY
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

/** Upload a print pack; resolves to a 6-char code (e.g. "PL8K2M"). */
export async function publishPrintPack(pack: PrintPack): Promise<string> {
  if (!printStationCloudEnabled()) {
    throw new PrintStationCloudError('Print station is not online yet.')
  }
  if (pack.labels.length > 500) {
    throw new PrintStationCloudError('Too many labels — max 500 per pack.')
  }
  const res = await request('POST', '/api/print-packs', pack, true)
  if (res.status === 413) {
    throw new PrintStationCloudError('Print pack too large — select fewer containers.')
  }
  if (res.status >= 400 || !res.data.code) {
    throw new PrintStationCloudError(res.data.error ?? 'Publishing failed — try again.')
  }
  return res.data.code
}

/** Download a print pack by code (no auth — code is the secret). */
export async function fetchPrintPack(code: string): Promise<PrintPack> {
  if (!printStationCloudEnabled()) {
    throw new PrintStationCloudError('Print station is not online yet.')
  }
  const clean = code.replace(/[^a-z0-9]/gi, '').toUpperCase()
  if (clean.length < 4) throw new PrintStationCloudError('Enter the full print code.')
  const res = await request('GET', `/api/print-packs/${clean}`)
  if (res.status === 404) {
    throw new PrintStationCloudError('No pack found — it may have expired (24 h).')
  }
  if (res.status >= 400) {
    throw new PrintStationCloudError(res.data.error ?? 'Could not fetch that pack.')
  }
  return parsePrintPack(res.data.pack ?? res.data)
}

/** URL to open on a PC browser (worker-hosted print UI). */
export function printStationUrl(code?: string): string {
  const base = PRINT_STATION_ENDPOINT.replace(/\/$/, '')
  return code ? `${base}/?code=${encodeURIComponent(code)}` : `${base}/`
}
