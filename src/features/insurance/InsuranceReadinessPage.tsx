import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db/database'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { PageLoader } from '@/components/ui/Spinner'
import { ChevronRightIcon, LockIcon } from '@/components/ui/Icon'
import { formatCurrency } from '@/lib/format'
import { cn } from '@/lib/cn'
import { usePro } from '@/features/pro/ProContext'
import { useGame } from '@/features/game/useGame'
import { exportInsurancePackage } from './exportPackage'
import type { Item } from '@/types'

/**
 * Insurance Readiness: the provenance quest hub. Shows exactly which items
 * are missing what (photo / value / proof of purchase), ranked by value at
 * risk, with one-tap "Fix" deep links into each item's editor. The whole
 * page is a quest board — readiness rank, milestone bar, achievements — so
 * building an insurance dossier feels like clearing side quests.
 */

const RANKS: Array<{ min: number; title: string; emoji: string; blurb: string }> = [
  { min: 100, title: "Adjuster's Nightmare", emoji: '⚖️', blurb: 'Your claim files itself. Insurers tremble.' },
  { min: 80, title: 'Claim-Proof', emoji: '🛡️', blurb: 'A house fire is now a paperwork formality.' },
  { min: 60, title: 'Archivist', emoji: '🗂️', blurb: 'Most of your world is on the record.' },
  { min: 40, title: 'Receipt Hunter', emoji: '🧾', blurb: 'The paper trail is taking shape.' },
  { min: 20, title: 'Note Taker', emoji: '🗒️', blurb: 'A start — but a claim would still hurt.' },
  { min: 0, title: 'Paper Tiger', emoji: '📄', blurb: 'If it burned down today, could you prove any of it?' },
]

const PROVENANCE_ACHIEVEMENTS = new Set([
  'first_receipt',
  'receipts_10',
  'receipts_50',
  'documented_5',
  'documented_50',
])

interface Gap {
  item: Item
  boxLabel: string
  needsPhoto: boolean
  needsValue: boolean
  needsProof: boolean
  /** Estimated value at risk if undocumented (0 when unpriced). */
  atRisk: number
}

export function InsuranceReadinessPage() {
  const navigate = useNavigate()
  const { isPro, openPaywall } = usePro()
  const { achievements } = useGame()
  const [exporting, setExporting] = useState(false)
  const [exportMsg, setExportMsg] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)

  const items = useLiveQuery(() => db.items.toArray(), [])
  const boxes = useLiveQuery(() => db.boxes.toArray(), [])

  const data = useMemo(() => {
    if (!items || !boxes) return null
    const boxLabel = new Map(boxes.map((b) => [b.id, b.label]))
    const owned = items.filter((it) => it.status == null || it.status === 'owned')

    const gaps: Gap[] = []
    let documented = 0
    let receipts = 0
    for (const it of owned) {
      const needsPhoto = !it.photo
      const needsValue = it.value == null
      const needsProof = !it.purchaseDate && !it.receipt
      if (it.receipt) receipts++
      if (!needsPhoto && !needsValue && !needsProof) {
        documented++
        continue
      }
      gaps.push({
        item: it,
        boxLabel: boxLabel.get(it.boxId) ?? 'Unknown container',
        needsPhoto,
        needsValue,
        needsProof,
        atRisk: (it.value ?? 0) * (it.quantity ?? 1),
      })
    }
    // Highest value at risk first; unpriced items sink (can't rank what we
    // can't see — but they still show, because unpriced IS a gap).
    gaps.sort((a, b) => b.atRisk - a.atRisk)

    const pct = owned.length === 0 ? 0 : Math.round((documented / owned.length) * 100)
    return { owned, gaps, documented, receipts, pct }
  }, [items, boxes])

  if (!data) return <PageLoader />

  const { owned, gaps, documented, receipts, pct } = data
  const rank = RANKS.find((r) => pct >= r.min)!
  const nextRank = [...RANKS].reverse().find((r) => r.min > pct)
  const provenanceAchievements = achievements.filter((a) =>
    PROVENANCE_ACHIEVEMENTS.has(a.def.id),
  )
  const missingPhotos = gaps.filter((g) => g.needsPhoto).length
  const missingValues = gaps.filter((g) => g.needsValue).length
  const missingProof = gaps.filter((g) => g.needsProof).length
  const visibleGaps = showAll ? gaps : gaps.slice(0, 8)

  const handleExport = async () => {
    if (!isPro) return openPaywall('insurance')
    setExporting(true)
    setExportMsg(null)
    try {
      const result = await exportInsurancePackage()
      setExportMsg(`✅ Exported ${result.savedFiles.length} files to Documents/Manticore.`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setExportMsg(/cancel/i.test(msg) ? '✅ Saved to Documents/Manticore.' : `Export failed: ${msg}`)
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="flex flex-col gap-4 px-4 pb-8 pt-[max(env(safe-area-inset-top),0.75rem)]">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="rounded-full bg-surface-muted px-3 py-1.5 text-sm font-semibold text-slate-600"
        >
          ← Back
        </button>
        <h1 className="text-lg font-bold text-slate-900">Insurance Readiness</h1>
      </div>

      {/* Rank card */}
      <Card className="overflow-hidden bg-gradient-to-br from-brand-600 to-brand-800 p-5 text-white">
        <div className="flex items-center gap-4">
          <span className="text-5xl">{rank.emoji}</span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium uppercase tracking-wider text-brand-100">
              Readiness rank
            </p>
            <p className="text-xl font-bold">{rank.title}</p>
            <p className="text-xs text-brand-100">{rank.blurb}</p>
          </div>
          <span className="text-3xl font-black">{pct}%</span>
        </div>
        {/* Milestone bar */}
        <div className="relative mt-4 h-3 rounded-full bg-white/20">
          <div
            className="h-full rounded-full bg-white transition-all"
            style={{ width: `${Math.max(pct, 2)}%` }}
          />
          {[20, 40, 60, 80].map((m) => (
            <span
              key={m}
              className="absolute top-0 h-full w-0.5 bg-brand-900/30"
              style={{ left: `${m}%` }}
            />
          ))}
        </div>
        <p className="mt-2 text-xs text-brand-100">
          {nextRank
            ? `${nextRank.min - pct}% to ${nextRank.emoji} ${nextRank.title} — ${Math.max(
                1,
                Math.ceil(((nextRank.min / 100) * owned.length - documented)),
              )} more item${Math.ceil((nextRank.min / 100) * owned.length - documented) === 1 ? '' : 's'} to document`
            : 'Maximum rank. Every single item is claim-ready.'}
        </p>
      </Card>

      {/* Gap chips */}
      <div className="grid grid-cols-3 gap-2">
        <GapChip emoji="📸" label="Need photo" count={missingPhotos} />
        <GapChip emoji="💰" label="Need value" count={missingValues} />
        <GapChip emoji="🧾" label="Need proof" count={missingProof} />
      </div>

      {/* Why it matters */}
      <details className="rounded-2xl border border-border bg-surface p-4">
        <summary className="cursor-pointer text-sm font-semibold text-slate-700">
          🔥 Why bother? (the house-fire test)
        </summary>
        <p className="mt-2 text-sm text-slate-500">
          After a loss, insurers ask for a list of what you owned, what it was
          worth, and proof you owned it. Most people have nothing — the claim
          drags for months and pays out a fraction. You&apos;ll have a digital
          twin, photos, receipts, values, and a provenance log for every item.
          Each item below is one tap away from being claim-proof.
        </p>
      </details>

      {/* Quest board */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-sm font-semibold tracking-wide text-slate-500 uppercase">
            Document quests {gaps.length > 0 && `(${gaps.length})`}
          </h2>
          <span className="text-xs text-slate-400">
            {documented}/{owned.length} done · 🧾 {receipts} on file
          </span>
        </div>

        {gaps.length === 0 ? (
          <Card className="p-6 text-center">
            <p className="text-3xl">🏆</p>
            <p className="mt-1 font-bold text-slate-900">Every item documented.</p>
            <p className="text-sm text-slate-500">
              Export the package below and sleep well.
            </p>
          </Card>
        ) : (
          <>
            {visibleGaps.map((g) => (
              <button
                key={g.item.id}
                type="button"
                onClick={() => navigate(`/containers/${g.item.boxId}?item=${g.item.id}`)}
                className="flex items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3 text-left shadow-sm transition-shadow active:shadow-none"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-800">
                    {g.item.name}
                  </p>
                  <p className="truncate text-xs text-slate-400">
                    in {g.boxLabel}
                    {g.atRisk > 0 && (
                      <span className="font-semibold text-amber-600">
                        {' '}· {formatCurrency(g.atRisk)} at risk
                      </span>
                    )}
                  </p>
                  <div className="mt-1 flex gap-1.5">
                    <Need done={!g.needsPhoto} emoji="📸" />
                    <Need done={!g.needsValue} emoji="💰" />
                    <Need done={!g.needsProof} emoji="🧾" />
                  </div>
                </div>
                <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-600">
                  Fix →
                </span>
              </button>
            ))}
            {gaps.length > visibleGaps.length && (
              <Button variant="ghost" block onClick={() => setShowAll(true)}>
                Show all {gaps.length} quests
              </Button>
            )}
          </>
        )}
      </section>

      {/* Provenance achievements */}
      <section className="flex flex-col gap-2">
        <h2 className="px-1 text-sm font-semibold tracking-wide text-slate-500 uppercase">
          Provenance badges
        </h2>
        {provenanceAchievements.map((a) => (
          <Card
            key={a.def.id}
            className={cn('flex items-center gap-3 p-3', a.unlocked && 'border-emerald-200 bg-emerald-50')}
          >
            <span className={cn('text-2xl', !a.unlocked && 'opacity-40 grayscale')}>
              {a.def.emoji}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-800">{a.def.title}</p>
              <p className="text-xs text-slate-400">{a.def.description}</p>
              {!a.unlocked && (
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-muted">
                  <div
                    className="h-full rounded-full bg-brand-500"
                    style={{ width: `${Math.min(100, (a.current / a.target) * 100)}%` }}
                  />
                </div>
              )}
            </div>
            <span className="text-xs font-bold text-slate-400">
              {a.unlocked ? '✅' : `${a.current}/${a.target}`}
            </span>
          </Card>
        ))}
      </section>

      {/* Export */}
      <Card className="flex flex-col gap-3 border-2 border-brand-200 p-4">
        <p className="text-sm text-slate-500">
          <span className="font-semibold text-slate-800">🛡️ Export Insurance Package</span>
          {' '}— the dossier, the digital twin, every photo, receipt, 3D model
          and provenance log, saved to your device and ready to send.
        </p>
        <Button
          block
          disabled={exporting}
          leftIcon={!isPro ? <LockIcon width={16} height={16} /> : undefined}
          onClick={handleExport}
        >
          {exporting ? 'Assembling package…' : 'Export Insurance Package'}
        </Button>
        {exportMsg && (
          <p
            className={cn(
              'text-xs font-medium',
              exportMsg.startsWith('✅') ? 'text-emerald-700' : 'text-red-600',
            )}
          >
            {exportMsg}
          </p>
        )}
        <button
          type="button"
          onClick={() => navigate('/settings')}
          className="flex items-center justify-center gap-1 text-xs font-medium text-slate-400"
        >
          More export options in Settings <ChevronRightIcon width={14} height={14} />
        </button>
      </Card>
    </div>
  )
}

function GapChip({ emoji, label, count }: { emoji: string; label: string; count: number }) {
  return (
    <div
      className={cn(
        'flex flex-col items-center rounded-2xl border px-2 py-3',
        count === 0 ? 'border-emerald-200 bg-emerald-50' : 'border-border bg-surface',
      )}
    >
      <span className="text-xl">{count === 0 ? '✅' : emoji}</span>
      <span className={cn('text-lg font-black', count === 0 ? 'text-emerald-600' : 'text-slate-900')}>
        {count}
      </span>
      <span className="text-center text-[10px] font-medium text-slate-400">{label}</span>
    </div>
  )
}

function Need({ done, emoji }: { done: boolean; emoji: string }) {
  return (
    <span
      className={cn(
        'rounded-md px-1.5 py-0.5 text-[11px]',
        done ? 'bg-emerald-100' : 'bg-surface-muted opacity-90 grayscale',
      )}
    >
      {emoji} {done ? '✓' : ''}
    </span>
  )
}
