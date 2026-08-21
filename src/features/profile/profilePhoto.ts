import { useSyncExternalStore } from 'react'
import { captureItemPhoto } from '@/lib/photo'

const PHOTO_KEY = 'manticore.profile.photo.v1'

let cache: string | null | undefined
const listeners = new Set<() => void>()

function read(): string | null {
  if (cache === undefined) {
    try {
      cache = localStorage.getItem(PHOTO_KEY)
    } catch {
      cache = null
    }
  }
  return cache
}

function write(dataUrl: string | null): void {
  cache = dataUrl
  try {
    if (dataUrl) localStorage.setItem(PHOTO_KEY, dataUrl)
    else localStorage.removeItem(PHOTO_KEY)
  } catch {
    // Quota or privacy mode — ignore.
  }
  listeners.forEach((l) => l())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

/** Pick or capture a new profile photo. Returns true when saved. */
export async function pickProfilePhoto(): Promise<boolean> {
  const blob = await captureItemPhoto()
  if (!blob) return false
  write(await blobToDataUrl(blob))
  return true
}

export function clearProfilePhoto(): void {
  write(null)
}

export function useProfilePhoto(): string | null {
  return useSyncExternalStore(subscribe, read, () => null)
}
