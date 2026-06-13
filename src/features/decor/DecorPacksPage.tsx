import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate } from 'react-router-dom'
import { db } from '@/db/database'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { PageLoader } from '@/components/ui/Spinner'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Model3DViewer } from '@/features/scan3d/Model3DViewer'
import { MANTICORE_3D_ENDPOINT } from '@/features/scan3d/mesh3d'
import { decorPackDiamondCost, type DecorPackSize } from '@/features/game/economy'
import { useWallet, emitLoot } from '@/features/game/wallet'
import { PACK_THEMES, RARITY_INFO, buyDecorPack, type PackTheme } from './decorPacks'
import { buildListingDraftForDecor } from '@/features/resell/listingDraft'
import { ResellListSheet } from '@/features/resell/ResellListSheet'
import type { DecorItem } from '@/types'

/**
 * Decor Packs — the gacha shop + collection for DIGITAL-ONLY cosmetics.
 * Forging runs in the cloud; unopened packs show live progress, and ready
 * packs open with a card-flip reveal.
 */
export function DecorPacksPage() {
  const navigate = useNavigate()
  const wallet = useWallet()
  const decor = useLiveQuery(() => db.decor.orderBy('createdAt').reverse().toArray(), [])
  const [busyBuy, setBusyBuy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [openingPack, setOpeningPack] = useState<string | null>(null)
  const [viewing, setViewing] = useState<DecorItem | null>(null)
  const [deleting, setDeleting] = useState<DecorItem | null>(null)
  const [exporting, setExporting] = useState(false)
  const [resellOpen, setResellOpen] = useState(false)
  const [resellDecor, setResellDecor] = useState<DecorItem | null>(null)


  const packs = useMemo(() => {
    const byPack = new Map<string, DecorItem[]>()
    for (const d of decor ?? []) {
      ;(byPack.get(d.packId) ?? byPack.set(d.packId, []).get(d.packId)!).push(d)
    }
    return byPack
  }, [decor])

  // Unopened = packs with at least one unrevealed card.
  const unopened = useMemo(
    () =>
      [...packs.entries()].filter(([, items]) => items.some((d) => !d.revealed)),
    [packs],
  )
  const collection = useMemo(
    () => (decor ?? []).filter((d) => d.revealed && d.stage === 'ready'),
    [decor],
  )

  if (!decor) return <PageLoader />

  const configured = MANTICORE_3D_ENDPOINT !== ''

  const buy = async (theme: PackTheme, size: DecorPackSize) => {
    setError(null)
    setBusyBuy(`${theme}:${size}`)
    try {
      await buyDecorPack(theme, size)
      emitLoot(
        size === 1
          ? '✨ Forging your decor now!'
          : '✨ Pack purchased — forging your decor now!',
      )
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Purchase failed.'
      if (!msg.startsWith('Cancelled')) setError(msg)
    } finally {
      setBusyBuy(null)
    }
  }

  return (
    <>
      <TopBar title="Decor Packs" subtitle="AI-forged cosmetics — digital only" back={() => navigate(-1)} />

      <div className="flex flex-col gap-4 p-4">
        <Card className="flex items-center justify-between bg-gradient-to-r from-violet-600 to-fuchsia-600 p-4 text-white">
          <div>
            <p className="text-sm font-bold">Your diamonds</p>
            <p className="text-[11px] text-violet-100">
              Every pull is a unique, freshly-forged 3D model
            </p>
          </div>
          <span className="rounded-full bg-white/20 px-3 py-1.5 text-lg font-extrabold">
            💎 {wallet.diamonds}
          </span>
        </Card>

        <p className="rounded-2xl border border-dashed border-amber-300 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-800">
          🎨 <strong>Digital decor only.</strong> Pack pulls are cosmetic 3D
          models for your island and rooms — they are <strong>not</strong> real
          items, carry no value, and never appear in your inventory, ledger or
          insurance exports.
        </p>

        {!configured && (
          <Card className="p-4 text-sm text-slate-500">
            Decor packs need Manticore Cloud, which isn't configured in this build.
          </Card>
        )}

        {/* Shop */}
        <div className="grid grid-cols-1 gap-3">
          {PACK_THEMES.map((t) => (
            <Card key={t.id} className="flex flex-col gap-3 p-4">
              <div className="flex items-center gap-3">
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-100 to-fuchsia-100 text-3xl">
                  {t.emoji}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-800">{t.name}</p>
                  <p className="text-xs text-slate-500">{t.blurb}</p>
                  <p className="mt-0.5 text-[10px] font-semibold text-slate-400">
                    Rarity odds: 60 / 25 / 12 / 3
                  </p>
                </div>
              </div>
              <div className="flex gap-2">
                {([1, 3] as const).map((size) => (
                  <button
                    key={size}
                    type="button"
                    disabled={!configured || busyBuy != null}
                    onClick={() => void buy(t.id, size)}
                    className={`flex-1 rounded-xl px-3 py-2 text-sm font-bold text-white disabled:opacity-40 ${
                      size === 3 ? 'bg-violet-600' : 'bg-slate-700'
                    }`}
                  >
                    {busyBuy === `${t.id}:${size}`
                      ? '…'
                      : size === 1
                        ? `1 pull · 💎 ${decorPackDiamondCost(1)}`
                        : `3 pulls · 💎 ${decorPackDiamondCost(3)}`}
                  </button>
                ))}
              </div>
            </Card>
          ))}
        </div>

        {error && (
          <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
        )}

        {/* Unopened packs */}
        {unopened.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="px-1 text-sm font-semibold tracking-wide text-slate-500 uppercase">
              Your packs
            </h2>
            {unopened.map(([packId, items]) => {
              const ready = items.filter((d) => d.stage === 'ready').length
              const failed = items.filter((d) => d.stage === 'failed').length
              const done = ready + failed === items.length
              return (
                <button
                  key={packId}
                  type="button"
                  disabled={!done}
                  onClick={() => setOpeningPack(packId)}
                  className={`relative overflow-hidden rounded-2xl p-5 text-left text-white shadow-lg ${
                    done
                      ? 'animate-pulse bg-gradient-to-br from-amber-500 via-fuchsia-600 to-violet-700'
                      : 'bg-gradient-to-br from-slate-600 to-slate-800'
                  }`}
                >
                  <p className="text-lg font-extrabold">
                    {done ? '🎁 Pack ready — tap to open!' : '⚒️ Forging your decor…'}
                  </p>
                  <p className="text-xs text-white/70">
                    {done
                      ? `${ready} model${ready === 1 ? '' : 's'} inside${failed ? ` (${failed} failed — not charged for quality)` : ''}`
                      : `${ready}/${items.length} forged · takes a few minutes, you can leave this page`}
                  </p>
                </button>
              )
            })}
          </section>
        )}

        {/* Collection */}
        <section className="flex flex-col gap-2">
          <h2 className="px-1 text-sm font-semibold tracking-wide text-slate-500 uppercase">
            Collection ({collection.length})
          </h2>
          {collection.length === 0 ? (
            <Card className="p-6 text-center text-sm text-slate-500">
              No decor yet — open a pack! Pulls can be planted on your world
              island or applied as skins to furniture and doors.
            </Card>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              {collection.map((d) => (
                <DecorTile key={d.id} decor={d} onClick={() => setViewing(d)} />
              ))}
            </div>
          )}
        </section>

        <p className="text-center text-[11px] leading-relaxed text-slate-400">
          Plants & exterior pieces: plant them from your building's world
          island. Skins: open a room → tap furniture → 🎨 Skin.
        </p>
      </div>

      {/* Pack opening (card flip reveal) */}
      {openingPack && (
        <PackReveal
          items={(packs.get(openingPack) ?? []).filter((d) => d.stage !== 'failed')}
          onClose={() => setOpeningPack(null)}
        />
      )}

      {/* Decor detail */}
      {viewing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-5 backdrop-blur-sm"
          onClick={() => setViewing(null)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between">
              <span
                className="rounded-full px-2.5 py-0.5 text-[10px] font-extrabold text-white uppercase"
                style={{ backgroundColor: RARITY_INFO[viewing.rarity].color }}
              >
                {RARITY_INFO[viewing.rarity].label}
              </span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">
                🎨 digital decor
              </span>
            </div>
            <p className="text-base font-bold text-slate-900">{viewing.name}</p>
            <p className="mb-2 text-xs text-slate-400">
              {viewing.kind === 'plant' && '🌱 Plantable on your world island'}
              {viewing.kind === 'exterior' && '🏝️ Placeable on your world island'}
              {viewing.kind === 'furniture-skin' && '🛋️ Apply as a skin to any furniture'}
              {viewing.kind === 'structure-skin' &&
                `🚪 Apply as a skin to a ${viewing.skinFor ?? 'structure'}`}
            </p>
            {viewing.model3d && <Model3DViewer glb={viewing.model3d} />}
            <div className="mt-3 flex flex-col gap-2">
              {viewing.model3d && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={async () => {
                      setExporting(true)
                      try {
                        const { shareOrDownload } = await import('@/lib/labelRender')
                        const safe = viewing.name.replace(/[^\w-]+/g, '_').slice(0, 40)
                        await shareOrDownload(
                          viewing.model3d!,
                          `${safe}.glb`,
                          `${viewing.name} — textured 3D model`,
                        )
                      } finally {
                        setExporting(false)
                      }
                    }}
                    className="rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-700"
                  >
                    {exporting ? 'Exporting…' : '🧊 Export for 3D print'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setResellDecor(viewing)
                      setResellOpen(true)
                    }}
                    className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700"
                  >
                    🏷️ Print & list
                  </button>
                </div>
              )}
              <p className="text-[10px] leading-relaxed text-slate-400">
                Baby flow: pull → export textured GLB → print → list on eBay.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDeleting(viewing)
                    setViewing(null)
                  }}
                  className="rounded-xl border border-red-200 px-3 py-2 text-xs font-semibold text-red-600"
                >
                  Delete
                </button>
                <button
                  type="button"
                  onClick={() => setViewing(null)}
                  className="flex-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {resellDecor && (
        <ResellListSheet
          open={resellOpen}
          onClose={() => {
            setResellOpen(false)
            setResellDecor(null)
          }}
          draft={buildListingDraftForDecor(
            resellDecor.name,
            RARITY_INFO[resellDecor.rarity].label,
          )}
          itemId={resellDecor.id}
        />
      )}

      <ConfirmDialog
        open={deleting != null}
        title="Delete this decor?"
        message={`${deleting?.name ?? ''} will be gone forever (it was AI-generated and can't be re-forged).`}
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          if (deleting) void db.decor.delete(deleting.id)
          setDeleting(null)
        }}
        onCancel={() => setDeleting(null)}
      />
    </>
  )
}

function DecorTile({ decor, onClick }: { decor: DecorItem; onClick: () => void }) {
  const info = RARITY_INFO[decor.rarity]
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col gap-1 rounded-2xl border-2 bg-white p-3 text-left"
      style={{ borderColor: info.color }}
    >
      <span className="text-2xl">
        {decor.kind === 'plant'
          ? '🌱'
          : decor.kind === 'exterior'
            ? '🏝️'
            : decor.kind === 'structure-skin'
              ? '🚪'
              : '🛋️'}
      </span>
      <span className="truncate text-xs font-bold text-slate-800">{decor.name}</span>
      <span
        className="self-start rounded-full px-2 py-0.5 text-[9px] font-extrabold text-white uppercase"
        style={{ backgroundColor: info.color }}
      >
        {info.label}
      </span>
    </button>
  )
}

/** Full-screen card flip reveal — the dopamine moment. */
function PackReveal({ items, onClose }: { items: DecorItem[]; onClose: () => void }) {
  const [flipped, setFlipped] = useState<Set<string>>(new Set())

  const flip = (d: DecorItem) => {
    if (flipped.has(d.id)) return
    setFlipped((prev) => new Set(prev).add(d.id))
    void db.decor.update(d.id, { revealed: true })
  }

  const allFlipped = items.every((d) => flipped.has(d.id))

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-slate-950/95 p-5 backdrop-blur">
      <p className="text-center text-lg font-extrabold text-white">
        {allFlipped ? '✨ Nice pulls!' : 'Tap the cards to reveal'}
      </p>
      <div className="flex w-full max-w-md flex-col gap-3">
        {items.map((d) => {
          const info = RARITY_INFO[d.rarity]
          const isFlipped = flipped.has(d.id)
          return (
            <button
              key={d.id}
              type="button"
              onClick={() => flip(d)}
              className="relative h-40 w-full [perspective:1000px]"
            >
              <div
                className="absolute inset-0 transition-transform duration-700 [transform-style:preserve-3d]"
                style={{ transform: isFlipped ? 'rotateY(180deg)' : undefined }}
              >
                {/* Back of card */}
                <div className="absolute inset-0 flex items-center justify-center rounded-2xl bg-gradient-to-br from-violet-700 to-fuchsia-800 text-5xl shadow-xl [backface-visibility:hidden]">
                  🎴
                </div>
                {/* Front (revealed) */}
                <div
                  className="absolute inset-0 flex [transform:rotateY(180deg)] items-center gap-3 rounded-2xl bg-white p-3 shadow-xl [backface-visibility:hidden]"
                  style={{ boxShadow: isFlipped ? `0 0 32px ${info.glow}` : undefined }}
                >
                  <div className="h-full w-32 shrink-0 overflow-hidden rounded-xl bg-slate-100">
                    {d.model3d ? (
                      <Model3DViewer glb={d.model3d} compact />
                    ) : (
                      <div className="flex h-full items-center justify-center text-3xl">
                        🎨
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 text-left">
                    <span
                      className="rounded-full px-2 py-0.5 text-[9px] font-extrabold text-white uppercase"
                      style={{ backgroundColor: info.color }}
                    >
                      {info.label}
                    </span>
                    <p className="mt-1 text-sm font-bold text-slate-900">{d.name}</p>
                    <p className="text-[10px] text-slate-400">
                      Digital decor · {d.kind.replace('-', ' ')}
                    </p>
                  </div>
                </div>
              </div>
            </button>
          )
        })}
      </div>
      {allFlipped && (
        <button
          type="button"
          onClick={onClose}
          className="rounded-full bg-white px-6 py-3 text-sm font-extrabold text-slate-900"
        >
          Add to collection →
        </button>
      )}
    </div>
  )
}
