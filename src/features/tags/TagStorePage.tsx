import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate } from 'react-router-dom'
import { db } from '@/db/database'
import { tagsRepo } from '@/db/repositories'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { CheckIcon, TagIcon } from '@/components/ui/Icon'
import { cn } from '@/lib/cn'
import { useGame } from '@/features/game/useGame'
import {
  MOUNT_CATEGORIES,
  STORE_PACKS,
  STORE_PRODUCTS,
  type MountCategory,
  type StorePack,
  type StoreProduct,
} from './storeCatalog'

const WAITLIST_KEY = 'manticore.tags.waitlist'

function readWaitlist(): Set<string> {
  try {
    const raw = localStorage.getItem(WAITLIST_KEY)
    return raw ? new Set(JSON.parse(raw) as string[]) : new Set()
  } catch {
    return new Set()
  }
}

export function TagStorePage() {
  const navigate = useNavigate()
  const [filter, setFilter] = useState<MountCategory | 'all'>('all')
  const [product, setProduct] = useState<StoreProduct | null>(null)
  const [pack, setPack] = useState<StorePack | null>(null)
  const [waitlist, setWaitlist] = useState<Set<string>>(() => readWaitlist())
  const playerLevel = useGame().level.level

  const containerCount = useLiveQuery(() => db.boxes.count(), [])
  const taggedIds = useLiveQuery(() => tagsRepo.taggedContainerIds(), [])

  const untagged = useMemo(() => {
    if (containerCount == null || !taggedIds) return null
    return Math.max(0, containerCount - taggedIds.size)
  }, [containerCount, taggedIds])

  const products = useMemo(
    () => (filter === 'all' ? STORE_PRODUCTS : STORE_PRODUCTS.filter((p) => p.category === filter)),
    [filter],
  )

  const joinWaitlist = (id: string) => {
    const next = new Set(waitlist)
    next.add(id)
    setWaitlist(next)
    try {
      localStorage.setItem(WAITLIST_KEY, JSON.stringify([...next]))
    } catch {
      // ignore
    }
  }

  return (
    <>
      <TopBar
        title="Manticore Tags"
        subtitle="Give every container an identity"
        back={() => navigate('/settings')}
      />

      <div className="flex flex-col gap-5 p-4">
        <Card className="flex flex-col gap-2 bg-gradient-to-br from-slate-900 to-slate-800 p-5 text-white">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/10">
            <TagIcon width={24} height={24} />
          </span>
          <p className="text-lg font-bold">Tags are an upgrade, not a requirement</p>
          <p className="text-sm text-slate-300">
            Start without tags — search, photos and the World tree already find everything.
            Add tags when your inventory grows so one scan opens a container. Stick, hang,
            magnet, screw, clip, tie, or tap — pick the mount that fits the object.
          </p>
        </Card>

        {untagged != null && untagged > 0 && (
          <Card className="flex items-center gap-3 border-brand-200 bg-brand-50 p-4">
            <span className="text-2xl leading-none">📦</span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900">
                {untagged} container{untagged === 1 ? '' : 's'} without a tag
              </p>
              <p className="text-xs text-slate-500">
                A starter pack covers your most-used containers.
              </p>
            </div>
          </Card>
        )}

        {/* Packs */}
        <section className="flex flex-col gap-2">
          <h2 className="px-1 text-sm font-semibold tracking-wide text-slate-500 uppercase">
            Bundles
          </h2>
          <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1">
            {STORE_PACKS.map((p) => {
              const locked = (p.minLevel ?? 0) > playerLevel
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPack(p)}
                  className={cn(
                    'flex w-44 shrink-0 snap-start flex-col gap-2 rounded-2xl border border-border bg-surface p-4 text-left shadow-sm active:bg-surface-muted',
                    locked && 'opacity-75',
                  )}
                >
                  <span
                    className={cn(
                      'flex h-11 w-11 items-center justify-center rounded-xl text-2xl',
                      locked && 'grayscale',
                    )}
                    style={{ backgroundColor: `${p.accent}1a` }}
                  >
                    {p.emoji}
                  </span>
                  <span className="text-sm font-semibold text-slate-900">{p.name}</span>
                  <span className="text-xs text-slate-500">{p.bestFor}</span>
                  <span className="mt-auto pt-1 text-sm font-bold" style={{ color: p.accent }}>
                    {locked ? `🔒 Level ${p.minLevel}` : p.price}
                  </span>
                </button>
              )
            })}
          </div>
        </section>

        {/* Mount-type filter */}
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          <FilterChip
            label="All"
            emoji="✨"
            active={filter === 'all'}
            onClick={() => setFilter('all')}
          />
          {MOUNT_CATEGORIES.map((c) => (
            <FilterChip
              key={c.id}
              label={c.label}
              emoji={c.emoji}
              active={filter === c.id}
              onClick={() => setFilter(c.id)}
            />
          ))}
        </div>

        {/* Products */}
        <div className="flex flex-col gap-3">
          {products.map((p) => (
            <ProductCard
              key={p.id}
              product={p}
              playerLevel={playerLevel}
              onSelect={() => setProduct(p)}
              waitlisted={waitlist.has(p.id)}
            />
          ))}
        </div>

        <p className="px-1 text-center text-xs text-slate-400">
          Tags ship with unique unclaimed codes. Scan one to link it to a container or item.
          Already have a tag?{' '}
          <button
            type="button"
            onClick={() => navigate('/scan')}
            className="font-medium text-brand-600 underline-offset-2 active:underline"
          >
            Scan it now
          </button>
          .
        </p>
      </div>

      <ProductModal
        product={product}
        playerLevel={playerLevel}
        onClose={() => setProduct(null)}
        waitlisted={product ? waitlist.has(product.id) : false}
        onJoin={joinWaitlist}
      />
      <PackModal
        pack={pack}
        playerLevel={playerLevel}
        onClose={() => setPack(null)}
        waitlisted={pack ? waitlist.has(pack.id) : false}
        onJoin={joinWaitlist}
      />
    </>
  )
}

function FilterChip({
  label,
  emoji,
  active,
  onClick,
}: {
  label: string
  emoji: string
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
        active
          ? 'border-brand-500 bg-brand-500 text-white'
          : 'border-border bg-surface text-slate-600 active:bg-surface-muted',
      )}
    >
      <span className="text-sm leading-none">{emoji}</span>
      {label}
    </button>
  )
}

function ProductCard({
  product,
  playerLevel,
  onSelect,
  waitlisted,
}: {
  product: StoreProduct
  playerLevel: number
  onSelect: () => void
  waitlisted: boolean
}) {
  const locked = (product.minLevel ?? 0) > playerLevel
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        'flex items-center gap-4 rounded-2xl border border-border bg-surface p-4 text-left shadow-sm transition active:bg-surface-muted',
        locked && 'opacity-75',
      )}
    >
      <span
        className={cn(
          'flex h-14 w-14 shrink-0 items-center justify-center rounded-xl text-3xl',
          locked && 'grayscale',
        )}
        style={{ backgroundColor: `${product.accent}1a` }}
      >
        {product.emoji}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <p className="truncate font-semibold text-slate-900">{product.name}</p>
          {product.nfcOption && (
            <span className="shrink-0 rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-medium text-violet-600">
              NFC option
            </span>
          )}
          {product.comingSoon && (
            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500">
              Soon
            </span>
          )}
          {waitlisted && (
            <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-600">
              Waitlist
            </span>
          )}
        </div>
        <p className="truncate text-xs text-slate-500">{product.tagline}</p>
        <p className="mt-1 truncate text-xs text-slate-400">Best for {product.bestFor}</p>
      </div>
      <span className="shrink-0 text-sm font-bold" style={{ color: product.accent }}>
        {locked ? `🔒 Lv ${product.minLevel}` : product.price}
      </span>
    </button>
  )
}

function ProductModal({
  product,
  playerLevel,
  onClose,
  waitlisted,
  onJoin,
}: {
  product: StoreProduct | null
  playerLevel: number
  onClose: () => void
  waitlisted: boolean
  onJoin: (id: string) => void
}) {
  const [nfc, setNfc] = useState(false)
  if (!product) return null
  const locked = (product.minLevel ?? 0) > playerLevel
  return (
    <Modal open={product !== null} onClose={onClose} title={product.name}>
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-4">
          <span
            className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl text-4xl"
            style={{ backgroundColor: `${product.accent}1a` }}
          >
            {product.emoji}
          </span>
          <div>
            <p className="text-2xl font-bold" style={{ color: product.accent }}>
              {product.price}
            </p>
            <p className="text-sm text-slate-500">{product.quantity}</p>
          </div>
        </div>

        <div className="rounded-xl bg-surface-muted p-3 text-sm text-slate-600">
          <p className="font-medium text-slate-700">Best for</p>
          <p>{product.bestFor}</p>
        </div>

        {product.nfcOption && (
          <button
            type="button"
            onClick={() => setNfc((v) => !v)}
            className="flex items-center justify-between rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-left"
          >
            <span>
              <span className="block text-sm font-medium text-violet-800">
                📡 Add NFC (tap to open)
              </span>
              <span className="block text-xs text-violet-500">
                Embedded NFC chip · QR always included
              </span>
            </span>
            <span
              className={cn(
                'relative h-6 w-11 shrink-0 rounded-full transition-colors',
                nfc ? 'bg-violet-600' : 'bg-slate-300',
              )}
            >
              <span
                className={cn(
                  'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform',
                  nfc ? 'translate-x-[22px]' : 'translate-x-0.5',
                )}
              />
            </span>
          </button>
        )}

        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {product.comingSoon
            ? 'Printable DIY sheets are coming to a future update.'
            : 'The Manticore Tag store is launching soon. Join the waitlist and we’ll let you know the moment these ship.'}
        </div>

        {locked ? (
          <div className="rounded-xl bg-surface-muted px-4 py-3.5 text-center">
            <p className="text-sm font-bold text-slate-600">
              🔒 Unlocks at level {product.minLevel}
            </p>
            <p className="mt-0.5 text-xs text-slate-400">
              You're level {playerLevel} — keep cataloguing to earn the right to
              buy this gear.
            </p>
          </div>
        ) : waitlisted ? (
          <Button block size="lg" disabled leftIcon={<CheckIcon width={18} height={18} />}>
            You’re on the waitlist
          </Button>
        ) : (
          <Button block size="lg" onClick={() => onJoin(product.id)}>
            Notify me at launch
          </Button>
        )}
      </div>
    </Modal>
  )
}

function PackModal({
  pack,
  playerLevel,
  onClose,
  waitlisted,
  onJoin,
}: {
  pack: StorePack | null
  playerLevel: number
  onClose: () => void
  waitlisted: boolean
  onJoin: (id: string) => void
}) {
  if (!pack) return null
  const locked = (pack.minLevel ?? 0) > playerLevel
  return (
    <Modal open={pack !== null} onClose={onClose} title={pack.name}>
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-4">
          <span
            className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl text-4xl"
            style={{ backgroundColor: `${pack.accent}1a` }}
          >
            {pack.emoji}
          </span>
          <div>
            <p className="text-2xl font-bold" style={{ color: pack.accent }}>
              {pack.price}
            </p>
            <p className="text-sm text-slate-500">{pack.bestFor}</p>
          </div>
        </div>

        <div className="rounded-xl bg-surface-muted p-3">
          <p className="mb-1 text-sm font-medium text-slate-700">What’s inside</p>
          <ul className="flex flex-col gap-1">
            {pack.contents.map((c) => (
              <li key={c} className="flex items-center gap-2 text-sm text-slate-600">
                <CheckIcon width={15} height={15} className="shrink-0 text-emerald-500" />
                {c}
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          The Manticore Tag store is launching soon. Join the waitlist and we’ll let you know
          the moment these ship.
        </div>

        {locked ? (
          <div className="rounded-xl bg-surface-muted px-4 py-3.5 text-center">
            <p className="text-sm font-bold text-slate-600">
              🔒 Unlocks at level {pack.minLevel}
            </p>
            <p className="mt-0.5 text-xs text-slate-400">
              You're level {playerLevel} — keep cataloguing to earn the right to
              buy this pack.
            </p>
          </div>
        ) : waitlisted ? (
          <Button block size="lg" disabled leftIcon={<CheckIcon width={18} height={18} />}>
            You’re on the waitlist
          </Button>
        ) : (
          <Button block size="lg" onClick={() => onJoin(pack.id)}>
            Notify me at launch
          </Button>
        )}
      </div>
    </Modal>
  )
}
