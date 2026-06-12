import { useState } from 'react'
import { itemsRepo } from '@/db/repositories'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Spinner } from '@/components/ui/Spinner'
import { formatCurrency } from '@/lib/format'
import { usePro } from '@/features/pro/ProContext'
import { emitLoot } from '@/features/game/wallet'
import { receiptImportDiamondCost } from '@/features/game/economy'
import { captureReceipt, type ReceiptScan } from './receiptOcr'
import {
  parseReceiptWithAI,
  receiptImportEnabled,
  type ParsedReceipt,
} from './receiptImport'

/**
 * AI receipt import flow: scan → AI extracts line items → review checklist →
 * bulk add. Every imported item lands pre-documented: purchase date, unit
 * cost, and the receipt photo attached — instant provenance.
 */

type Phase =
  | { step: 'idle' }
  | { step: 'working'; label: string }
  | { step: 'review'; scan: ReceiptScan; parsed: ParsedReceipt; checked: boolean[] }
  | { step: 'done'; added: number }

export function ReceiptImportSheet({
  boxId,
  open,
  onClose,
}: {
  boxId: string
  open: boolean
  onClose: () => void
}) {
  const { isPro, openPaywall } = usePro()
  const [phase, setPhase] = useState<Phase>({ step: 'idle' })
  const [error, setError] = useState<string | null>(null)
  const cost = receiptImportDiamondCost(isPro)

  const close = () => {
    setPhase({ step: 'idle' })
    setError(null)
    onClose()
  }

  const scan = async () => {
    setError(null)
    setPhase({ step: 'working', label: 'Opening camera…' })
    try {
      const captured = await captureReceipt()
      if (!captured) {
        setPhase({ step: 'idle' })
        return
      }
      setPhase({ step: 'working', label: 'AI is reading the receipt…' })
      const parsed = await parseReceiptWithAI(captured)
      setPhase({
        step: 'review',
        scan: captured,
        parsed,
        checked: parsed.items.map(() => true),
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Receipt import failed.')
      setPhase({ step: 'idle' })
    }
  }

  const toggle = (i: number) => {
    if (phase.step !== 'review') return
    const checked = [...phase.checked]
    checked[i] = !checked[i]
    setPhase({ ...phase, checked })
  }

  const addSelected = async () => {
    if (phase.step !== 'review') return
    const { parsed, scan: captured, checked } = phase
    const selected = parsed.items.filter((_, i) => checked[i])
    if (selected.length === 0) return
    setPhase({ step: 'working', label: `Adding ${selected.length} items…` })
    try {
      for (const it of selected) {
        await itemsRepo.create({
          boxId,
          name: it.name,
          quantity: it.quantity,
          purchaseDate: parsed.date,
          purchaseCost: it.price,
          receipt: captured.receipt,
        })
      }
      emitLoot(`🧾 +${selected.length} documented items imported!`)
      setPhase({ step: 'done', added: selected.length })
    } catch {
      setError('Saving failed — the receipt data is still on screen, try again.')
      setPhase({ step: 'review', scan: captured, parsed, checked })
    }
  }

  if (!receiptImportEnabled()) return null

  return (
    <Modal open={open} onClose={close} title="🧾 Import from receipt">
      {phase.step === 'idle' && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-slate-600">
            Snap a receipt and the AI turns every line into an inventory item —
            with purchase date, cost, and the receipt photo already attached.
          </p>
          <p className="text-xs text-slate-400">
            You review the list before anything is added. Photos are optional —
            add them later by tapping any item.
          </p>
          <Button block onClick={() => void scan()}>
            {cost > 0 ? `📸 Scan receipt · ${cost} 💎` : '📸 Scan receipt · free with Pro'}
          </Button>
          {!isPro && (
            <button
              type="button"
              onClick={() => openPaywall('insurance')}
              className="text-xs font-semibold text-violet-600"
            >
              👑 Pro imports receipts free
            </button>
          )}
          {error && (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>
          )}
        </div>
      )}

      {phase.step === 'working' && (
        <div className="flex flex-col items-center gap-3 py-8">
          <Spinner />
          <p className="text-sm text-slate-500">{phase.label}</p>
        </div>
      )}

      {phase.step === 'review' && (
        <div className="flex flex-col gap-3">
          <p className="text-xs text-slate-500">
            {phase.parsed.merchant ? `${phase.parsed.merchant} — ` : ''}
            {phase.parsed.date ?? 'date unknown'}
            {phase.parsed.total != null && ` — total ${formatCurrency(phase.parsed.total)}`}
          </p>
          <div className="flex max-h-72 flex-col gap-1 overflow-y-auto">
            {phase.parsed.items.map((it, i) => (
              <button
                key={i}
                type="button"
                onClick={() => toggle(i)}
                className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-sm transition-colors ${
                  phase.checked[i]
                    ? 'border-emerald-300 bg-emerald-50'
                    : 'border-slate-200 bg-white opacity-50'
                }`}
              >
                <span className="text-base">{phase.checked[i] ? '✅' : '⬜'}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-slate-800">
                    {it.name}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {it.quantity > 1 ? `×${it.quantity}` : ''}
                    {it.quantity > 1 && it.price != null ? ' · ' : ''}
                    {it.price != null ? `${formatCurrency(it.price)} each` : ''}
                  </span>
                </span>
              </button>
            ))}
          </div>
          <Button block onClick={() => void addSelected()}>
            Add {phase.checked.filter(Boolean).length} items to this container
          </Button>
          <p className="text-center text-[11px] text-slate-400">
            Each gets the receipt, date & cost attached automatically.
          </p>
        </div>
      )}

      {phase.step === 'done' && (
        <div className="flex flex-col items-center gap-3 py-4 text-center">
          <span className="text-4xl">🎉</span>
          <p className="text-sm font-semibold text-slate-800">
            {phase.added} items imported, fully documented.
          </p>
          <p className="text-xs text-slate-500">
            Want photos on them? Tap any item to add one — or don't, they're
            already insurance-ready.
          </p>
          <Button block variant="secondary" onClick={close}>
            Done
          </Button>
        </div>
      )}
    </Modal>
  )
}
