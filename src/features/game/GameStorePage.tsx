import { useState } from 'react'
import { Link } from 'react-router-dom'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/cn'
import { isNativePlatform } from '@/lib/platform'
import { usePro } from '@/features/pro/ProContext'
import {
  PRO_MONTHLY_DIAMONDS,
  REWARDED_AD_DAILY_CAP,
  REWARDED_AD_DIAMONDS,
} from '@/features/pro/config'
import { getBillingState, purchaseDiamondPack } from '@/features/pro/billing'
import { showRewardedAd } from '@/features/ads/ads'
import { confirmDiamondSpend } from './diamondConfirm'
import { DIAMOND_PACKS, MESH3D_COST_BASE, MESH3D_COST_PRO } from './economy'
import { useGame } from './useGame'
import {
  COSMETICS,
  themeSwatch,
  type Cosmetic,
  type CosmeticKind,
} from './cosmetics'
import { BOOSTS, boostTimeLeft, type BoostDef } from './boosts'
import {
  activateBoost,
  activeBoost,
  adGrantsLeft,
  equipCosmetic,
  emitLoot,
  freeSpinAvailable,
  grantAdDiamonds,
  ownCosmetic,
  spendCoins,
  spendDiamonds,
  useWallet,
  type CosmeticSlot,
} from './wallet'

/**
 * Diamond packs (Google Play consumables). Diamonds power every AI service:
 * 3D builds, appraisals, boosts, spins — the engine of the whole economy.
 */
function DiamondShop() {
  const { isPro, openPaywall } = usePro()
  const wallet = useWallet()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [adMsg, setAdMsg] = useState<string | null>(null)
  const packPrices = getBillingState().packPrices
  const adsLeft = adGrantsLeft(REWARDED_AD_DAILY_CAP, wallet)

  const buy = async (packId: string) => {
    setBusy(packId)
    setError(null)
    try {
      await purchaseDiamondPack(packId)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Purchase failed — try again.')
    } finally {
      setBusy(null)
    }
  }

  const watchAdForDiamond = async () => {
    setBusy('ad')
    setAdMsg(null)
    try {
      const rewarded = await showRewardedAd()
      if (!rewarded) {
        setAdMsg('No ad available right now — try again in a minute.')
        return
      }
      const granted = grantAdDiamonds(REWARDED_AD_DIAMONDS, REWARDED_AD_DAILY_CAP)
      if (granted > 0) {
        emitLoot(`💎 +${granted} diamond${granted === 1 ? '' : 's'} — thanks for watching!`)
      } else {
        setAdMsg('Daily ad-diamond limit reached. Back tomorrow!')
      }
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between px-1">
        <h2 className="text-sm font-bold text-slate-700">💎 Get diamonds</h2>
        <p className="text-[11px] text-slate-400">Power AI builds & appraisals</p>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {DIAMOND_PACKS.map((pack) => (
          <button
            key={pack.id}
            type="button"
            disabled={busy != null || !isNativePlatform()}
            onClick={() => void buy(pack.id)}
            className="relative flex flex-col items-center gap-0.5 rounded-2xl border border-sky-200 bg-gradient-to-b from-sky-50 to-indigo-50 px-2 py-3 transition-transform active:scale-[0.97] disabled:opacity-60"
          >
            {pack.tag && (
              <span className="absolute -top-2 rounded-full bg-indigo-600 px-2 py-0.5 text-[9px] font-extrabold uppercase text-white">
                {pack.tag}
              </span>
            )}
            <span className="text-2xl">💎</span>
            <span className="text-sm font-extrabold text-slate-800">
              {pack.diamonds}
            </span>
            <span className="text-[11px] font-semibold text-indigo-600">
              {busy === pack.id ? '…' : packPrices[pack.id] ?? pack.fallbackPrice}
            </span>
          </button>
        ))}
      </div>
      {!isPro && (
        <Button
          block
          size="sm"
          variant="secondary"
          disabled={busy != null || adsLeft <= 0}
          onClick={() => void watchAdForDiamond()}
        >
          {busy === 'ad'
            ? 'Loading ad…'
            : adsLeft <= 0
              ? '🎬 Daily ad limit reached — back tomorrow'
              : `🎬 Watch ad → +${REWARDED_AD_DIAMONDS} 💎 (${adsLeft} left today)`}
        </Button>
      )}
      {adMsg && <p className="px-1 text-[11px] text-slate-500">{adMsg}</p>}
      <p className="px-1 text-[11px] text-slate-400">
        3D model builds from {MESH3D_COST_BASE} 💎{' '}
        {!isPro ? (
          <button
            type="button"
            onClick={() => openPaywall()}
            className="font-semibold text-violet-600"
          >
            — 👑 Pro pays {MESH3D_COST_PRO} 💎 + gets {PRO_MONTHLY_DIAMONDS} 💎/mo
          </button>
        ) : (
          <span className="font-semibold text-emerald-600">
            — your Pro price: {MESH3D_COST_PRO} 💎
          </span>
        )}
      </p>
      {!isNativePlatform() && (
        <p className="px-1 text-[11px] text-slate-400">
          Purchases are available in the Android app.
        </p>
      )}
      {error && (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>
      )}
    </section>
  )
}

const SECTIONS: { kind: CosmeticKind; title: string; blurb: string }[] = [
  { kind: 'theme', title: 'App themes', blurb: 'Recolor the whole app' },
  { kind: 'marker', title: 'Map markers', blurb: 'Style your container tiles' },
  { kind: 'fixture', title: 'Special furniture', blurb: 'Exclusive room pieces' },
  { kind: 'badge', title: 'Rare badges', blurb: 'Flex on your player card' },
]

/** The coin store: boosts, the Lucky Spin, and cosmetics. */
export function GameStorePage() {
  const game = useGame()
  const { isPro, openPaywall } = usePro()

  return (
    <>
      <TopBar title="Coin Store" subtitle="Spend what you earned" back />
      <div className="flex flex-col gap-4 p-4 pb-8">
        {/* Wallet */}
        <Card className="flex items-center justify-between bg-gradient-to-br from-slate-900 to-slate-800 p-4 text-white">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Your wallet
            </p>
            <p className="mt-1 text-2xl font-extrabold">
              🪙 {game.coins.toLocaleString()}
              <span className="ml-3">💎 {game.diamonds.toLocaleString()}</span>
            </p>
          </div>
          <p className="max-w-[40%] text-right text-[11px] text-slate-400">
            Coins come from cataloguing. Diamonds are premium.
          </p>
        </Card>

        {/* Diamond packs */}
        <DiamondShop />

        {/* Decor Packs (gacha) */}
        <Link to="/decor">
          <Card className="flex items-center gap-3 border-violet-300 bg-gradient-to-r from-violet-50 via-fuchsia-50 to-pink-50 p-4 transition-transform active:scale-[0.98]">
            <span className="text-4xl">🎴</span>
            <div className="min-w-0 flex-1">
              <p className="text-base font-extrabold text-violet-900">Decor Packs</p>
              <p className="text-xs text-violet-700">
                💎 Open packs of unique AI-forged 3D decor — plants for your
                island, skins for your furniture & doors. Digital only.
              </p>
            </div>
            <span className="rounded-full bg-violet-600 px-2.5 py-1 text-xs font-extrabold text-white">
              NEW
            </span>
          </Card>
        </Link>

        {/* Lucky Spin */}
        <Link to="/game/spin">
          <Card className="flex items-center gap-3 border-amber-300 bg-gradient-to-r from-amber-50 via-orange-50 to-rose-50 p-4 transition-transform active:scale-[0.98]">
            <span className="text-4xl">🎡</span>
            <div className="min-w-0 flex-1">
              <p className="text-base font-extrabold text-amber-900">Lucky Spin</p>
              <p className="text-xs text-amber-700">
                Win coins, boosts & mystery cosmetics.
                {freeSpinAvailable(game.wallet) && (
                  <span className="font-bold"> Free spin ready!</span>
                )}
              </p>
            </div>
            <span className="rounded-full bg-amber-500 px-2.5 py-1 text-xs font-extrabold text-white">
              {game.wallet.spins + (freeSpinAvailable(game.wallet) ? 1 : 0)} 🎟️
            </span>
          </Card>
        </Link>

        {/* Boosts */}
        <section className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between px-1">
            <h2 className="text-sm font-bold text-slate-700">⚡ Boosts</h2>
            <p className="text-[11px] text-slate-400">Supercharge cataloguing</p>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {BOOSTS.map((b) => (
              <BoostCard key={b.kind} def={b} coins={game.coins} diamonds={game.diamonds} />
            ))}
          </div>
        </section>

        {isPro ? (
          <p className="rounded-xl bg-emerald-50 px-3 py-2 text-center text-xs font-medium text-emerald-700">
            Pro active — {PRO_MONTHLY_DIAMONDS} 💎 land in your wallet every month.
          </p>
        ) : (
          <button
            type="button"
            onClick={() => openPaywall()}
            className="rounded-xl border border-violet-200 bg-violet-50 px-3 py-2.5 text-center text-xs font-medium text-violet-700 active:bg-violet-100"
          >
            👑 Go Pro: no ads + {PRO_MONTHLY_DIAMONDS} 💎 every month
          </button>
        )}

        {SECTIONS.map((section) => (
          <section key={section.kind} className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between px-1">
              <h2 className="text-sm font-bold text-slate-700">{section.title}</h2>
              <p className="text-[11px] text-slate-400">{section.blurb}</p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {COSMETICS.filter((c) => c.kind === section.kind).map((item) => (
                <StoreItemCard key={item.id} item={item} game={game} />
              ))}
            </div>
          </section>
        ))}

        <p className="px-2 text-center text-[11px] text-slate-400">
          Cosmetics are earned with in-game currency — no real money needed.
          Higher levels unlock the rarer gear.
        </p>
      </div>
    </>
  )
}

function BoostCard({
  def,
  coins,
  diamonds,
}: {
  def: BoostDef
  coins: number
  diamonds: number
}) {
  // useWallet keeps the countdown chip live across wallet writes.
  const wallet = useWallet()
  const running = activeBoost(def.kind, wallet)

  const affordable =
    def.costDiamonds > 0 ? diamonds >= def.costDiamonds : coins >= def.costCoins
  const price = def.costDiamonds > 0 ? `${def.costDiamonds} 💎` : `${def.costCoins} 🪙`

  const buy = async () => {
    if (def.costDiamonds > 0) {
      if (!(await confirmDiamondSpend(def.costDiamonds, `Activate ${def.name} (${def.durationMin} min)`))) return
      if (!spendDiamonds(def.costDiamonds)) return
    } else if (!spendCoins(def.costCoins, coins)) {
      return
    }
    activateBoost(def.kind, def.durationMin * 60_000)
  }

  return (
    <Card
      className={cn(
        'flex flex-col gap-1.5 p-3.5',
        running && 'border-emerald-400 ring-1 ring-emerald-300',
      )}
    >
      <span className="text-3xl">{def.emoji}</span>
      <p className="text-sm font-bold leading-tight text-slate-800">{def.name}</p>
      <p className="text-[11px] leading-snug text-slate-500">{def.description}</p>
      <p className="text-[11px] font-semibold text-slate-400">
        Lasts {def.durationMin} min
      </p>
      <div className="mt-auto pt-1.5">
        {running ? (
          <div className="rounded-lg bg-emerald-50 px-2 py-1.5 text-center text-[11px] font-bold text-emerald-700">
            ⚡ Active · {boostTimeLeft(running.until)}
          </div>
        ) : (
          <Button size="sm" block disabled={!affordable} onClick={() => void buy()}>
            {affordable ? `Activate · ${price}` : price}
          </Button>
        )}
      </div>
    </Card>
  )
}

function StoreItemCard({
  item,
  game,
}: {
  item: Cosmetic
  game: ReturnType<typeof useGame>
}) {
  const isFreeDefault = item.costCoins === 0 && item.costDiamonds === 0
  const owned = isFreeDefault || game.wallet.owned.includes(item.id)
  const levelLocked = game.level.level < item.minLevel
  const slot: CosmeticSlot | null = item.kind === 'fixture' ? null : item.kind
  // Empty slot means the free default is equipped (badge slot has no default).
  const DEFAULTS: Record<CosmeticSlot, string | null> = {
    theme: 'theme-indigo',
    marker: 'marker-classic',
    badge: null,
  }
  const equippedId = slot ? (game.wallet.equipped[slot] ?? DEFAULTS[slot]) : null
  const equipped = slot != null && equippedId === item.id
  const affordable =
    item.costDiamonds > 0
      ? game.diamonds >= item.costDiamonds
      : game.coins >= item.costCoins

  const buy = async () => {
    if (item.costDiamonds > 0) {
      if (!(await confirmDiamondSpend(item.costDiamonds, `Buy ${item.name}`))) return
      if (!spendDiamonds(item.costDiamonds)) return
    } else if (!spendCoins(item.costCoins, game.coins)) {
      return
    }
    ownCosmetic(item.id)
    if (slot) equipCosmetic(slot, item.id)
  }

  const price =
    item.costDiamonds > 0
      ? `${item.costDiamonds} 💎`
      : item.costCoins > 0
        ? `${item.costCoins} 🪙`
        : 'Free'

  return (
    <Card
      className={cn(
        'flex flex-col gap-1.5 p-3.5',
        equipped && 'border-brand-400 ring-1 ring-brand-300',
        levelLocked && 'opacity-80',
      )}
    >
      <div className="flex items-center justify-between">
        <span className={cn('text-3xl', levelLocked && 'grayscale opacity-60')}>
          {item.emoji}
        </span>
        {item.kind === 'theme' && (
          <span
            className="h-5 w-5 rounded-full border border-black/10"
            style={{ backgroundColor: themeSwatch(item.id) }}
          />
        )}
      </div>
      <p className="text-sm font-bold leading-tight text-slate-800">{item.name}</p>
      <p className="text-[11px] leading-snug text-slate-500">{item.description}</p>

      <div className="mt-auto pt-1.5">
        {levelLocked ? (
          <div className="rounded-lg bg-surface-muted px-2 py-1.5 text-center text-[11px] font-semibold text-slate-400">
            🔒 Unlocks at level {item.minLevel}
          </div>
        ) : !owned ? (
          <Button size="sm" block disabled={!affordable} onClick={() => void buy()}>
            {affordable ? `Buy · ${price}` : price}
          </Button>
        ) : slot ? (
          equipped ? (
            <div className="rounded-lg bg-brand-50 px-2 py-1.5 text-center text-[11px] font-bold text-brand-700">
              ✓ Equipped
            </div>
          ) : (
            <Button
              size="sm"
              block
              variant="secondary"
              onClick={() => equipCosmetic(slot, item.id)}
            >
              Equip
            </Button>
          )
        ) : (
          <div className="rounded-lg bg-emerald-50 px-2 py-1.5 text-center text-[11px] font-bold text-emerald-700">
            ✓ Owned — in your build palette
          </div>
        )}
      </div>
    </Card>
  )
}
