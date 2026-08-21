import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { TextField, TextAreaField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { TrashIcon } from '@/components/ui/Icon'
import { pickItemPhotos, takeItemPhoto } from '@/lib/photo'
import { useAccount } from '@/features/account/AccountContext'
import { bugsConfigured } from './config'
import {
  type BugAttachment,
  MAX_BUG_ATTACHMENTS,
  filesToAttachments,
  imageBlobToAttachment,
  pickMediaFiles,
} from './attachments'
import {
  BugsApiError,
  captureUiScreenshot,
  submitBugReport,
} from './bugsApi'

const APP_VERSION = '3.2.6'

type Busy = null | 'photos' | 'camera' | 'video' | 'ui' | 'send'

/**
 * Submit a bug with optional screenshots and short videos. Tickets land on the
 * manticore-bugs worker for Cursor automations to claim and fix.
 */
export function BugReportPage() {
  const location = useLocation()
  const { session } = useAccount()
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [attachments, setAttachments] = useState<BugAttachment[]>([])
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState<string>()
  const [doneId, setDoneId] = useState<string>()

  const remaining = MAX_BUG_ATTACHMENTS - attachments.length
  const atLimit = remaining <= 0

  const appendAttachments = (added: BugAttachment[], extraError?: string) => {
    if (added.length) {
      setAttachments((prev) => [...prev, ...added].slice(0, MAX_BUG_ATTACHMENTS))
    }
    if (extraError) setError(extraError)
  }

  const addPhotos = async () => {
    if (atLimit) {
      setError(`You can attach up to ${MAX_BUG_ATTACHMENTS} files.`)
      return
    }
    setBusy('photos')
    setError(undefined)
    try {
      const blobs = await pickItemPhotos(remaining)
      const added: BugAttachment[] = []
      for (const blob of blobs) {
        added.push(await imageBlobToAttachment(blob))
      }
      appendAttachments(added)
    } catch {
      setError('Could not add photos.')
    } finally {
      setBusy(null)
    }
  }

  const addCamera = async () => {
    if (atLimit) {
      setError(`You can attach up to ${MAX_BUG_ATTACHMENTS} files.`)
      return
    }
    setBusy('camera')
    setError(undefined)
    try {
      const blob = await takeItemPhoto()
      if (!blob) return
      appendAttachments([await imageBlobToAttachment(blob)])
    } catch {
      setError('Could not take a photo.')
    } finally {
      setBusy(null)
    }
  }

  const addVideos = async () => {
    if (atLimit) {
      setError(`You can attach up to ${MAX_BUG_ATTACHMENTS} files.`)
      return
    }
    setBusy('video')
    setError(undefined)
    try {
      const files = await pickMediaFiles('video')
      const { added, error: pickError } = await filesToAttachments(files, remaining)
      appendAttachments(added, pickError)
    } catch {
      setError('Could not attach a video.')
    } finally {
      setBusy(null)
    }
  }

  const attachUi = async () => {
    if (atLimit) {
      setError(`You can attach up to ${MAX_BUG_ATTACHMENTS} files.`)
      return
    }
    setBusy('ui')
    setError(undefined)
    try {
      const dataUrl = await captureUiScreenshot()
      if (!dataUrl) {
        setError('Could not capture the screen — try a camera photo instead.')
        return
      }
      appendAttachments([{ id: `ui-${Date.now()}`, kind: 'image', dataUrl }])
    } finally {
      setBusy(null)
    }
  }

  const send = async () => {
    if (!title.trim() || !body.trim()) {
      setError('Add a short title and describe what went wrong.')
      return
    }
    setBusy('send')
    setError(undefined)
    try {
      const { id } = await submitBugReport({
        title: title.trim(),
        body: body.trim(),
        appVersion: APP_VERSION,
        route: location.pathname || '/',
        deviceLabel: navigator.userAgent.slice(0, 80),
        reporterEmail: session?.user.email,
        attachments,
      })
      setDoneId(id)
    } catch (e) {
      setError(e instanceof BugsApiError ? e.message : 'Submit failed.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <TopBar title="Report a bug" back backTo="/settings" />
      <div className="flex flex-col gap-4 p-4">
        {!bugsConfigured() && (
          <Card className="p-4 text-sm text-amber-800">
            Bug reporting endpoint is not configured on this build yet.
          </Card>
        )}

        {doneId ? (
          <Card className="flex flex-col gap-2 p-5">
            <p className="text-lg font-bold text-slate-900">Thanks — ticket filed</p>
            <p className="text-sm text-slate-600">
              ID <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{doneId}</code>
            </p>
            <p className="text-xs text-slate-500">
              A Cursor automation can pick this up, fix it on a branch, and open a PR. Shipping to
              your phone still uses the usual install / Play release path.
            </p>
            <Button
              block
              className="mt-2"
              onClick={() => {
                setDoneId(undefined)
                setTitle('')
                setBody('')
                setAttachments([])
              }}
            >
              File another
            </Button>
          </Card>
        ) : (
          <>
            <Card className="flex flex-col gap-3 p-4">
              <TextField
                label="Short title"
                placeholder="e.g. Back button stuck on item page"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <TextAreaField
                label="What happened?"
                hint="Steps to reproduce, what you expected, what you saw"
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </Card>

            <Card className="flex flex-col gap-3 p-4">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Photos &amp; video (optional)
                </p>
                <p className="text-[11px] text-slate-400">
                  {attachments.length}/{MAX_BUG_ATTACHMENTS}
                </p>
              </div>
              {attachments.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {attachments.map((att) => (
                    <AttachmentThumb
                      key={att.id}
                      attachment={att}
                      disabled={busy !== null}
                      onRemove={() =>
                        setAttachments((prev) => prev.filter((a) => a.id !== att.id))
                      }
                    />
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Add several screenshots or a short video if that shows the bug better.
                </p>
              )}
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="secondary"
                  disabled={busy !== null || atLimit}
                  onClick={() => void attachUi()}
                >
                  {busy === 'ui' ? (
                    <span className="flex items-center justify-center gap-2">
                      <Spinner className="h-4 w-4" /> Capturing…
                    </span>
                  ) : (
                    'Capture screen'
                  )}
                </Button>
                <Button
                  variant="secondary"
                  disabled={busy !== null || atLimit}
                  onClick={() => void addPhotos()}
                >
                  {busy === 'photos' ? 'Opening photos…' : 'Add photos'}
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy !== null || atLimit}
                  onClick={() => void addCamera()}
                >
                  {busy === 'camera' ? 'Opening camera…' : 'Take photo'}
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy !== null || atLimit}
                  onClick={() => void addVideos()}
                >
                  {busy === 'video' ? 'Opening videos…' : 'Add video'}
                </Button>
              </div>
              <p className="text-[11px] text-slate-400">
                Videos up to 8 MB. Adding a file does not replace the ones you already attached.
              </p>
            </Card>

            {error && <p className="text-xs text-red-600">{error}</p>}

            <Button block size="lg" disabled={busy !== null} onClick={() => void send()}>
              {busy === 'send' ? (
                <span className="flex items-center justify-center gap-2">
                  <Spinner className="h-4 w-4" /> Sending…
                </span>
              ) : (
                'Submit ticket'
              )}
            </Button>
          </>
        )}
      </div>
    </>
  )
}

function AttachmentThumb({
  attachment,
  disabled,
  onRemove,
}: {
  attachment: BugAttachment
  disabled: boolean
  onRemove: () => void
}) {
  return (
    <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-border bg-surface-muted">
      {attachment.kind === 'video' ? (
        <video
          src={attachment.dataUrl}
          className="h-full w-full object-cover"
          muted
          playsInline
          preload="metadata"
        />
      ) : (
        <img src={attachment.dataUrl} alt="" className="h-full w-full object-cover" />
      )}
      {attachment.kind === 'video' && (
        <span className="pointer-events-none absolute bottom-0 left-0 right-0 bg-black/55 py-0.5 text-center text-[9px] font-semibold text-white">
          Video
        </span>
      )}
      <button
        type="button"
        aria-label="Remove attachment"
        disabled={disabled}
        onClick={onRemove}
        className="absolute right-0.5 top-0.5 rounded-md bg-black/55 p-1 text-white disabled:opacity-50"
      >
        <TrashIcon width={12} height={12} />
      </button>
    </div>
  )
}
