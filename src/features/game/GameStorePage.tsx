import { useState } from 'react'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/cn'
import { usePro } from '@/features/pro/ProContext'
import { showRewardedAd } from '@/features/ads/ads'
import { PRO_MONTHLY_DIAMONDS, REWARDED_AD_DIAMONDS } from '@/features/pro/config'
import { useGame } from './useGame'
import {
  COSMETICS,
  themeSwatch,
  type Cosmetic,
  type CosmeticKind,
} from './cosmetics'
import {
  addDiamonds,
  equipCosmetic,
  ownCosmetic,
  spendCoins,
  spendDiamonds,
  type CosmeticSlot,
} from './wallet'

const SECTIONS: { kind: CosmeticKind; title: string; blurb: string }[] = [
  { kind: 'theme', title: 'App themes', blurb: 'Recolor the whole app' },
  { kind: 'marker', title: 'Map markers', blurb: 'Style your container tiles' },
  { kind: 'fixture', title: 'Special furniture', blurb: 'Exclusive room pieces' },
  { kind: 'badge', title: 'Rare badges', blurb: 'Flex on your player card' },
]

/** The coin store: spend coins & diamonds on cosmetics, earn diamonds via ads. */
export function GameStorePage() {
  const game = useGame()
  const { isPro, openPaywall } = usePro()
  const [adBusy, setAdBusy] = useState(false)
  const [adMessage, setAdMessage] = useState<string | null>(null)

  const watchAd = async () => {
    setAdBusy(true)
    setAdMessage(null)
    try {
      const rewarded = await showRewardedAd()
      if (rewarded) {
        addDiamonds(REWARDED_AD_DIAMONDS)
        setAdMessage(`+${REWARDED_AD_DIAMONDS} 💎 earned!`)
      } else {
        setAdMessage('No ad available right now — try again in a minute.')
      }
    } finally {
      setAdBusy(false)
    }
  }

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

        {/* Earn diamonds */}
        <Card className="flex flex-col gap-2.5 p-4">
          <p className="text-sm font-semibold text-slate-900">Get diamonds</p>
          <div className="flex flex-col gap-2">
            <Button
              variant="secondary"
              disabled={adBusy}
              onClick={() => void watchAd()}
            >
              {adBusy ? 'Loading ad…' : `📺 Watch an ad → +${REWARDED_AD_DIAMONDS} 💎`}
            </Button>
            {adMessage && (
              <p className="text-center text-xs font-medium text-emerald-600">{adMessage}</p>
            )}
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
            <p className="text-center text-[11px] text-slate-400">
              Level-ups also pay +2 💎 each.
            </p>
          </div>
        </Card>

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

  const buy = () => {
    const ok =
      item.costDiamonds > 0
        ? spendDiamonds(item.costDiamonds)
        : spendCoins(item.costCoins, game.coins)
    if (!ok) return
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
          <Button size="sm" block disabled={!affordable} onClick={buy}>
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
