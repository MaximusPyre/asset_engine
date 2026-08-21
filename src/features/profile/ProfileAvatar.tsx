import { useState, type MouseEvent } from 'react'
import { cn } from '@/lib/cn'
import { clearProfilePhoto, pickProfilePhoto, useProfilePhoto } from './profilePhoto'

const SIZES = {
  md: 'h-14 w-14',
  lg: 'h-16 w-16',
  xl: 'h-20 w-20',
} as const

interface ProfileAvatarProps {
  size?: keyof typeof SIZES
  /** Show camera control to change or remove the photo. */
  editable?: boolean
  className?: string
  onClick?: (e: MouseEvent) => void
}

/** Default silhouette when no custom profile photo is set. */
function DefaultAvatar({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      aria-hidden
      fill="none"
    >
      <circle cx="32" cy="32" r="32" fill="currentColor" className="text-white/20" />
      <circle cx="32" cy="26" r="11" fill="currentColor" className="text-white/90" />
      <path
        d="M12 54c4.5-10 12.5-15 20-15s15.5 5 20 15"
        fill="currentColor"
        className="text-white/90"
      />
    </svg>
  )
}

/**
 * Player profile portrait — custom photo or default silhouette.
 * When editable, tap the camera badge to change (or remove) the photo.
 */
export function ProfileAvatar({
  size = 'md',
  editable = false,
  className,
  onClick,
}: ProfileAvatarProps) {
  const photo = useProfilePhoto()
  const [busy, setBusy] = useState(false)

  const changePhoto = async (e: MouseEvent) => {
    e.stopPropagation()
    if (busy) return
    setBusy(true)
    try {
      await pickProfilePhoto()
    } finally {
      setBusy(false)
    }
  }

  const removePhoto = async (e: MouseEvent) => {
    e.stopPropagation()
    clearProfilePhoto()
  }

  return (
    <div
      className={cn('relative shrink-0', SIZES[size], className)}
      onClick={onClick}
    >
      <div
        className={cn(
          'flex h-full w-full items-center justify-center overflow-hidden rounded-full ring-2 ring-white/40',
          photo ? 'bg-white/10' : 'bg-white/15',
        )}
      >
        {photo ? (
          <img src={photo} alt="Your profile" className="h-full w-full object-cover" />
        ) : (
          <DefaultAvatar className="h-full w-full" />
        )}
      </div>

      {editable && (
        <div className="absolute -bottom-0.5 -right-0.5 flex gap-0.5">
          {photo && (
            <button
              type="button"
              aria-label="Remove profile photo"
              disabled={busy}
              onClick={removePhoto}
              className="flex h-6 w-6 items-center justify-center rounded-full bg-white/90 text-[10px] text-slate-600 shadow ring-1 ring-black/10 active:scale-95"
            >
              ✕
            </button>
          )}
          <button
            type="button"
            aria-label="Change profile photo"
            disabled={busy}
            onClick={changePhoto}
            className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-400 text-xs shadow ring-1 ring-amber-200 active:scale-95"
          >
            {busy ? '…' : '📷'}
          </button>
        </div>
      )}
    </div>
  )
}
