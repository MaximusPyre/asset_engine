import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db/database'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { PageLoader } from '@/components/ui/Spinner'
import { usePro } from '@/features/pro/ProContext'
import { DiamondAdSheet } from '@/features/pro/CapacityLimitSheet'
import { diamondBalance, useWallet } from '@/features/game/wallet'
import {
  appraiseDiamondCost,
  APPRAISE_ITEMS_PER_DIAMOND_BASE,
  APPRAISE_ITEMS_PER_DIAMOND_PRO,
} from '@/features/game/economy'
import { formatCurrency } from '@/lib/format'
import { useValuation } from './useValuation'
import {
  AppraiseError,
  appraiseFixtures,
  appraiseItems,
  appraiserMode,
  appraiseCloudEnabled,
  unpricedFixtures,
  unpricedItems,
} from './aiAppraise'
import { isSurfaceEnabled } from '@/features/product/surface'

type AppraiseTab = 'items' | 'fixtures'

/**
 * AI Appraiser: batch-values unpriced items (and fixtures when world is on).
 * Free users spend diamonds (earn via rewarded ads); Pro gets better rates.
 */
export function AppraisePage() {
  const { isPro, openPaywall } = usePro()
  const wallet = useWallet()
  const valuation = useValuation()
  const items = useLiveQuery(() => db.items.toArray())
  const fixtures = useLiveQuery(() => db.fixtures.toArray())
  const [tab, setTab] = useState<AppraiseTab>('items')
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<[number, number] | null>(null)
  const [result, setResult] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [diamondOpen, setDiamondOpen] = useState(false)

  if (!items || !fixtures) return <PageLoader />

  const pendingItems = unpricedItems(items)
  const pendingFixtures = unpricedFixtures(fixtures)
  const showFixtures = isSurfaceEnabled('world')
  const pending = tab === 'items' ? pendingItems : pendingFixtures
  const mode = appraiserMode()
  const cost =
    tab === 'fixtures' || mode === 'manticore'
      ? appraiseDiamondCost(pending.length, isPro)
      : 0
  const balance = diamondBalance(wallet)

  const run = async () => {
    setRunning(true)
    setError(null)
    setResult(null)
    setProgress([0, pending.length])
    try {
      const res =
        tab === 'items'
          ? await appraiseItems(
              pendingItems,
              (done, total) => setProgress([done, total]),
              isPro,
            )
          : await appraiseFixtures(
              pendingFixtures,
              (done, total) => setProgress([done, total]),
              isPro,
            )
      const label = tab === 'items' ? 'item' : 'fixture'
      setResult(
        `✅ Appraised ${res.appraised} ${label}${res.appraised === 1 ? '' : 's'} — added ${formatCurrency(res.totalValue)} to tracked value${
          res.diamondsSpent > 0 ? ` (${res.diamondsSpent} 💎)` : ''
        }.`,
      )
    } catch (err) {
      const msg = err instanceof AppraiseError ? err.message : 'Appraisal failed — try again.'
      setError(msg)
      if (msg.includes('💎')) setDiamondOpen(true)
    } finally {
      setRunning(false)
      setProgress(null)
    }
  }

  return (
    <>
      <TopBar title="🤖 AI Appraiser" back />
      <div className="flex flex-col gap-4 p-4">
        <Card className="flex flex-col gap-1 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            Tracked net worth
          </p>
          <p className="text-3xl font-extrabold text-slate-900">
            {formatCurrency(valuation?.total ?? 0)}
          </p>
          <p className="text-sm text-slate-500">
            {valuation?.pricedItems ?? 0} of {items.length} items priced ·{' '}
            <strong>{pendingItems.length}</strong> waiting
            {showFixtures ? (
              <>
                {' '}
                · <strong>{pendingFixtures.length}</strong> fixtures waiting
              </>
            ) : null}
          </p>
        </Card>

        {showFixtures && (
          <div className="flex gap-2 rounded-2xl bg-slate-100 p-1">
            {(
              [
                ['items', '🧺 Items', pendingItems.length],
                ['fixtures', '🛋️ Furniture & vehicles', pendingFixtures.length],
              ] as const
            ).map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTab(id)
                  setResult(null)
                  setError(null)
                }}
                className={`flex-1 rounded-xl px-2 py-2.5 text-xs font-semibold transition-colors ${
                  tab === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
                }`}
              >
                {label}
                {count > 0 && (
                  <span className="ml-1 rounded-full bg-violet-100 px-1.5 text-[10px] text-violet-700">
                    {count}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}

        <Card className="flex flex-col gap-3 p-4">
          {tab === 'fixtures' ? (
            <p className="text-sm leading-relaxed text-slate-600">
              Values <strong>furniture, appliances, vehicles, and structures</strong> placed on
              your room maps.
            </p>
          ) : (
            <p className="text-sm leading-relaxed text-slate-600">
              Searches the web for current used prices from each item&apos;s name and notes, then
              estimates fair <strong>used resale value</strong> per unit.
            </p>
          )}
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800">
            Estimates only — descriptive names win. Edit any value afterwards.
          </p>

          {(tab === 'fixtures' || mode === 'manticore') && (
            <div className="rounded-xl bg-violet-50 px-3 py-2.5 text-sm text-violet-900">
              <div className="flex items-center justify-between font-semibold">
                <span>Run cost ({pending.length})</span>
                <span>{cost} 💎</span>
              </div>
              <div className="mt-0.5 flex items-center justify-between text-xs text-violet-700">
                <span>Your balance</span>
                <span>{balance} 💎</span>
              </div>
              <p className="mt-1.5 text-[11px] text-violet-600">
                {isPro
                  ? `Pro: 1 💎 per ${APPRAISE_ITEMS_PER_DIAMOND_PRO} items (vs ${APPRAISE_ITEMS_PER_DIAMOND_BASE}).`
                  : `1 💎 per ${APPRAISE_ITEMS_PER_DIAMOND_BASE} items — Pro stretches to ${APPRAISE_ITEMS_PER_DIAMOND_PRO}. Watch ads for diamonds.`}
              </p>
            </div>
          )}

          {mode !== 'manticore' && tab === 'items' && (
            <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500">
              {appraiseCloudEnabled()
                ? 'Using your own OpenAI key (Settings → AI & Cloud).'
                : 'Add an OpenAI key in Settings → AI & Cloud, or use Manticore Cloud diamonds.'}
            </p>
          )}

          {progress ? (
            <div className="flex flex-col gap-1.5">
              <p className="text-sm font-semibold text-violet-700">
                🤖 Appraising… {progress[0]} / {progress[1]}
              </p>
              <div className="h-1.5 overflow-hidden rounded-full bg-violet-100">
                <div
                  className="h-full rounded-full bg-violet-500 transition-all duration-500"
                  style={{
                    width: `${progress[1] ? (progress[0] / progress[1]) * 100 : 0}%`,
                  }}
                />
              </div>
            </div>
          ) : (tab === 'fixtures' || mode === 'manticore') &&
            pending.length > 0 &&
            balance < cost ? (
            <Button block size="lg" onClick={() => setDiamondOpen(true)}>
              💎 Need {cost} diamonds — watch ads
            </Button>
          ) : (
            <Button
              block
              size="lg"
              disabled={running || pending.length === 0}
              onClick={() => void run()}
            >
              {pending.length === 0
                ? '🎉 Everything is priced'
                : `🤖 Appraise ${pending.length}${cost > 0 ? ` · ${cost} 💎` : ''}`}
            </Button>
          )}

          {!isPro && (
            <Button block variant="secondary" onClick={() => openPaywall('ai-value')}>
              Get Pro — cheaper AI · daily bulk reappraisal · no ads
            </Button>
          )}

          {result && (
            <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
              {result}
            </p>
          )}
          {error && (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
          )}
        </Card>
      </div>
      <DiamondAdSheet open={diamondOpen} onClose={() => setDiamondOpen(false)} need={cost} />
    </>
  )
}
