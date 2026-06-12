import { CapacitorHttp } from '@capacitor/core'
import { isNativePlatform } from '@/lib/platform'

/**
 * Meshy multi-image-to-3D client: turns the orbit capture into a real,
 * textured GLB mesh (cloud photogrammetry-style AI reconstruction).
 *
 * Native requests go through CapacitorHttp (bypasses WebView CORS); the web
 * dev build falls back to fetch. The user supplies their own API key, stored
 * locally — nothing else ever leaves the device.
 */

const API_BASE = 'https://api.meshy.ai/openapi/v1/multi-image-to-3d'
const KEY_STORAGE = 'manticore.meshy.apiKey'

export class MeshyError extends Error {}

export function getMeshyKey(): string {
  try {
    return localStorage.getItem(KEY_STORAGE) ?? ''
  } catch {
    return ''
  }
}

export function setMeshyKey(key: string) {
  try {
    if (key.trim()) localStorage.setItem(KEY_STORAGE, key.trim())
    else localStorage.removeItem(KEY_STORAGE)
  } catch {
    // storage unavailable
  }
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
  key: string
  body?: unknown
}): Promise<T> {
  if (isNativePlatform()) {
    const res = await CapacitorHttp.request({
      method: opts.method,
      url: opts.url,
      headers: {
        Authorization: `Bearer ${opts.key}`,
        'Content-Type': 'application/json',
      },
      data: opts.body,
    })
    if (res.status === 401 || res.status === 403) {
      throw new MeshyError('Meshy rejected the API key. Check it in the setup dialog.')
    }
    if (res.status === 402) {
      throw new MeshyError('Your Meshy account is out of credits.')
    }
    if (res.status >= 400) {
      throw new MeshyError(`Meshy error ${res.status}: ${JSON.stringify(res.data).slice(0, 200)}`)
    }
    return res.data as T
  }

  const res = await fetch(opts.url, {
    method: opts.method,
    headers: {
      Authorization: `Bearer ${opts.key}`,
      'Content-Type': 'application/json',
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  })
  if (res.status === 401 || res.status === 403) {
    throw new MeshyError('Meshy rejected the API key. Check it in the setup dialog.')
  }
  if (res.status === 402) {
    throw new MeshyError('Your Meshy account is out of credits.')
  }
  if (!res.ok) {
    throw new MeshyError(`Meshy error ${res.status}: ${(await res.text()).slice(0, 200)}`)
  }
  return (await res.json()) as T
}

/**
 * Start a mesh-generation task from orbit frames. Sends up to 4 evenly
 * spaced angles (Meshy's maximum). Returns the task id.
 */
export async function createMeshTask(frames: Blob[], key: string): Promise<string> {
  if (frames.length === 0) throw new MeshyError('No capture frames available.')
  // Evenly spaced picks across the orbit: front / sides / back coverage.
  const count = Math.min(4, frames.length)
  const picks: Blob[] = []
  for (let i = 0; i < count; i++) {
    picks.push(frames[Math.floor((i * frames.length) / count)]!)
  }
  const image_urls = await Promise.all(picks.map(blobToDataUri))

  const data = await request<{ result: string }>({
    method: 'POST',
    url: API_BASE,
    key,
    body: {
      image_urls,
      should_texture: true,
      target_formats: ['glb'],
    },
  })
  if (!data.result) throw new MeshyError('Meshy did not return a task id.')
  return data.result
}

export interface MeshTaskState {
  status: 'PENDING' | 'IN_PROGRESS' | 'SUCCEEDED' | 'FAILED' | 'CANCELED'
  progress: number
  glbUrl: string | null
  error: string | null
}

/** One status poll of a mesh task. */
export async function pollMeshTask(taskId: string, key: string): Promise<MeshTaskState> {
  const data = await request<{
    status: MeshTaskState['status']
    progress?: number
    model_urls?: { glb?: string }
    task_error?: { message?: string }
  }>({ method: 'GET', url: `${API_BASE}/${taskId}`, key })

  return {
    status: data.status,
    progress: data.progress ?? 0,
    glbUrl: data.model_urls?.glb || null,
    error: data.task_error?.message ?? null,
  }
}

/** Download the finished GLB as a Blob (CORS-free on native). */
export async function downloadGlb(url: string): Promise<Blob> {
  if (isNativePlatform()) {
    const res = await CapacitorHttp.request({
      method: 'GET',
      url,
      responseType: 'blob', // native returns base64 in res.data
    })
    if (res.status >= 400) throw new MeshyError(`Model download failed (${res.status}).`)
    const base64 = String(res.data)
    const bin = atob(base64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new Blob([bytes], { type: 'model/gltf-binary' })
  }
  const res = await fetch(url)
  if (!res.ok) throw new MeshyError(`Model download failed (${res.status}).`)
  return res.blob()
}
