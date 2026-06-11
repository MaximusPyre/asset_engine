import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { db } from '@/db/database'
import { tagsRepo } from '@/db/repositories'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { PageLoader } from '@/components/ui/Spinner'
import {
  BoxIcon,
  CheckIcon,
  ChevronRightIcon,
  PlusIcon,
  TagIcon,
} from '@/components/ui/Icon'
import { cn } from '@/lib/cn'
import { TAG_MATERIALS } from './tagMeta'
import { TagTargetPicker } from './TagTargetPicker'
import type { Id, TagMaterial, TagTargetType } from '@/types'

export function ClaimTagPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const code = (params.get('code') ?? '').toUpperCase()

  const [material, setMaterial] = useState<TagMaterial | undefined>(undefined)
  const [picker, setPicker] = useState<TagTargetType | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  const existing = useLiveQuery(
    () => (code ? tagsRepo.getByCode(code) : undefined),
    [code],
  )

  // Pre-fill material from the store waitlist purchase intent, if any.
  useEffect(() => {
    try {
      const hint = localStorage.getItem('manticore.tags.lastMaterial')
      if (hint) setMaterial(hint as TagMaterial)
    } catch {
      // ignore
    }
  }, [])

  const claimedTarget = useLiveQuery(async () => {
    if (!existing) return null
    if (existing.targetType === 'container') {
      const c = await db.boxes.get(existing.targetId)
      return c ? { kind: 'container' as const, id: c.id, name: c.label } : null
    }
    const it = await db.items.get(existing.targetId)
    return it ? { kind: 'item' as const, id: it.boxId, name: it.name } : null
  }, [existing?.id])

  const persistMaterial = (m?: TagMaterial) => {
    try {
      if (m) localStorage.setItem('manticore.tags.lastMaterial', m)
    } catch {
      // ignore
    }
  }

  const claimTo = async (targetType: TagTargetType, targetId: Id) => {
    setBusy(true)
    setError(undefined)
    try {
      persistMaterial(material)
      await tagsRepo.claim({ code, targetType, targetId, material })
      setPicker(null)
      if (targetType === 'item') {
        const it = await db.items.get(targetId)
        navigate(`/containers/${it?.boxId ?? ''}`, { replace: true })
      } else {
        navigate(`/containers/${targetId}`, { replace: true })
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not claim this tag.')
    } finally {
      setBusy(false)
    }
  }

  const createNew = () => {
    persistMaterial(material)
    const q = new URLSearchParams({ tag: code })
    if (material) q.set('material', material)
    navigate(`/containers/new?${q.toString()}`)
  }

  const codeValid = useMemo(() => /^MT-[A-Z0-9]+$/.test(code), [code])

  if (!code || !codeValid) {
    return (
      <>
        <TopBar title="Claim tag" back={() => navigate('/')} />
        <Card className="m-4 border-red-200 bg-red-50 p-4 text-sm text-red-700">
          That doesn&rsquo;t look like a Manticore tag code.
        </Card>
      </>
    )
  }

  if (existing === undefined) {
    return (
      <>
        <TopBar title="Claim tag" back={() => navigate('/')} />
        <PageLoader />
      </>
    )
  }

  // Already claimed → offer to open the bound target.
  if (existing) {
    return (
      <>
        <TopBar title="Tag claimed" back={() => navigate('/')} />
        <div className="flex flex-col gap-4 p-4">
          <Card className="flex flex-col items-center gap-3 p-6 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
              <CheckIcon width={28} height={28} />
            </span>
            <p className="text-sm text-slate-600">
              Tag <span className="font-mono font-semibold">{code}</span> is already linked
              {claimedTarget ? (
                <>
                  {' '}
                  to <span className="font-semibold">{claimedTarget.name}</span>.
                </>
              ) : (
                '.'
              )}
            </p>
            {claimedTarget && (
              <Button block onClick={() => navigate(`/containers/${claimedTarget.id}`)}>
                Open {claimedTarget.kind === 'item' ? 'container' : claimedTarget.name}
              </Button>
            )}
          </Card>
        </div>
      </>
    )
  }

  return (
    <>
      <TopBar title="Claim tag" subtitle={code} back={() => navigate('/')} />

      <div className="flex flex-col gap-5 p-4">
        <Card className="flex items-center gap-4 bg-gradient-to-br from-brand-600 to-brand-700 p-5 text-white">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/15">
            <TagIcon width={26} height={26} />
          </span>
          <div className="min-w-0">
            <p className="text-base font-bold">Unclaimed Manticore tag</p>
            <p className="text-xs text-brand-100">
              Link <span className="font-mono">{code}</span> to something so scanning it jumps
              straight there.
            </p>
          </div>
        </Card>

        <div className="flex flex-col gap-2">
          <h2 className="px-1 text-sm font-semibold tracking-wide text-slate-500 uppercase">
            Tag material (optional)
          </h2>
          <div className="grid grid-cols-3 gap-2">
            {TAG_MATERIALS.map((m) => (
              <button
                key={m.value}
                type="button"
                onClick={() => setMaterial((cur) => (cur === m.value ? undefined : m.value))}
                className={cn(
                  'flex flex-col items-center gap-1 rounded-xl border-2 p-2.5 text-center transition-colors',
                  material === m.value
                    ? 'border-brand-500 bg-brand-50'
                    : 'border-border bg-white active:bg-surface-muted',
                )}
              >
                <span className="text-xl leading-none">{m.emoji}</span>
                <span className="text-[11px] font-medium text-slate-600">{m.label}</span>
              </button>
            ))}
          </div>
        </div>

        {error && (
          <Card className="border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</Card>
        )}

        <div className="flex flex-col gap-2">
          <h2 className="px-1 text-sm font-semibold tracking-wide text-slate-500 uppercase">
            Link this tag to
          </h2>

          <ActionRow
            icon={<PlusIcon width={20} height={20} />}
            title="A new container"
            subtitle="Create a container and bind this tag to it"
            onClick={createNew}
            disabled={busy}
          />
          <ActionRow
            icon={<BoxIcon width={20} height={20} />}
            title="An existing container"
            subtitle="Pick a backpack, toolbox, shelf…"
            onClick={() => setPicker('container')}
            disabled={busy}
          />
          <ActionRow
            icon={<TagIcon width={20} height={20} />}
            title="An existing item"
            subtitle="Bind to a single tracked item"
            onClick={() => setPicker('item')}
            disabled={busy}
          />
        </div>

        <Button variant="ghost" block onClick={() => navigate('/')} disabled={busy}>
          Save for later
        </Button>
      </div>

      <TagTargetPicker
        open={picker !== null}
        mode={picker ?? 'container'}
        onClose={() => setPicker(null)}
        onPick={claimTo}
      />
    </>
  )
}

function ActionRow({
  icon,
  title,
  subtitle,
  onClick,
  disabled,
}: {
  icon: React.ReactNode
  title: string
  subtitle: string
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex w-full items-center gap-3 rounded-2xl border border-border bg-surface p-4 text-left shadow-sm transition active:bg-surface-muted disabled:opacity-60"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-slate-900">{title}</span>
        <span className="block text-xs text-slate-500">{subtitle}</span>
      </span>
      <ChevronRightIcon className="shrink-0 text-slate-300" />
    </button>
  )
}
