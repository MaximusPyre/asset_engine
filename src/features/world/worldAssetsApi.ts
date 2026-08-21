import { ACCOUNTS_ENDPOINT } from '@/features/account/config'
import { accountFetch } from '@/features/account/cloudApi'
import { readSession } from '@/features/account/session'
import type { PlaceholderKind, WorldAsset } from '@/types'

export interface WorldAssetMeta {
  id: string
  buildingId: string
  kind: PlaceholderKind
  prompt: string
  createdAt: string
  updatedAt: string
}

export async function uploadWorldAsset(input: {
  buildingId: string
  kind: PlaceholderKind
  prompt: string
  glb: Blob
  id?: string
}): Promise<WorldAssetMeta> {
  const form = new FormData()
  form.append('buildingId', input.buildingId)
  form.append('kind', input.kind)
  form.append('prompt', input.prompt)
  if (input.id) form.append('id', input.id)
  form.append('file', input.glb, 'asset.glb')

  const token = readSession()?.token
  const res = await fetch(`${ACCOUNTS_ENDPOINT.replace(/\/$/, '')}/api/world-assets`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  })
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string }
    throw new Error(err.error ?? `upload_failed_${res.status}`)
  }
  return (await res.json()) as WorldAssetMeta
}

export async function downloadWorldAsset(id: string): Promise<Blob> {
  const res = await accountFetch(`/api/world-assets/${id}`, { binary: true })
  if (!res.ok) throw new Error('download_failed')
  return res.blob()
}

export async function listWorldAssets(buildingId: string): Promise<WorldAssetMeta[]> {
  const res = await accountFetch(`/api/world-assets?buildingId=${encodeURIComponent(buildingId)}`)
  if (!res.ok) {
    if (res.status === 404) return []
    throw new Error('list_failed')
  }
  const data = (await res.json()) as { assets?: WorldAssetMeta[] }
  return data.assets ?? []
}

export async function syncWorldAssetLocally(meta: WorldAssetMeta, blob: Blob): Promise<WorldAsset> {
  const { worldAssetsRepo } = await import('@/db/repositories/worldPlaceholders')
  return worldAssetsRepo.upsert({
    id: meta.id,
    buildingId: meta.buildingId,
    kind: meta.kind,
    prompt: meta.prompt,
    model3d: blob,
  })
}
