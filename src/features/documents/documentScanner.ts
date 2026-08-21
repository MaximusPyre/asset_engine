import { Camera, CameraResultType, CameraSource } from '@capacitor/camera'
import { CapacitorPluginMlKitTextRecognition } from '@pantrist/capacitor-plugin-ml-kit-text-recognition'
import { captureItemPhoto } from '@/lib/photo'
import { isNativePlatform } from '@/lib/platform'

export interface DocumentScanResult {
  blob: Blob
  mimeType: string
  fileName: string
  ocrText?: string
  pageCount?: number
}

function base64ToBlob(base64: string, type = 'image/jpeg'): Blob {
  const bin = atob(base64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type })
}

export const isDocumentScanSupported = () => true

export async function ocrBlobForFile(blob: Blob): Promise<string | undefined> {
  if (!isNativePlatform()) return undefined
  try {
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onloadend = () => {
        const dataUrl = reader.result as string
        resolve(dataUrl.split(',')[1] ?? '')
      }
      reader.onerror = reject
      reader.readAsDataURL(blob)
    })
    const result = await CapacitorPluginMlKitTextRecognition.detectText({ base64Image: base64 })
    return result.text?.trim() || undefined
  } catch {
    return undefined
  }
}

/** Scan a physical document page (camera → JPEG + optional OCR). */
export async function scanDocumentPage(
  pageIndex = 1,
  baseName = 'Document',
): Promise<DocumentScanResult | null> {
  let blob: Blob
  if (isNativePlatform()) {
    try {
      const photo = await Camera.getPhoto({
        quality: 90,
        allowEditing: false,
        resultType: CameraResultType.Base64,
        source: CameraSource.Prompt,
        correctOrientation: true,
      })
      if (!photo.base64String) return null
      blob = base64ToBlob(photo.base64String)
    } catch {
      return null
    }
  } else {
    try {
      const captured = await captureItemPhoto()
      if (!captured) return null
      blob = captured
    } catch {
      return null
    }
  }

  const ocrText = await ocrBlobForFile(blob)
  const mimeType = blob.type || 'image/jpeg'
  const ext = mimeType.includes('png') ? 'png' : 'jpg'
  return {
    blob,
    mimeType,
    fileName: `${baseName}-${pageIndex}.${ext}`,
    ocrText,
    pageCount: 1,
  }
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function fileEmoji(mimeType: string): string {
  if (mimeType.startsWith('image/')) return '🖼️'
  if (mimeType === 'application/pdf') return '📄'
  if (mimeType.includes('word')) return '📝'
  if (mimeType.includes('sheet') || mimeType.includes('excel')) return '📊'
  return '📎'
}

export function itemKindLabel(kind: string | undefined): string {
  switch (kind) {
    case 'document':
      return '📄 Physical doc'
    case 'digital':
      return '☁️ Digital'
    case 'food':
      return '🍎 Food'
    default:
      return '📦 General'
  }
}

export function isImageMime(mimeType: string | undefined): boolean {
  return Boolean(mimeType?.startsWith('image/'))
}
