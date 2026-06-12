import { CapacitorHttp } from '@capacitor/core'
import { isNativePlatform } from '@/lib/platform'

/**
 * Pluggable AI mesh-generation providers. The orbit capture is sent to a
 * cloud model and comes back as a textured GLB stored on-device.
 *
 * - fal.ai (default): Hunyuan3D multi-view — pay-per-use, no subscription,
 *   free trial credits, ~$0.05 per textured model.
 * - Meshy: kept for users who already have an API plan there.
 *
 * Native requests go through CapacitorHttp (bypasses WebView CORS); the web
 * dev build falls back to fetch. Keys are BYO and stored in localStorage —
 * nothing else ever leaves the device.
 */

export type Mesh3DProvider = 'fal' | 'meshy'

export class Mesh3DError extends Error {}

export interface ProviderInfo {
  id: Mesh3DProvider
  name: string
  blurb: string
  keyUrl: string
  keyLabel: string
  keyPlaceholder: string
  steps: string[]
}

export const MESH3D_PROVIDERS: ProviderInfo[] = [
  {
    id: 'fal',
    name: 'fal.ai · Hunyuan3D',
    blurb:
      'Pay-per-use, no subscription. New accounts get free trial credits; after that a textured model costs about 5¢.',
    keyUrl: 'https://fal.ai/dashboard/keys',
    keyLabel: 'fal.ai API key',
    keyPlaceholder: 'key_id:key_secret',
    steps: [
      'Create a free account at fal.ai',
      'Dashboard → Keys → Add key',
      'Paste it below — it never leaves this device',
    ],
  },
  {
    id: 'meshy',
    name: 'Meshy',
    blurb: 'Requires a paid Meshy API plan. Use this only if you already have one.',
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

const PROVIDER_STORAGE = 'manticore.mesh3d.provider'
const KEY_STORAGE: Record<Mesh3DProvider, string> = {
  fal: 'manticore.fal.apiKey',
  meshy: 'manticore.meshy.apiKey',
}

const FAL_SUBMIT_URL = 'https://queue.fal.run/fal-ai/hunyuan3d/v2/multi-view'
const FAL_REQUESTS_BASE = 'https://queue.fal.run/fal-ai/hunyuan3d/requests'
const MESHY_API_BASE = 'https://api.meshy.ai/openapi/v1/multi-image-to-3d'

export function getMesh3DProvider(): Mesh3DProvider {
  try {
    const v = localStorage.getItem(PROVIDER_STORAGE)
    return v === 'meshy' ? 'meshy' : 'fal'
  } catch {
    return 'fal'
  }
}

export function setMesh3DProvider(provider: Mesh3DProvider) {
  try {
    localStorage.setItem(PROVIDER_STORAGE, provider)
  } catch {
    // storage unavailable
  }
}

export function getProviderKey(provider: Mesh3DProvider): string {
  try {
    return localStorage.getItem(KEY_STORAGE[provider]) ?? ''
  } catch {
    return ''
  }
}

export function setProviderKey(provider: Mesh3DProvider, key: string) {
  try {
    if (key.trim()) localStorage.setItem(KEY_STORAGE[provider], key.trim())
    else localStorage.removeItem(KEY_STORAGE[provider])
  } catch {
    // storage unavailable
  }
}

/** Provider a stored task id belongs to. Unprefixed ids are legacy Meshy. */
export function taskProvider(taskId: string): Mesh3DProvider {
  return taskId.startsWith('fal:') ? 'fal' : 'meshy'
}

function rawTaskId(taskId: string): string {
  return taskId.replace(/^(fal|meshy):/, '')
}

function blobToDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => resolve(reader.result as string)
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

async function request<T>(opts: {
  method: 'GET' | 'POST'
  url: string
  authHeader: string
  body?: unknown
}): Promise<T> {
  let status: number
  let data: unknown
  if (isNativePlatform()) {
    const res = await CapacitorHttp.request({
      method: opts.method,
      url: opts.url,
      headers: {
        Authorization: opts.authHeader,
        'Content-Type': 'application/json',
      },
      data: opts.body,
    })
    status = res.status
    data = res.data
  } else {
    const res = await fetch(opts.url, {
      method: opts.method,
      headers: {
        Authorization: opts.authHeader,
        'Content-Type': 'application/json',
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    })
    status = res.status
    data = await res.json().catch(() => ({}))
  }

  if (status === 401 || status === 403) {
    throw new Mesh3DError('The API key was rejected. Check it in the 3D setup dialog.')
  }
  if (status === 402) {
    throw new Mesh3DError('Your account is out of credits — top up and try again.')
  }
  if (status >= 400) {
    throw new Mesh3DError(`Provider error ${status}: ${JSON.stringify(data).slice(0, 200)}`)
  }
  return data as T
}

export interface MeshTaskState {
  status: 'PENDING' | 'IN_PROGRESS' | 'SUCCEEDED' | 'FAILED'
  /** Percent complete, or null when the provider doesn't report one. */
  progress: number | null
  glbUrl: string | null
  error: string | null
}

/* ------------------------------- fal.ai -------------------------------- */

async function falCreate(frames: Blob[], key: string): Promise<string> {
  // Orbit order means index 0 ≈ front, halfway ≈ back, quarter ≈ side.
  const n = frames.length
  const front = frames[0]!
  const back = frames[Math.floor(n / 2) % n]!
  const left = frames[Math.floor(n / 4) % n]!
  const [front_image_url, back_image_url, left_image_url] = await Promise.all(
    [front, back, left].map(blobToDataUri),
  )

  const data = await request<{ request_id?: string }>({
    method: 'POST',
    url: FAL_SUBMIT_URL,
    authHeader: `Key ${key}`,
    body: {
      front_image_url,
      back_image_url,
      left_image_url,
      textured_mesh: true,
    },
  })
  if (!data.request_id) throw new Mesh3DError('fal.ai did not return a request id.')
  return data.request_id
}

async function falPoll(requestId: string, key: string): Promise<MeshTaskState> {
  const status = await request<{ status: string }>({
    method: 'GET',
    url: `${FAL_REQUESTS_BASE}/${requestId}/status`,
    authHeader: `Key ${key}`,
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
      authHeader: `Key ${key}`,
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
    authHeader: `Bearer ${key}`,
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
  }>({ method: 'GET', url: `${MESHY_API_BASE}/${taskId}`, authHeader: `Bearer ${key}` })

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
 */
export async function createMesh3DTask(frames: Blob[]): Promise<string> {
  if (frames.length === 0) throw new Mesh3DError('No capture frames available.')
  const provider = getMesh3DProvider()
  const key = getProviderKey(provider)
  if (!key) throw new Mesh3DError('No API key configured.')
  if (provider === 'fal') return `fal:${await falCreate(frames, key)}`
  return `meshy:${await meshyCreate(frames, key)}`
}

/** One status poll. Resolves the provider (and its key) from the task id. */
export async function pollMesh3DTask(taskId: string): Promise<MeshTaskState> {
  const provider = taskProvider(taskId)
  const key = getProviderKey(provider)
  if (!key) {
    throw new Mesh3DError(
      `${provider === 'fal' ? 'fal.ai' : 'Meshy'} API key missing — open the 3D setup dialog.`,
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
