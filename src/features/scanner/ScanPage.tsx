import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { containersRepo } from '@/db/repositories'
import { parseBoxPayload } from '@/lib/qr'
import { isNativePlatform } from '@/lib/platform'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/Field'
import { ScanIcon } from '@/components/ui/Icon'
import { scanQrCode, ScanError } from './scanner'

type Status =
  | { kind: 'idle' }
  | { kind: 'scanning' }
  | { kind: 'error'; message: string }

export function ScanPage() {
  const navigate = useNavigate()
  const native = isNativePlatform()
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [manualCode, setManualCode] = useState('')

  const resolveCode = async (code: string) => {
    const container = await containersRepo.getByCode(code.toUpperCase())
    if (container) {
      navigate(`/containers/${container.id}`)
    } else {
      setStatus({
        kind: 'error',
        message: `No container found for code "${code}".`,
      })
    }
  }

  const handleScan = async () => {
    setStatus({ kind: 'scanning' })
    try {
      const raw = await scanQrCode()
      if (raw == null) {
        setStatus({ kind: 'idle' })
        return
      }
      const code = parseBoxPayload(raw)
      if (!code) {
        setStatus({
          kind: 'error',
          message: 'That QR code is not a Manticore container code.',
        })
        return
      }
      await resolveCode(code)
    } catch (err) {
      setStatus({
        kind: 'error',
        message:
          err instanceof ScanError
            ? err.message
            : 'Scanning failed. Please try again.',
      })
    }
  }

  const handleManual = async () => {
    const code = parseBoxPayload(manualCode) ?? manualCode.trim().toUpperCase()
    if (!code) return
    await resolveCode(code)
  }

  return (
    <>
      <TopBar title="Scan" subtitle="Find a container by its QR code" />
      <div className="flex flex-col gap-5 p-4">
        <Card className="flex flex-col items-center gap-4 p-6 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
            <ScanIcon width={30} height={30} />
          </span>
          {native ? (
            <>
              <p className="text-sm text-slate-600">
                Point your camera at a container's QR code to jump straight to
                it.
              </p>
              <Button
                block
                size="lg"
                disabled={status.kind === 'scanning'}
                onClick={handleScan}
              >
                {status.kind === 'scanning' ? 'Opening camera...' : 'Scan QR code'}
              </Button>
            </>
          ) : (
            <p className="text-sm text-slate-500">
              Camera scanning runs on the Android app. While in the browser, look
              up a container by entering its code below.
            </p>
          )}
        </Card>

        {status.kind === 'error' && (
          <Card className="border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {status.message}
          </Card>
        )}

        <Card className="flex flex-col gap-4 p-5">
          <h2 className="text-sm font-semibold tracking-wide text-slate-500 uppercase">
            Enter code manually
          </h2>
          <TextField
            label="Container code"
            placeholder="BX-XXXX"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            autoCapitalize="characters"
          />
          <Button
            variant="secondary"
            block
            disabled={!manualCode.trim()}
            onClick={handleManual}
          >
            Look up container
          </Button>
        </Card>
      </div>
    </>
  )
}
