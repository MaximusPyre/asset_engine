import { useObjectUrl } from '@/lib/useObjectUrl'
import { fileEmoji, isImageMime } from './documentScanner'

/** Small thumbnail for a stored file blob (image preview or type emoji). */
export function FileBlobThumb({
  blob,
  mimeType,
  className = 'h-14 w-14 shrink-0 rounded-lg border border-border object-cover',
}: {
  blob?: Blob | null
  mimeType?: string
  className?: string
}) {
  const previewBlob = blob && isImageMime(mimeType ?? blob.type) ? blob : undefined
  const url = useObjectUrl(previewBlob)
  const emoji = fileEmoji(mimeType ?? blob?.type ?? '')

  if (url) {
    return <img src={url} alt="" className={className} />
  }
  return (
    <div
      className={`flex items-center justify-center bg-slate-100 text-2xl ${className.replace('object-cover', '')}`}
    >
      {emoji}
    </div>
  )
}
