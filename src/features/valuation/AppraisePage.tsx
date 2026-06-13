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
  appraiseItems,
  appraiserMode,
  appraiseCloudEnabled,
  unpricedItems,
} from './aiAppraise'

/**
 * AI Appraiser (Pro): batch-values every unpriced item so the whole
 * inventory becomes an AI-valued digital twin. Default: Manticore Cloud,
 * charged in diamonds (Pro discount). Advanced BYO key lives in Settings.
 */
export function AppraisePage() {
  const navigate = useNavigate()
  const { isPro, openPaywall } = usePro()
  const wallet = useWallet()
  const valuation = useValuation()
  const items = useLiveQuery(() => db.items.toArray())
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<[number, number] | null>(null)
  const [result, setResult] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (!items) return <PageLoader />

  const pending = unpricedItems(items)
  const mode = appraiserMode()
  const cost = mode === 'manticore' ? appraiseDiamondCost(pending.length, isPro) : 0
  const balance = diamondBalance(wallet)

  const run = async () => {
    if (!isPro) return openPaywall('ai-value')
    setRunning(true)
    setError(null)
    setResult(null)
    setProgress([0, pending.length])
    try {
      const res = await appraiseItems(
        pending,
        (done, total) => setProgress([done, total]),
        isPro,
      )
      setResult(
        `✅ Appraised ${res.appraised} item${res.appraised === 1 ? '' : 's'} — added ${formatCurrency(res.totalValue)} to your tracked net worth${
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
            <strong>{pending.length}</strong> waiting for a value
          </p>
        </Card>

        <Card className="flex flex-col gap-3 p-4">
          <p className="text-sm leading-relaxed text-slate-600">
            The appraiser <strong>searches the web</strong> for current used prices
            (eBay sold, Mercari, etc.) from each item's name and notes, then
            estimates fair <strong>used resale value</strong> per unit. Batches
            may take a little longer than a plain chat call — it's doing real
            lookups.
          </p>
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800">
            Estimates only — name your items well ("DeWalt DCD771 drill" beats
            "drill") for sharper numbers. You can edit any value afterwards.
          </p>

          {mode === 'manticore' ? (
            <div className="rounded-xl bg-violet-50 px-3 py-2.5 text-sm text-violet-900">
              <div className="flex items-center justify-between font-semibold">
                <span>Run cost ({pending.length} items)</span>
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
          ) : mode === 'manticore' && pending.length > 0 && balance < cost ? (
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
                ? '🎉 Everything is priced'
                : `🤖 Appraise ${pending.length} item${pending.length === 1 ? '' : 's'}${
                    mode === 'manticore' ? ` · ${cost} 💎` : ''
                  }${isPro ? '' : ' · PRO'}`}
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

          <button
            type="button"
            onClick={() => navigate('/settings')}
            className="text-center text-[11px] font-semibold text-slate-400"
          >
            Advanced: bring your own OpenAI key →
          </button>
        </Card>
      </div>
    </>
  )
}
