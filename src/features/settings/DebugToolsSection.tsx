import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate } from 'react-router-dom'
import { db } from '@/db/database'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { generateTagCode } from '@/lib/ids'
import { containerEmoji } from '@/features/containers/containerTypes'
import {
  addDebugItems,
  addRandomDebugItems,
  clearDebugItems,
  fillBackpackWithDebugItems,
} from '@/dev/debugItems'
import { cn } from '@/lib/cn'
import type { Id } from '@/types'

/** Dev-only tools for populating containers to test transfer flows. */
export function DebugToolsSection() {
  const navigate = useNavigate()
  const containers = useLiveQuery(() => db.boxes.orderBy('label').toArray(), [])
  const [targetId, setTargetId] = useState<Id | null>(null)
  const [msg, setMsg] = useState<string>()
  const [busy, setBusy] = useState(false)

  const targets = containers ?? []

  useEffect(() => {
    if (!targetId && targets.length > 0) {
      const preferred = targets.find((c) => c.isMobile) ?? targets[0]
      if (preferred) setTargetId(preferred.id)
    }
  }, [targets, targetId])

  const run = async (fn: () => Promise<string>) => {
    if (!targetId) return
    setBusy(true)
    setMsg(undefined)
    try {
      setMsg(await fn())
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Failed')
    } finally {
      setBusy(false)
    }
  }

  if (targets.length === 0) return null

  return (
    <div className="flex flex-col gap-1.5">
      <h2 className="px-1 text-sm font-semibold tracking-wide text-slate-500 uppercase">
        Developer
      </h2>
      <Card className="flex flex-col gap-3 border-dashed border-slate-300 p-4">
        <p className="text-xs text-slate-500">
          Quick-fill containers with fake gear to test transfers and arrival flows.
        </p>

        {targets.length === 0 ? (
          <p className="text-sm text-slate-500">Create a container first.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto">
              {targets.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setTargetId(c.id)}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-xs font-medium',
                    targetId === c.id
                      ? 'border-brand-500 bg-brand-50 text-brand-700'
                      : 'border-border bg-white text-slate-600',
                  )}
                >
                  {containerEmoji(c.containerType)} {c.label}
                </button>
              ))}
            </div>

            <Button
              block
              variant="secondary"
              disabled={busy || !targetId}
              onClick={() => run(() => addRandomDebugItems(targetId!))}
            >
              Add random test items
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="secondary"
                disabled={busy || !targetId}
                onClick={() => run(() => addDebugItems(targetId!, 10))}
              >
                Add 10 items
              </Button>
              <Button
                variant="secondary"
                disabled={busy || !targetId}
                onClick={() => run(() => addDebugItems(targetId!, 50))}
              >
                Add 50 items
              </Button>
            </div>
            <Button
              block
              variant="secondary"
              disabled={busy || !targetId}
              onClick={() => run(() => fillBackpackWithDebugItems(targetId!))}
            >
              Fill backpack
            </Button>
            <Button
              block
              variant="ghost"
              className="text-red-600"
              disabled={busy}
              onClick={() => run(() => clearDebugItems(targetId ?? undefined))}
            >
              Clear debug items
            </Button>
          </>
        )}

        <Button
          block
          variant="secondary"
          onClick={() => navigate(`/tags/claim?code=${generateTagCode()}`)}
        >
          Simulate unclaimed tag scan
        </Button>

        {msg && (
          <p className="rounded-lg bg-surface-muted px-3 py-2 text-sm text-slate-600">{msg}</p>
        )}
      </Card>
    </div>
  )
}
