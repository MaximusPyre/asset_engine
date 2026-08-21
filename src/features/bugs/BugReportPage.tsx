import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { TextField, TextAreaField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { captureItemPhoto } from '@/lib/photo'
import { useAccount } from '@/features/account/AccountContext'
import { bugsConfigured } from './config'
import {
  BugsApiError,
  captureUiScreenshot,
  submitBugReport,
} from './bugsApi'

const APP_VERSION = '3.2.3'

/**
 * Submit a bug with optional screenshot. Tickets land on the manticore-bugs
 * worker for Cursor automations to claim and fix.
 */
export function BugReportPage() {
  const location = useLocation()
  const { session } = useAccount()
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [shot, setShot] = useState<string | null>(null)
  const [busy, setBusy] = useState<null | 'shot' | 'ui' | 'send'>(null)
  const [error, setError] = useState<string>()
  const [doneId, setDoneId] = useState<string>()

  const attachCamera = async () => {
    setBusy('shot')
    setError(undefined)
    try {
      const blob = await captureItemPhoto()
      if (!blob) return
      const dataUrl = await blobToDataUrl(blob)
      setShot(dataUrl)
    } catch {
      setError('Could not attach a photo.')
    } finally {
      setBusy(null)
    }
  }

  const attachUi = async () => {
    setBusy('ui')
    setError(undefined)
    try {
      const dataUrl = await captureUiScreenshot()
      if (!dataUrl) {
        setError('Could not capture the screen — try a camera photo instead.')
        return
      }
      setShot(dataUrl)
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
        screenshotDataUrl: shot ?? undefined,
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
                setShot(null)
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
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Screenshot (optional)
              </p>
              {shot ? (
                <img
                  src={shot}
                  alt="Bug screenshot"
                  className="max-h-56 w-full rounded-xl border border-border object-contain"
                />
              ) : (
                <p className="text-xs text-slate-500">
                  Capture the current screen, or take / pick a photo of the bug.
                </p>
              )}
              <div className="flex flex-col gap-2">
                <Button
                  block
                  variant="secondary"
                  disabled={busy !== null}
                  onClick={() => void attachUi()}
                >
                  {busy === 'ui' ? (
                    <span className="flex items-center justify-center gap-2">
                      <Spinner className="h-4 w-4" /> Capturing…
                    </span>
                  ) : (
                    'Capture this screen'
                  )}
                </Button>
                <Button
                  block
                  variant="ghost"
                  disabled={busy !== null}
                  onClick={() => void attachCamera()}
                >
                  {busy === 'shot' ? 'Opening camera…' : 'Camera / gallery photo'}
                </Button>
                {shot && (
                  <Button block variant="ghost" onClick={() => setShot(null)}>
                    Remove screenshot
                  </Button>
                )}
              </div>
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

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
