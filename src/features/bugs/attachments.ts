import { downscaleImage } from '@/lib/photo'

export const MAX_BUG_ATTACHMENTS = 8
export const MAX_BUG_VIDEO_BYTES = 8 * 1024 * 1024

export type BugAttachmentKind = 'image' | 'video'

export interface BugAttachment {
  id: string
  kind: BugAttachmentKind
  dataUrl: string
  fileName?: string
}

function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

function guessVideoMime(file: File): string {
  if (file.type.startsWith('video/')) return file.type
  const name = file.name.toLowerCase()
  if (name.endsWith('.webm')) return 'video/webm'
  if (name.endsWith('.mov')) return 'video/quicktime'
  if (name.endsWith('.3gp')) return 'video/3gpp'
  return 'video/mp4'
}

function isVideoFile(file: File): boolean {
  if (file.type.startsWith('video/')) return true
  return /\.(mp4|mov|webm|m4v|3gp|mkv)$/i.test(file.name)
}

function isImageFile(file: File): boolean {
  if (file.type.startsWith('image/')) return true
  return /\.(png|jpe?g|webp|gif|heic|heif)$/i.test(file.name)
}

/** Pick images and/or videos from the device gallery (HTML file input). */
export function pickMediaFiles(kind: 'image' | 'video' | 'any'): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.accept = kind === 'image' ? 'image/*' : kind === 'video' ? 'video/*' : 'image/*,video/*'
    input.onchange = () => resolve(Array.from(input.files ?? []))
    input.click()
  })
}

export async function imageBlobToAttachment(blob: Blob): Promise<BugAttachment> {
  const jpeg = blob.type === 'image/jpeg' ? blob : await downscaleImage(blob)
  return {
    id: newId(),
    kind: 'image',
    dataUrl: await blobToDataUrl(jpeg),
  }
}

export async function filesToAttachments(
  files: File[],
  remaining: number,
): Promise<{ added: BugAttachment[]; error?: string }> {
  if (remaining <= 0) {
    return { added: [], error: `You can attach up to ${MAX_BUG_ATTACHMENTS} files.` }
  }
  const added: BugAttachment[] = []
  let error: string | undefined
  for (const file of files) {
    if (added.length >= remaining) {
      error = `Only ${MAX_BUG_ATTACHMENTS} attachments allowed — extra files were skipped.`
      break
    }
    if (isVideoFile(file)) {
      if (file.size > MAX_BUG_VIDEO_BYTES) {
        const mb = (MAX_BUG_VIDEO_BYTES / (1024 * 1024)).toFixed(0)
        error = `Videos must be under ${mb} MB. “${file.name || 'Video'}” is too large.`
        continue
      }
      const typed = file.type.startsWith('video/')
        ? file
        : new File([file], file.name, { type: guessVideoMime(file) })
      added.push({
        id: newId(),
        kind: 'video',
        dataUrl: await blobToDataUrl(typed),
        fileName: file.name,
      })
      continue
    }
    if (!isImageFile(file) && !file.type.startsWith('image/')) {
      error = `Skipped “${file.name || 'file'}” — use a photo or video.`
      continue
    }
    added.push(await imageBlobToAttachment(file))
  }
  return { added, error }
}

export function firstImageDataUrl(attachments: BugAttachment[]): string | undefined {
  return attachments.find((a) => a.kind === 'image')?.dataUrl
}
