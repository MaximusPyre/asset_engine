import { useRef, useState } from 'react'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { usePro } from '@/features/pro/ProContext'
import { showRewardedAd } from '@/features/ads/ads'
import { useGame } from './useGame'
import { pickSegment, applyPrize, WHEEL_SEGMENTS } from './spin'
import { confirmDiamondSpend } from './diamondConfirm'
import {
  addSpins,
  claimFreeSpin,
  consumeSpin,
  freeSpinAvailable,
  spendCoins,
  spendDiamonds,
} from './wallet'

const SPIN_COST_COINS = 150
const SPIN_COST_DIAMONDS = 2
const SPIN_MS = 4200

const SEG_DEG = 360 / WHEEL_SEGMENTS.length

/** The Lucky Spin — daily free spin, ad spins, and bought spins. */
export function SpinWheelPage() {
  const game = useGame()
  const { isPro } = usePro()
  const [rotation, setRotation] = useState(0)
  const [spinning, setSpinning] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [adBusy, setAdBusy] = useState(false)
  const pendingIdx = useRef<number | null>(null)

  const freeReady = freeSpinAvailable(game.wallet)
  const banked = game.wallet.spins
  const canSpin = !spinning && (freeReady || banked > 0)

  const startSpin = () => {
    if (spinning) return
    setMsg(null)
    if (freeReady) {
      if (!claimFreeSpin()) return
      if (!consumeSpin()) return
    } else if (!consumeSpin()) {
      return
    }

    const idx = pickSegment()
    pendingIdx.current = idx
    setResult(null)
    setSpinning(true)

    // Land the chosen segment under the top pointer (with natural jitter).
    const jitter = (Math.random() - 0.5) * (SEG_DEG * 0.6)
    const targetWithinWheel = idx * SEG_DEG + SEG_DEG / 2 + jitter
    const current = ((rotation % 360) + 360) % 360
    const targetMod = ((360 - targetWithinWheel) % 360 + 360) % 360
    const delta = (targetMod - current + 360) % 360
    setRotation(rotation + 5 * 360 + delta)
  }

  const onSpinEnd = () => {
    if (pendingIdx.current == null) return
    const segment = WHEEL_SEGMENTS[pendingIdx.current]!
    pendingIdx.current = null
    setResult(applyPrize(segment))
    setSpinning(false)
  }

  const watchAd = async () => {
    setAdBusy(true)
    setMsg(null)
    try {
      const rewarded = await showRewardedAd()
      if (rewarded) {
        addSpins(1)
        setMsg('🎟️ +1 spin earned!')
      } else {
        setMsg('No ad available right now — try again in a minute.')
      }
    } finally {
      setAdBusy(false)
    }
  }

  const buyWithCoins = () => {
    if (spendCoins(SPIN_COST_COINS, game.coins)) {
      addSpins(1)
      setMsg('🎟️ +1 spin bought!')
    }
  }
  const buyWithDiamonds = async () => {
    if (!(await confirmDiamondSpend(SPIN_COST_DIAMONDS, 'Buy 1 Lucky Spin'))) return
    if (spendDiamonds(SPIN_COST_DIAMONDS)) {
      addSpins(1)
      setMsg('🎟️ +1 spin bought!')
    }
  }

  return (
    <>
      <TopBar title="Lucky Spin" subtitle="Win coins, boosts & cosmetics" back />
      <div className="flex flex-col gap-4 p-4 pb-8">
        <Card className="flex items-center justify-between bg-gradient-to-br from-slate-900 to-slate-800 p-3.5 text-white">
          <p className="text-lg font-extrabold">
            🪙 {game.coins.toLocaleString()}
            <span className="ml-3">💎 {game.diamonds}</span>
          </p>
          <p className="text-sm font-bold text-amber-300">
            🎟️ {banked + (freeReady ? 1 : 0)} spin
            {banked + (freeReady ? 1 : 0) === 1 ? '' : 's'}
            {freeReady && <span className="ml-1 text-[10px] text-emerald-300">(1 free)</span>}
          </p>
        </Card>

        {/* The wheel */}
        <div className="relative mx-auto w-full max-w-xs">
          {/* Pointer */}
          <div className="absolute left-1/2 top-0 z-10 -translate-x-1/2 -translate-y-1 text-3xl drop-shadow">
            🔻
          </div>
          <div
            className="aspect-square w-full"
            style={{
              transform: `rotate(${rotation}deg)`,
              transition: spinning
                ? `transform ${SPIN_MS}ms cubic-bezier(0.12, 0.75, 0.18, 1)`
                : undefined,
            }}
            onTransitionEnd={onSpinEnd}
          >
            <Wheel />
          </div>
          {/* Hub */}
          <div className="pointer-events-none absolute left-1/2 top-1/2 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-4 border-white bg-slate-900 text-2xl shadow-lg">
            🎰
          </div>
        </div>

        {result && (
          <Card className="animate-toast-pop border-amber-300 bg-gradient-to-r from-amber-50 to-orange-50 p-4 text-center">
            <p className="text-lg font-extrabold text-amber-800">{result}</p>
          </Card>
        )}

        <Button block size="lg" disabled={!canSpin} onClick={startSpin}>
          {spinning
            ? 'Spinning…'
            : freeReady
              ? '🎡 SPIN — free daily spin!'
              : banked > 0
                ? `🎡 SPIN (${banked} left)`
                : 'No spins left — grab more below'}
        </Button>

        {msg && (
          <p className="text-center text-xs font-semibold text-emerald-600">{msg}</p>
        )}

        <Card className="flex flex-col gap-2 p-4">
          <p className="text-sm font-semibold text-slate-900">Get more spins</p>
          {!isPro && (
            <Button variant="secondary" disabled={adBusy || spinning} onClick={() => void watchAd()}>
              {adBusy ? 'Loading ad…' : '📺 Watch an ad → +1 spin'}
            </Button>
          )}
          {isPro && (
            <Button variant="secondary" disabled={adBusy || spinning} onClick={() => void watchAd()}>
              {adBusy ? 'Loading…' : '🎬 Optional ad → +1 spin (Pro: never required)'}
            </Button>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="secondary"
              disabled={spinning || game.coins < SPIN_COST_COINS}
              onClick={buyWithCoins}
            >
              {SPIN_COST_COINS} 🪙 → 1 spin
            </Button>
            <Button
              variant="secondary"
              disabled={spinning || game.diamonds < SPIN_COST_DIAMONDS}
              onClick={() => void buyWithDiamonds()}
            >
              {SPIN_COST_DIAMONDS} 💎 → 1 spin
            </Button>
          </div>
          <p className="text-center text-[11px] text-slate-400">
            One free spin every day. Prizes: coins, diamonds, Coin Rush & Treasure
            Fever boosts, and a mystery cosmetic.
          </p>
        </Card>
      </div>
    </>
  )
}

/** Static wheel face: equal slices with emoji + label, drawn once. */
function Wheel() {
  const r = 96
  const cx = 100
  const cy = 100

  const point = (deg: number, radius = r) => {
    const rad = (deg * Math.PI) / 180
    return { x: cx + radius * Math.sin(rad), y: cy - radius * Math.cos(rad) }
  }

  return (
    <svg viewBox="0 0 200 200" className="block h-full w-full drop-shadow-lg">
      {WHEEL_SEGMENTS.map((seg, i) => {
        const a0 = i * SEG_DEG
        const a1 = (i + 1) * SEG_DEG
        const p0 = point(a0)
        const p1 = point(a1)
        const mid = point(a0 + SEG_DEG / 2, r * 0.62)
        return (
          <g key={seg.id}>
            <path
              d={`M${cx},${cy} L${p0.x},${p0.y} A${r},${r} 0 0 1 ${p1.x},${p1.y} Z`}
              fill={seg.color}
              stroke="#ffffff"
              strokeWidth={2}
            />
            <g transform={`translate(${mid.x}, ${mid.y}) rotate(${a0 + SEG_DEG / 2})`}>
              <text
                textAnchor="middle"
                dominantBaseline="central"
                fontSize="16"
                y={-7}
                style={{ userSelect: 'none' }}
              >
                {seg.emoji}
              </text>
              <text
                textAnchor="middle"
                dominantBaseline="central"
                fontSize="11"
                fontWeight={800}
                fill="#1e293b"
                y={9}
                style={{ userSelect: 'none' }}
              >
                {seg.label}
              </text>
            </g>
          </g>
        )
      })}
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="#0f172a" strokeWidth={4} />
    </svg>
  )
}
