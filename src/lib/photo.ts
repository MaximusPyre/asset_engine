import { Camera, CameraResultType, CameraSource } from '@capacitor/camera'
import { isNativePlatform } from './platform'

/** Max stored image dimension (px) - keeps the local DB small. */
const MAX_DIMENSION = 1024

/**
 * Capture or pick an item photo. Uses the native camera/gallery picker on
 * Android and a file input on the web. Returns a downscaled JPEG blob, or null
 * if the user cancelled.
 */
export async function captureItemPhoto(): Promise<Blob | null> {
  if (isNativePlatform()) {
    try {
      const photo = await Camera.getPhoto({
        quality: 80,
        allowEditing: false,
        resultType: CameraResultType.DataUrl,
        source: CameraSource.Prompt,
        width: MAX_DIMENSION,
      })
      if (!photo.dataUrl) return null
      const blob = await (await fetch(photo.dataUrl)).blob()
      return downscaleImage(blob)
    } catch {
      // User cancelled or permission denied.
      return null
    }
  }
  return pickFileImage({ capture: true })
}

/** Take a single photo with the camera (no gallery prompt). */
export async function takeItemPhoto(): Promise<Blob | null> {
  if (isNativePlatform()) {
    try {
      const photo = await Camera.getPhoto({
        quality: 80,
        allowEditing: false,
        resultType: CameraResultType.DataUrl,
        source: CameraSource.Camera,
        width: MAX_DIMENSION,
      })
      if (!photo.dataUrl) return null
      const blob = await (await fetch(photo.dataUrl)).blob()
      return downscaleImage(blob)
    } catch {
      return null
    }
  }
  return pickFileImage({ capture: true })
}

/** Pick one or more gallery photos. Returns downscaled JPEGs (possibly empty). */
export async function pickItemPhotos(limit = 6): Promise<Blob[]> {
  if (limit <= 0) return []
  if (isNativePlatform()) {
    try {
      const result = await Camera.pickImages({
        quality: 80,
        width: MAX_DIMENSION,
        limit,
      })
      const out: Blob[] = []
      for (const photo of result.photos ?? []) {
        try {
          const src = photo.webPath
          if (!src) continue
          const blob = await (await fetch(src)).blob()
          out.push(await downscaleImage(blob))
        } catch {
          // skip a single failed photo
        }
      }
      return out
    } catch {
      const one = await captureItemPhoto()
      return one ? [one] : []
    }
  }
  return pickFileImages(limit)
}

function pickFileImage(options?: { capture?: boolean }): Promise<Blob | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    if (options?.capture) input.capture = 'environment'
    input.onchange = async () => {
      const file = input.files?.[0]
      resolve(file ? await downscaleImage(file) : null)
    }
    // If the dialog is dismissed there is no reliable cancel event; that's fine.
    input.click()
  })
}

function pickFileImages(limit: number): Promise<Blob[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.multiple = limit > 1
    input.onchange = async () => {
      const files = Array.from(input.files ?? []).slice(0, limit)
      const blobs: Blob[] = []
      for (const file of files) {
        blobs.push(await downscaleImage(file))
      }
      resolve(blobs)
    }
    input.click()
  })
}

/** Downscale and re-encode an image blob to keep storage compact. */
export async function downscaleImage(
  blob: Blob,
  max = MAX_DIMENSION,
): Promise<Blob> {
  const bitmap = await createImageBitmap(blob)
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
  const width = Math.round(bitmap.width * scale)
  const height = Math.round(bitmap.height * scale)

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    bitmap.close()
    return blob
  }
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()

  return new Promise((resolve) => {
    canvas.toBlob(
      (out) => resolve(out ?? blob),
      'image/jpeg',
      0.85,
    )
  })
}

/**
 * Remove the background from an image, running fully on-device. The model
 * (~40MB) is downloaded on first use; this is the only feature that needs a
 * network connection once. Returns a transparent PNG blob.
 */
export async function removeImageBackground(blob: Blob): Promise<Blob> {
  // Lazy-loaded so the heavy library never enters the main bundle.
  const { removeBackground } = await import('@imgly/background-removal')
  return removeBackground(blob, { output: { format: 'image/png' } })
}

/** Crop rectangle in source-image pixels. */
export interface ImageCrop {
  x: number
  y: number
  w: number
  h: number
}

function encodeBlob(
  canvas: HTMLCanvasElement,
  source: Blob,
  fallback: Blob,
): Promise<Blob> {
  const png = source.type.includes('png') || source.type.includes('webp')
  return new Promise((resolve) => {
    canvas.toBlob(
      (out) => resolve(out ?? fallback),
      png ? 'image/png' : 'image/jpeg',
      png ? undefined : 0.9,
    )
  })
}

/** Crop an image blob to the given pixel rectangle. Preserves PNG transparency. */
export async function cropImage(blob: Blob, crop: ImageCrop): Promise<Blob> {
  const bitmap = await createImageBitmap(blob)
  const sx = Math.max(0, Math.round(crop.x))
  const sy = Math.max(0, Math.round(crop.y))
  const sw = Math.max(1, Math.min(Math.round(crop.w), bitmap.width - sx))
  const sh = Math.max(1, Math.min(Math.round(crop.h), bitmap.height - sy))
  const canvas = document.createElement('canvas')
  canvas.width = sw
  canvas.height = sh
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    bitmap.close()
    return blob
  }
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh)
  bitmap.close()
  return encodeBlob(canvas, blob, blob)
}

/** Rotate an image 90° clockwise. Preserves PNG transparency. */
export async function rotateImageClockwise(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.height
  canvas.height = bitmap.width
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    bitmap.close()
    return blob
  }
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate(Math.PI / 2)
  ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2)
  bitmap.close()
  return encodeBlob(canvas, blob, blob)
}
