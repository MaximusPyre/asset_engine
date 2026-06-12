import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db/database'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/Field'
import { PageLoader } from '@/components/ui/Spinner'
import { usePro } from '@/features/pro/ProContext'
import { openExternal } from '@/lib/openExternal'
import { formatCurrency } from '@/lib/format'
import { useValuation } from './useValuation'
import {
  AppraiseError,
  appraiseItems,
  getAppraiserKey,
  setAppraiserKey,
  unpricedItems,
} from './aiAppraise'

/**
 * AI Appraiser (Pro): batch-values every unpriced item so the whole
 * inventory becomes an AI-valued digital twin. BYO OpenAI key; estimates
 * write into item.value and flow through all existing valuation rollups.
 */
export function AppraisePage() {
  const { isPro, openPaywall } = usePro()
  const valuation = useValuation()
  const items = useLiveQuery(() => db.items.toArray())
  const [keyDraft, setKeyDraft] = useState(getAppraiserKey)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<[number, number] | null>(null)
  const [result, setResult] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (!items) return <PageLoader />

  const pending = unpricedItems(items)
  const hasKey = Boolean(getAppraiserKey())

  const run = async () => {
    if (!isPro) return openPaywall('ai-value')
    setAppraiserKey(keyDraft)
    if (!keyDraft.trim()) {
      setError('Paste your OpenAI API key first.')
      return
    }
    setRunning(true)
    setError(null)
    setResult(null)
    setProgress([0, pending.length])
    try {
      const res = await appraiseItems(pending, (done, total) =>
        setProgress([done, total]),
      )
      setResult(
        `✅ Appraised ${res.appraised} item${res.appraised === 1 ? '' : 's'} — added ${formatCurrency(res.totalValue)} to your tracked net worth.`,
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
            The appraiser reads each unpriced item's name and notes and
            estimates a fair <strong>used resale value</strong>, in batches.
            Estimates land on the items instantly, so rooms, buildings, and
            your net worth all update live.
          </p>
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800">
            Estimates only — name your items well ("DeWalt DCD771 drill" beats
            "drill") for sharper numbers. You can edit any value afterwards.
          </p>

          <TextField
            label="OpenAI API key"
            placeholder="sk-…"
            value={keyDraft}
            onChange={(e) => setKeyDraft(e.target.value)}
            autoCapitalize="none"
            hint={
              hasKey
                ? 'Key saved on this device.'
                : 'Create one at platform.openai.com — a few cents appraises hundreds of items.'
            }
          />
          {!hasKey && (
            <button
              type="button"
              className="self-start text-xs font-semibold text-brand-600 underline"
              onClick={() => void openExternal('https://platform.openai.com/api-keys')}
            >
              Get an API key →
            </button>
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
          ) : (
            <Button
              block
              size="lg"
              disabled={running || pending.length === 0}
              onClick={() => void run()}
            >
              {pending.length === 0
                ? '🎉 Everything is priced'
                : `🤖 Appraise ${pending.length} item${pending.length === 1 ? '' : 's'}${isPro ? '' : ' · PRO'}`}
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
    </>
  )
}
