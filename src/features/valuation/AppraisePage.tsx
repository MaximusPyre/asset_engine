import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db/database'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { PageLoader } from '@/components/ui/Spinner'
import { usePro } from '@/features/pro/ProContext'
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

type AppraiseTab = 'items' | 'fixtures'

/**
 * AI Appraiser (Pro): batch-values unpriced items and room fixtures (furniture,
 * appliances, vehicles) so the whole inventory becomes an AI-valued digital twin.
 */
export function AppraisePage() {
  const navigate = useNavigate()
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

  if (!items || !fixtures) return <PageLoader />

  const pendingItems = unpricedItems(items)
  const pendingFixtures = unpricedFixtures(fixtures)
  const pending = tab === 'items' ? pendingItems : pendingFixtures
  const mode = appraiserMode()
  const cost =
    tab === 'fixtures' || mode === 'manticore'
      ? appraiseDiamondCost(pending.length, isPro)
      : 0
  const balance = diamondBalance(wallet)

  const run = async () => {
    if (!isPro) return openPaywall('ai-value')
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
      setError(err instanceof AppraiseError ? err.message : 'Appraisal failed — try again.')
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
            <strong>{pendingItems.length}</strong> items waiting ·{' '}
            <strong>{pendingFixtures.length}</strong> fixtures waiting
          </p>
        </Card>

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

        <Card className="flex flex-col gap-3 p-4">
          {tab === 'fixtures' ? (
            <p className="text-sm leading-relaxed text-slate-600">
              Values <strong>furniture, appliances, vehicles, and structures</strong> placed on
              your room maps — sofas, cars in the garage, washers, etc. Name fixtures clearly
              on each room's Build mode palette for sharper estimates.
            </p>
          ) : (
            <p className="text-sm leading-relaxed text-slate-600">
              The appraiser <strong>searches the web</strong> for current used prices
              (eBay sold, Mercari, etc.) from each item's name and notes, then estimates fair{' '}
              <strong>used resale value</strong> per unit and <strong>ship weight (lb)</strong>.
              Listed on eBay? Price updates sync when you change value here or re-appraise.
            </p>
          )}
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800">
            Estimates only — descriptive names win ("DeWalt DCD771 drill", "2018 Honda Civic").
            Edit any value afterwards.
          </p>

          {tab === 'fixtures' ? (
            <div className="rounded-xl bg-violet-50 px-3 py-2.5 text-sm text-violet-900">
              <div className="flex items-center justify-between font-semibold">
                <span>Run cost ({pendingFixtures.length} fixtures)</span>
                <span>{appraiseDiamondCost(pendingFixtures.length, isPro)} 💎</span>
              </div>
              <p className="mt-1.5 text-[11px] text-violet-600">
                Uses Manticore Cloud — vehicles use KBB-style web lookups.
              </p>
            </div>
          ) : mode === 'manticore' ? (
            <div className="rounded-xl bg-violet-50 px-3 py-2.5 text-sm text-violet-900">
              <div className="flex items-center justify-between font-semibold">
                <span>Run cost ({pendingItems.length} items)</span>
                <span>{cost} 💎</span>
              </div>
              <div className="mt-0.5 flex items-center justify-between text-xs text-violet-700">
                <span>Your balance</span>
                <span>{balance} 💎</span>
              </div>
              <p className="mt-1.5 text-[11px] text-violet-600">
                {isPro
                  ? `👑 Pro discount: 1 💎 per ${APPRAISE_ITEMS_PER_DIAMOND_PRO} items (instead of ${APPRAISE_ITEMS_PER_DIAMOND_BASE}).`
                  : `1 💎 per ${APPRAISE_ITEMS_PER_DIAMOND_BASE} items — Pro stretches it to ${APPRAISE_ITEMS_PER_DIAMOND_PRO}.`}
              </p>
            </div>
          ) : (
            <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500">
              {appraiseCloudEnabled()
                ? '🔑 Using your own OpenAI key (Settings → AI & Cloud). Remove it to switch back to Manticore Cloud diamonds.'
                : '🛰️ Manticore Cloud appraisals are coming online. Until then, add your own OpenAI key in Settings → AI & Cloud.'}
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
            <Button block size="lg" onClick={() => navigate('/game/store')}>
              💎 Get diamonds ({cost} needed)
            </Button>
          ) : (
            <Button
              block
              size="lg"
              disabled={running || pending.length === 0}
              onClick={() => void run()}
            >
              {pending.length === 0
                ? tab === 'fixtures'
                  ? '🎉 All fixtures priced'
                  : '🎉 Everything is priced'
                : `🤖 Appraise ${pending.length} ${tab === 'fixtures' ? 'fixture' : 'item'}${
                    pending.length === 1 ? '' : 's'
                  }${cost > 0 ? ` · ${cost} 💎` : ''}${isPro ? '' : ' · PRO'}`}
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

          {tab === 'items' && (
            <button
              type="button"
              onClick={() => navigate('/settings')}
              className="text-center text-[11px] font-semibold text-slate-400"
            >
              Advanced: bring your own OpenAI key →
            </button>
          )}
          {tab === 'fixtures' && pendingFixtures.length > 0 && (
            <button
              type="button"
              onClick={() => navigate('/rooms')}
              className="text-center text-[11px] font-semibold text-slate-400"
            >
              Add furniture on room maps first →
            </button>
          )}
        </Card>
      </div>
    </>
  )
}
