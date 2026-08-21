import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { fetchTour, toursCloudEnabled, TourCloudError } from './cloud'
import { parseTour } from './tour'
import { setCurrentTour } from './store'

/**
 * Visit a home (MMO Phase 1): enter a visit code or import a .maetour file,
 * then walk someone else's place in first person. Free for everyone —
 * visiting is how new players discover the game.
 */
export function VisitPage() {
  const navigate = useNavigate()
  const fileRef = useRef<HTMLInputElement>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const enterTour = (tour: ReturnType<typeof parseTour>) => {
    setCurrentTour(tour)
    navigate('/visit/walk')
  }

  const visitByCode = async () => {
    setBusy(true)
    setError(null)
    try {
      enterTour(await fetchTour(code))
    } catch (err) {
      setError(err instanceof TourCloudError || err instanceof Error ? err.message : 'Visit failed.')
    } finally {
      setBusy(false)
    }
  }

  const importFile = async (file: File) => {
    setError(null)
    try {
      enterTour(parseTour(await file.text()))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read that tour file.')
    }
  }

  return (
    <>
      <TopBar title="🌍 Visit a home" back />
      <div className="flex flex-col gap-4 p-4">
        <Card className="flex flex-col gap-2 bg-gradient-to-br from-indigo-600 to-violet-700 p-5 text-white">
          <p className="text-lg font-extrabold">Walk someone else's world</p>
          <p className="text-sm leading-relaxed text-indigo-100">
            Tours are furnished 3D homes shared by other collectors — geometry
            and furniture only, never their items or valuables. Stroll around,
            take the stairs, get inspired. When live MMO visits land, you'll meet
            friends in the same home using this code.
          </p>
        </Card>

        <Card className="border-indigo-100 bg-indigo-50/60 p-4">
          <p className="text-xs leading-relaxed text-indigo-900">
            <strong>Hosting?</strong> Open any location → tap{' '}
            <strong>Publish home code</strong> to get your shareable code. Friends
            enter it here on the Visit tab.
          </p>
        </Card>

        {/* Visit code */}
        <Card className="flex flex-col gap-3 p-4">
          <p className="text-sm font-semibold text-slate-800">Enter a visit code</p>
          <div className="flex gap-2">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="HX7K2P"
              maxLength={8}
              autoCapitalize="characters"
              className="min-w-0 flex-1 rounded-xl border border-border bg-white px-4 py-3 text-center font-mono text-lg font-bold tracking-[0.3em] uppercase"
              disabled={!toursCloudEnabled()}
            />
            <Button
              disabled={busy || !code.trim() || !toursCloudEnabled()}
              onClick={() => void visitByCode()}
            >
              {busy ? '…' : 'Visit'}
            </Button>
          </div>
          {!toursCloudEnabled() && (
            <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500">
              🛰️ Visit codes come online when Manticore Tours cloud launches.
              Until then, tours travel as files — totally offline-friendly.
            </p>
          )}
        </Card>

        {/* Tour file */}
        <Card className="flex flex-col gap-3 p-4">
          <p className="text-sm font-semibold text-slate-800">Got a tour file?</p>
          <p className="text-xs text-slate-500">
            Friends can send you a <span className="font-mono">.maetour.json</span>{' '}
            from their room or building page ("Share walkable tour").
          </p>
          <Button variant="secondary" onClick={() => fileRef.current?.click()}>
            📂 Open tour file
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void importFile(file)
              e.target.value = ''
            }}
          />
        </Card>

        {error && (
          <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
        )}
      </div>
    </>
  )
}
