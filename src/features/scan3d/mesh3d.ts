import { CapacitorHttp } from '@capacitor/core'
import { isNativePlatform } from '@/lib/platform'
import { effectiveDiamondBalance, spendDiamondsSecure } from '@/features/account/walletCloud'
import { confirmDiamondSpend } from '@/features/game/diamondConfirm'
import {
  MESH3D_COST_BASE,
  MESH3D_COST_PRO,
  MESH3D_MESHY_COST_BASE,
  MESH3D_MESHY_COST_PRO,
  mesh3dDiamondCost,
} from '@/features/game/economy'

/**
 * Pluggable AI mesh-generation providers. The orbit capture is sent to a
 * cloud model and comes back as a textured GLB stored on-device.
 *
 * - Manticore Cloud: our own fal.ai proxy — included with Pro, costs diamonds
 *   per model, zero key setup. Only offered when MANTICORE_3D_ENDPOINT is
 *   configured (see server/manticore-3d-proxy/).
 * - fal.ai (BYO key): Hunyuan3D multi-view — pay-per-use, no subscription.
 * - Meshy (BYO key): for users who already have a paid Meshy API plan.
 *
 * Native requests go through CapacitorHttp (bypasses WebView CORS); the web
 * dev build falls back to fetch. BYO keys live in localStorage only.
 */

export type Mesh3DProvider = 'manticore' | 'fal' | 'meshy'

export class Mesh3DError extends Error {}

/**
 * Manticore's 3D proxy (Cloudflare Worker in server/manticore-3d-proxy/).
 * LIVE. Blank this out to hide the Manticore provider entirely.
 * (Typed as `string`, not the literal, so the `!== ''` config guards stay valid.)
 */
export const MANTICORE_3D_ENDPOINT: string =
  'https://manticore-3d-proxy.manticoreassetengine.workers.dev'
/** Shared app key the worker checks (X-MAE-App). Set alongside the endpoint. */
export const MANTICORE_3D_APP_KEY: string =
  'BsSGocH7on8E9LhKyBXU4gfxqbZAPP2pVGm8zmjS54dS6Qq'

export interface ProviderInfo {
  id: Mesh3DProvider
  name: string
  blurb: string
  needsKey: boolean
  keyUrl?: string
  keyLabel?: string
  keyPlaceholder?: string
  steps: string[]
}

const ALL_PROVIDERS: ProviderInfo[] = [
  {
    id: 'manticore',
    name: 'Manticore Cloud',
    blurb: `No account, no key. Builds from ${MESH3D_COST_BASE} 💎 — ${MESH3D_COST_PRO} 💎 with Pro (which also drops diamonds monthly).`,
    needsKey: false,
    steps: [],
  },
  {
    id: 'fal',
    name: 'fal.ai · Hunyuan3D',
    blurb:
      'Bring your own key. Pay-per-use, no subscription — a textured model costs about 5¢.',
    needsKey: true,
    keyUrl: 'https://fal.ai/dashboard/keys',
    keyLabel: 'fal.ai API key',
    keyPlaceholder: 'key_id:key_secret',
    steps: [
      'Create a free account at fal.ai (billing → add a few dollars of credit)',
      'Dashboard → Keys → Add key — copy the WHOLE key (id:secret)',
      'Paste it below — it never leaves this device',
    ],
  },
  {
    id: 'meshy',
    name: 'Meshy',
    blurb: 'Requires a paid Meshy API plan. Use this only if you already have one.',
    needsKey: true,
    keyUrl: 'https://www.meshy.ai/api',
    keyLabel: 'Meshy API key',
    keyPlaceholder: 'msy_…',
    steps: [
      'Sign in at meshy.ai (API access needs a paid plan)',
      'Settings → API Keys → create a key',
      'Paste it below — it never leaves this device',
    ],
  },
]

export const MESH3D_PROVIDERS: ProviderInfo[] = ALL_PROVIDERS.filter(
  (p) => p.id !== 'manticore' || MANTICORE_3D_ENDPOINT !== '',
)

const PROVIDER_STORAGE = 'manticore.mesh3d.provider'
const KEY_STORAGE: Record<Mesh3DProvider, string> = {
  manticore: 'manticore.cloud3d.unused',
  fal: 'manticore.fal.apiKey',
  meshy: 'manticore.meshy.apiKey',
}

/**
 * Which AI engine Manticore Cloud uses for builds. Both are billed in
 * diamonds at the same rate; they produce different styles of mesh, so the
 * user can pick per their results.
 */
export type CloudEngine = 'fal' | 'meshy'
const ENGINE_STORAGE = 'manticore.cloud3d.engine'

export const CLOUD_ENGINES: { id: CloudEngine; name: string; blurb: string }[] = [
  {
    id: 'fal',
    name: 'Hunyuan3D',
    blurb: `Fast, great for boxy objects & furniture · ${MESH3D_COST_BASE} 💎 (${MESH3D_COST_PRO} Pro)`,
  },
  {
    id: 'meshy',
    name: 'Meshy',
    blurb: `Premium detail on organic shapes · ${MESH3D_MESHY_COST_BASE} 💎 (${MESH3D_MESHY_COST_PRO} Pro)`,
  },
]

export function getCloudEngine(): CloudEngine {
  try {
    if (localStorage.getItem(ENGINE_STORAGE) === 'meshy') return 'meshy'
  } catch {
    // storage unavailable
  }
  return 'fal'
}

export function setCloudEngine(engine: CloudEngine) {
  try {
    localStorage.setItem(ENGINE_STORAGE, engine)
  } catch {
    // storage unavailable
  }
}

const FAL_SUBMIT_URL = 'https://queue.fal.run/fal-ai/hunyuan3d/v2/multi-view'
const FAL_REQUESTS_BASE = 'https://queue.fal.run/fal-ai/hunyuan3d/requests'
const MESHY_API_BASE = 'https://api.meshy.ai/openapi/v1/multi-image-to-3d'

export function getMesh3DProvider(): Mesh3DProvider {
  try {
    const v = localStorage.getItem(PROVIDER_STORAGE)
    if (v === 'manticore' && MANTICORE_3D_ENDPOINT) return 'manticore'
    if (v === 'meshy') return 'meshy'
    if (v === 'fal') return 'fal'
  } catch {
    // storage unavailable
  }
  return MANTICORE_3D_ENDPOINT ? 'manticore' : 'fal'
}

export function setMesh3DProvider(provider: Mesh3DProvider) {
  try {
    localStorage.setItem(PROVIDER_STORAGE, provider)
  } catch {
    // storage unavailable
  }
}

/**
 * Clean up a pasted API key: surrounding whitespace/quotes and accidental
 * "Key " / "Bearer " prefixes from copying curl examples.
 */
export function normalizeApiKey(raw: string): string {
  return raw
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/^(key|bearer)\s+/i, '')
    .trim()
}

export function getProviderKey(provider: Mesh3DProvider): string {
  try {
    return localStorage.getItem(KEY_STORAGE[provider]) ?? ''
  } catch {
    return ''
  }
}

export function setProviderKey(provider: Mesh3DProvider, key: string) {
  const clean = normalizeApiKey(key)
  try {
    if (clean) localStorage.setItem(KEY_STORAGE[provider], clean)
    else localStorage.removeItem(KEY_STORAGE[provider])
  } catch {
    // storage unavailable
  }
}

/** Provider a stored task id belongs to. Unprefixed ids are legacy Meshy. */
export function taskProvider(taskId: string): Mesh3DProvider {
  if (taskId.startsWith('fal:')) return 'fal'
  if (taskId.startsWith('mae:')) return 'manticore'
  return 'meshy'
}

function rawTaskId(taskId: string): string {
  return taskId.replace(/^(fal|mae|meshy):/, '')
}

function blobToDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => resolve(reader.result as string)
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

/** Pull a human-readable message out of a provider error payload. */
function errorDetail(data: unknown): string {
  if (typeof data === 'string') return data.slice(0, 200)
  if (data && typeof data === 'object') {
    const o = data as Record<string, unknown>
    for (const k of ['detail', 'message', 'error']) {
      const v = o[k]
      if (typeof v === 'string' && v) return v.slice(0, 200)
      if (Array.isArray(v) && v.length) return JSON.stringify(v).slice(0, 200)
    }
  }
  const s = JSON.stringify(data ?? '')
  return s === '{}' || s === '""' ? '' : s.slice(0, 200)
}

async function rawRequest(opts: {
  method: 'GET' | 'POST'
  url: string
  headers: Record<string, string>
  body?: unknown
}): Promise<{ status: number; data: unknown }> {
  if (isNativePlatform()) {
    const res = await CapacitorHttp.request({
      method: opts.method,
      url: opts.url,
      headers: { ...opts.headers, 'Content-Type': 'application/json' },
      data: opts.body,
    })
    return { status: res.status, data: res.data }
  }
  const res = await fetch(opts.url, {
    method: opts.method,
    headers: { ...opts.headers, 'Content-Type': 'application/json' },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  })
  return { status: res.status, data: await res.json().catch(() => ({})) }
}

export async function request<T>(opts: {
  method: 'GET' | 'POST'
  url: string
  headers: Record<string, string>
  body?: unknown
}): Promise<T> {
  const { status, data } = await rawRequest(opts)
  if (status >= 400) {
    const detail = errorDetail(data)
    if (status === 401 || status === 403) {
      throw new Mesh3DError(
        `Key rejected (${status})${detail ? `: ${detail}` : ''} — check the full key in ⚙️ 3D provider settings.`,
      )
    }
    if (status === 402) {
      throw new Mesh3DError(
        `Out of credits${detail ? `: ${detail}` : ''} — top up your provider account.`,
      )
    }
    throw new Mesh3DError(`Provider error ${status}${detail ? `: ${detail}` : ''}`)
  }
  return data as T
}

/**
 * Cheap auth check that never spends credits: hit an authenticated endpoint
 * with a bogus task id. Auth failures → invalid; 404/422 → key works.
 */
export async function testProviderKey(
  provider: Mesh3DProvider,
  key: string,
): Promise<{ ok: boolean; message: string }> {
  const clean = normalizeApiKey(key)
  if (!clean) return { ok: false, message: 'Enter a key first.' }
  try {
    if (provider === 'fal') {
      if (!clean.includes(':')) {
        return {
          ok: false,
          message:
            'fal keys look like "id:secret" — make sure you copied the whole thing, not just one half.',
        }
      }
      const { status, data } = await rawRequest({
        method: 'GET',
        url: `${FAL_REQUESTS_BASE}/00000000-0000-0000-0000-000000000000/status`,
        headers: { Authorization: `Key ${clean}` },
      })
      if (status === 401 || status === 403) {
        const detail = errorDetail(data)
        return { ok: false, message: `fal.ai says: ${detail || `rejected (${status})`}` }
      }
      return { ok: true, message: '✓ Key works! fal.ai accepted it.' }
    }
    if (provider === 'meshy') {
      const { status, data } = await rawRequest({
        method: 'GET',
        url: `${MESHY_API_BASE}?page_size=1`,
        headers: { Authorization: `Bearer ${clean}` },
      })
      if (status === 401 || status === 403) {
        const detail = errorDetail(data)
        return { ok: false, message: `Meshy says: ${detail || `rejected (${status})`}` }
      }
      return { ok: true, message: '✓ Key works! Meshy accepted it.' }
    }
    return { ok: true, message: 'Manticore Cloud needs no key.' }
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? `Network error: ${err.message}` : 'Network error.',
    }
  }
}

export interface MeshTaskState {
  status: 'PENDING' | 'IN_PROGRESS' | 'SUCCEEDED' | 'FAILED'
  /** Percent complete, or null when the provider doesn't report one. */
  progress: number | null
  glbUrl: string | null
  error: string | null
}

/** Map orbit frames to the three views Hunyuan3D wants. */
function orbitViews(frames: Blob[]): [Blob, Blob, Blob] {
  const n = frames.length
  return [frames[0]!, frames[Math.floor(n / 2) % n]!, frames[Math.floor(n / 4) % n]!]
}

/* ------------------------------- fal.ai -------------------------------- */

async function falCreate(frames: Blob[], key: string): Promise<string> {
  const [front_image_url, back_image_url, left_image_url] = await Promise.all(
    orbitViews(frames).map(blobToDataUri),
  ) as [string, string, string]

  const data = await request<{ request_id?: string }>({
    method: 'POST',
    url: FAL_SUBMIT_URL,
    headers: { Authorization: `Key ${key}` },
    body: { front_image_url, back_image_url, left_image_url, textured_mesh: true },
  })
  if (!data.request_id) throw new Mesh3DError('fal.ai did not return a request id.')
  return data.request_id
}

async function falPoll(requestId: string, key: string): Promise<MeshTaskState> {
  const headers = { Authorization: `Key ${key}` }
  const status = await request<{ status: string }>({
    method: 'GET',
    url: `${FAL_REQUESTS_BASE}/${requestId}/status`,
    headers,
  })

  if (status.status === 'IN_QUEUE') {
    return { status: 'PENDING', progress: null, glbUrl: null, error: null }
  }
  if (status.status !== 'COMPLETED') {
    return { status: 'IN_PROGRESS', progress: null, glbUrl: null, error: null }
  }

  try {
    const result = await request<{ model_mesh?: { url?: string } }>({
      method: 'GET',
      url: `${FAL_REQUESTS_BASE}/${requestId}`,
      headers,
    })
    const url = result.model_mesh?.url
    if (url) return { status: 'SUCCEEDED', progress: 100, glbUrl: url, error: null }
    return {
      status: 'FAILED',
      progress: null,
      glbUrl: null,
      error: 'Generation finished without a model — try a cleaner capture.',
    }
  } catch (err) {
    return {
      status: 'FAILED',
      progress: null,
      glbUrl: null,
      error: err instanceof Mesh3DError ? err.message : 'Generation failed.',
    }
  }
}

/* --------------------------- Manticore Cloud --------------------------- */

export function maeHeaders(): Record<string, string> {
  return { 'X-MAE-App': MANTICORE_3D_APP_KEY }
}

async function manticoreCreate(frames: Blob[]): Promise<string> {
  const [front, back, left] = await Promise.all(
    orbitViews(frames).map(blobToDataUri),
  ) as [string, string, string]

  const data = await request<{ request_id?: string }>({
    method: 'POST',
    url: `${MANTICORE_3D_ENDPOINT}/api/3d/submit`,
    headers: maeHeaders(),
    body: { front, back, left, engine: getCloudEngine() },
  })
  if (!data.request_id) throw new Mesh3DError('Manticore Cloud did not return a task id.')
  return data.request_id
}

async function manticorePoll(requestId: string): Promise<MeshTaskState> {
  const data = await request<{ status: string; url?: string; error?: string }>({
    method: 'GET',
    url: `${MANTICORE_3D_ENDPOINT}/api/3d/status/${requestId}`,
    headers: maeHeaders(),
  })
  if (data.status === 'COMPLETED' && data.url) {
    return { status: 'SUCCEEDED', progress: 100, glbUrl: data.url, error: null }
  }
  if (data.status === 'FAILED') {
    return {
      status: 'FAILED',
      progress: null,
      glbUrl: null,
      error: data.error ?? 'Generation failed — try a cleaner capture.',
    }
  }
  return {
    status: data.status === 'IN_QUEUE' ? 'PENDING' : 'IN_PROGRESS',
    progress: null,
    glbUrl: null,
    error: null,
  }
}

/* -------------------------------- Meshy -------------------------------- */

async function meshyCreate(frames: Blob[], key: string): Promise<string> {
  // Up to 4 evenly spaced angles (Meshy's maximum).
  const count = Math.min(4, frames.length)
  const picks: Blob[] = []
  for (let i = 0; i < count; i++) {
    picks.push(frames[Math.floor((i * frames.length) / count)]!)
  }
  const image_urls = await Promise.all(picks.map(blobToDataUri))

  const data = await request<{ result: string }>({
    method: 'POST',
    url: MESHY_API_BASE,
    headers: { Authorization: `Bearer ${key}` },
    body: { image_urls, should_texture: true, target_formats: ['glb'] },
  })
  if (!data.result) throw new Mesh3DError('Meshy did not return a task id.')
  return data.result
}

async function meshyPoll(taskId: string, key: string): Promise<MeshTaskState> {
  const data = await request<{
    status: 'PENDING' | 'IN_PROGRESS' | 'SUCCEEDED' | 'FAILED' | 'CANCELED'
    progress?: number
    model_urls?: { glb?: string }
    task_error?: { message?: string }
  }>({
    method: 'GET',
    url: `${MESHY_API_BASE}/${taskId}`,
    headers: { Authorization: `Bearer ${key}` },
  })

  if (data.status === 'FAILED' || data.status === 'CANCELED') {
    return {
      status: 'FAILED',
      progress: null,
      glbUrl: null,
      error: data.task_error?.message ?? 'Generation failed — try a new capture.',
    }
  }
  return {
    status: data.status,
    progress: data.progress ?? null,
    glbUrl: data.model_urls?.glb || null,
    error: null,
  }
}

/* ------------------------------ public API ----------------------------- */

/**
 * Start a mesh-generation task with the active provider. Returns a
 * provider-prefixed task id suitable for persistence and later resume.
 * Manticore Cloud builds charge diamonds (only after a successful submit).
 */
export async function createMesh3DTask(frames: Blob[]): Promise<string> {
  if (frames.length === 0) throw new Mesh3DError('No capture frames available.')
  const provider = getMesh3DProvider()

  if (provider === 'manticore') {
    const engine = getCloudEngine()
    const cost = mesh3dDiamondCost(undefined, engine)
    if (effectiveDiamondBalance() < cost) {
      throw new Mesh3DError(
        `You need ${cost} 💎 for a cloud build — grab a pack in the Coin Store or go Pro for the discount + monthly drop.`,
      )
    }
    if (
      !(await confirmDiamondSpend(
        cost,
        `Build an AI 3D model from this scan (${engine === 'meshy' ? 'Meshy' : 'Hunyuan3D'} engine)`,
      ))
    ) {
      throw new Mesh3DError('Cancelled — no diamonds were spent.')
    }
    const id = await manticoreCreate(frames)
    if (!(await spendDiamondsSecure(cost))) {
      throw new Mesh3DError('Could not charge diamonds — check your balance.')
    }
    return `mae:${id}`
  }

  const key = getProviderKey(provider)
  if (!key) throw new Mesh3DError('No API key configured.')
  if (provider === 'fal') return `fal:${await falCreate(frames, key)}`
  return `meshy:${await meshyCreate(frames, key)}`
}

/** One status poll. Resolves the provider (and its key) from the task id. */
export async function pollMesh3DTask(taskId: string): Promise<MeshTaskState> {
  const provider = taskProvider(taskId)
  if (provider === 'manticore') return manticorePoll(rawTaskId(taskId))
  const key = getProviderKey(provider)
  if (!key) {
    throw new Mesh3DError(
      `${provider === 'fal' ? 'fal.ai' : 'Meshy'} API key missing — open ⚙️ 3D provider settings.`,
    )
  }
  return provider === 'fal'
    ? falPoll(rawTaskId(taskId), key)
    : meshyPoll(rawTaskId(taskId), key)
}

/** Download the finished GLB as a Blob (CORS-free on native). */
export async function downloadGlb(url: string): Promise<Blob> {
  if (isNativePlatform()) {
    const res = await CapacitorHttp.request({
      method: 'GET',
      url,
      responseType: 'blob', // native returns base64 in res.data
    })
    if (res.status >= 400) throw new Mesh3DError(`Model download failed (${res.status}).`)
    const base64 = String(res.data)
    const bin = atob(base64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new Blob([bytes], { type: 'model/gltf-binary' })
  }
  const res = await fetch(url)
  if (!res.ok) throw new Mesh3DError(`Model download failed (${res.status}).`)
  return res.blob()
}
