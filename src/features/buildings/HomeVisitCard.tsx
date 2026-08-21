import { useState } from 'react'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { buildingsRepo } from '@/db/repositories'
import { buildBuildingTour } from '@/features/tours/tour'
import { publishTour, toursCloudEnabled, TourCloudError } from '@/features/tours/cloud'
import type { Building } from '@/types'

/** Publish and share the location's home visit code (MMO Phase 1). */
export function HomeVisitCard({ building }: { building: Building }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  const publish = async () => {
    setBusy(true)
    setError(null)
    setMsg(null)
    try {
      const tour = await buildBuildingTour(building.id)
      const code = await publishTour(tour)
      await buildingsRepo.update(building.id, {
        homeVisitCode: code,
        homeVisitPublishedAt: new Date().toISOString(),
      })
      setMsg(`Home code ${code} is live — friends can enter it on the Visit tab.`)
    } catch (err) {
      setError(err instanceof TourCloudError ? err.message : 'Could not publish home code.')
    } finally {
      setBusy(false)
    }
  }

  const copyCode = async () => {
    if (!building.homeVisitCode) return
    try {
      await navigator.clipboard.writeText(building.homeVisitCode)
      setMsg('Code copied — send it to friends!')
    } catch {
      setError('Could not copy — select and copy the code manually.')
    }
  }

  return (
    <Card className="flex flex-col gap-3 border-indigo-200 bg-gradient-to-br from-indigo-50 to-violet-50 p-4">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
          🌍 Home visit code
        </p>
        <p className="mt-1 text-sm leading-relaxed text-slate-600">
          Publish your walkable home so friends enter the code on{' '}
          <strong>Find → Visit a home</strong> and explore together. Live avatars on the same
          server (MMO Phase 2) will plug into this code.
        </p>
      </div>

      {building.homeVisitCode ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl bg-white px-4 py-5 shadow-sm">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">
            Your home code
          </p>
          <p className="font-mono text-3xl font-extrabold tracking-[0.35em] text-indigo-700">
            {building.homeVisitCode}
          </p>
          <div className="flex w-full gap-2 pt-1">
            <Button block variant="secondary" size="sm" onClick={() => void copyCode()}>
              📋 Copy code
            </Button>
            <Button block size="sm" disabled={busy} onClick={() => void publish()}>
              {busy ? '…' : '🔄 Refresh'}
            </Button>
          </div>
        </div>
      ) : (
        <Button block disabled={busy || !toursCloudEnabled()} onClick={() => void publish()}>
          {busy ? 'Publishing…' : '🚀 Publish home code'}
        </Button>
      )}

      {!toursCloudEnabled() && (
        <p className="text-xs text-slate-500">
          Tour cloud must be online to publish codes — share a .maetour file meanwhile.
        </p>
      )}

      {msg && <p className="text-xs font-medium text-emerald-700">{msg}</p>}
      {error && <p className="text-xs text-red-700">{error}</p>}
    </Card>
  )
}
