import { getWallet, type CosmeticSlot } from './wallet'

/**
 * The coin store catalog: themes, map marker styles, special furniture, and
 * rare profile badges. Priced in coins or diamonds, with level gates so the
 * good stuff is earned.
 */

export type CosmeticKind = CosmeticSlot | 'fixture'

export interface Cosmetic {
  id: string
  kind: CosmeticKind
  name: string
  emoji: string
  description: string
  /** Exactly one of the two costs is set (0 = free default). */
  costCoins: number
  costDiamonds: number
  minLevel: number
}

export const COSMETICS: Cosmetic[] = [
  // Themes -------------------------------------------------------------------
  { id: 'theme-indigo', kind: 'theme', name: 'Manticore Indigo', emoji: '🟦', description: 'The classic look', costCoins: 0, costDiamonds: 0, minLevel: 1 },
  { id: 'theme-emerald', kind: 'theme', name: 'Emerald Vault', emoji: '🟢', description: 'Fresh money green', costCoins: 400, costDiamonds: 0, minLevel: 3 },
  { id: 'theme-sunset', kind: 'theme', name: 'Sunset Cargo', emoji: '🟠', description: 'Warm amber glow', costCoins: 400, costDiamonds: 0, minLevel: 3 },
  { id: 'theme-rose', kind: 'theme', name: 'Rose Quartz', emoji: '🌹', description: 'Bold and warm', costCoins: 500, costDiamonds: 0, minLevel: 5 },
  { id: 'theme-ocean', kind: 'theme', name: 'Deep Ocean', emoji: '🌊', description: 'Cool sky blue', costCoins: 500, costDiamonds: 0, minLevel: 5 },
  { id: 'theme-royal', kind: 'theme', name: 'Royal Purple', emoji: '👑', description: 'For serious collectors', costCoins: 800, costDiamonds: 0, minLevel: 8 },
  { id: 'theme-midnight', kind: 'theme', name: 'Midnight Ops', emoji: '🌑', description: 'Premium graphite + gold', costCoins: 0, costDiamonds: 25, minLevel: 10 },

  // Map marker styles ----------------------------------------------------------
  { id: 'marker-classic', kind: 'marker', name: 'Classic Markers', emoji: '⚪', description: 'Clean white ring', costCoins: 0, costDiamonds: 0, minLevel: 1 },
  { id: 'marker-gold', kind: 'marker', name: 'Gold Trim', emoji: '🟡', description: 'Gilded container tiles', costCoins: 600, costDiamonds: 0, minLevel: 6 },
  { id: 'marker-neon', kind: 'marker', name: 'Neon Glow', emoji: '💠', description: 'Cyan glow on every tile', costCoins: 750, costDiamonds: 0, minLevel: 7 },
  { id: 'marker-holo', kind: 'marker', name: 'Holo Shift', emoji: '🌈', description: 'Iridescent premium rings', costCoins: 0, costDiamonds: 20, minLevel: 12 },

  // Special furniture ------------------------------------------------------------
  { id: 'fixture-arcade', kind: 'fixture', name: 'Arcade Cabinet', emoji: '🕹️', description: 'Place it in any room', costCoins: 500, costDiamonds: 0, minLevel: 5 },
  { id: 'fixture-aquarium', kind: 'fixture', name: 'Aquarium', emoji: '🐠', description: 'Place it in any room', costCoins: 450, costDiamonds: 0, minLevel: 5 },
  { id: 'fixture-piano', kind: 'fixture', name: 'Grand Piano', emoji: '🎹', description: 'Place it in any room', costCoins: 350, costDiamonds: 0, minLevel: 4 },
  { id: 'fixture-fountain', kind: 'fixture', name: 'Fountain', emoji: '⛲', description: 'Place it in any room', costCoins: 550, costDiamonds: 0, minLevel: 7 },
  { id: 'fixture-statue', kind: 'fixture', name: 'Statue', emoji: '🗿', description: 'Place it in any room', costCoins: 600, costDiamonds: 0, minLevel: 8 },
  { id: 'fixture-discoball', kind: 'fixture', name: 'Disco Ball', emoji: '🪩', description: 'Place it in any room', costCoins: 0, costDiamonds: 15, minLevel: 9 },

  // Rare badges -------------------------------------------------------------------
  { id: 'badge-flame', kind: 'badge', name: 'Flame Badge', emoji: '🔥', description: 'Shown on your player card', costCoins: 300, costDiamonds: 0, minLevel: 4 },
  { id: 'badge-crown', kind: 'badge', name: 'Crown Badge', emoji: '👑', description: 'Shown on your player card', costCoins: 1000, costDiamonds: 0, minLevel: 15 },
  { id: 'badge-gem', kind: 'badge', name: 'Gem Badge', emoji: '💎', description: 'Shown on your player card', costCoins: 0, costDiamonds: 30, minLevel: 10 },
  { id: 'badge-dragon', kind: 'badge', name: 'Dragon Badge', emoji: '🐉', description: 'The rarest mark of a hoard', costCoins: 0, costDiamonds: 50, minLevel: 20 },
]

export function cosmetic(id: string): Cosmetic | undefined {
  return COSMETICS.find((c) => c.id === id)
}

/** Free defaults are owned implicitly. */
export function ownsCosmetic(id: string): boolean {
  const c = cosmetic(id)
  if (!c) return false
  if (c.costCoins === 0 && c.costDiamonds === 0) return true
  return getWallet().owned.includes(id)
}

/** Owned premium fixture kinds, e.g. 'arcade' from 'fixture-arcade'. */
export function ownedPremiumFixtureKinds(owned: string[]): Set<string> {
  return new Set(
    owned
      .filter((id) => id.startsWith('fixture-'))
      .map((id) => id.slice('fixture-'.length)),
  )
}

// --- Theme palettes ----------------------------------------------------------------

type Scale = Record<50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900, string>

const INDIGO: Scale = {
  50: '#eef2ff', 100: '#e0e7ff', 200: '#c7d2fe', 300: '#a5b4fc', 400: '#818cf8',
  500: '#6366f1', 600: '#4f46e5', 700: '#4338ca', 800: '#3730a3', 900: '#312e81',
}
const EMERALD: Scale = {
  50: '#ecfdf5', 100: '#d1fae5', 200: '#a7f3d0', 300: '#6ee7b7', 400: '#34d399',
  500: '#10b981', 600: '#059669', 700: '#047857', 800: '#065f46', 900: '#064e3b',
}
const SUNSET: Scale = {
  50: '#fff7ed', 100: '#ffedd5', 200: '#fed7aa', 300: '#fdba74', 400: '#fb923c',
  500: '#f97316', 600: '#ea580c', 700: '#c2410c', 800: '#9a3412', 900: '#7c2d12',
}
const ROSE: Scale = {
  50: '#fff1f2', 100: '#ffe4e6', 200: '#fecdd3', 300: '#fda4af', 400: '#fb7185',
  500: '#f43f5e', 600: '#e11d48', 700: '#be123c', 800: '#9f1239', 900: '#881337',
}
const OCEAN: Scale = {
  50: '#f0f9ff', 100: '#e0f2fe', 200: '#bae6fd', 300: '#7dd3fc', 400: '#38bdf8',
  500: '#0ea5e9', 600: '#0284c7', 700: '#0369a1', 800: '#075985', 900: '#0c4a6e',
}
const ROYAL: Scale = {
  50: '#faf5ff', 100: '#f3e8ff', 200: '#e9d5ff', 300: '#d8b4fe', 400: '#c084fc',
  500: '#a855f7', 600: '#9333ea', 700: '#7e22ce', 800: '#6b21a8', 900: '#581c87',
}
const MIDNIGHT: Scale = {
  50: '#f8fafc', 100: '#f1f5f9', 200: '#e2e8f0', 300: '#cbd5e1', 400: '#94a3b8',
  500: '#64748b', 600: '#334155', 700: '#1e293b', 800: '#0f172a', 900: '#020617',
}

const THEME_PALETTES: Record<string, Scale> = {
  'theme-indigo': INDIGO,
  'theme-emerald': EMERALD,
  'theme-sunset': SUNSET,
  'theme-rose': ROSE,
  'theme-ocean': OCEAN,
  'theme-royal': ROYAL,
  'theme-midnight': MIDNIGHT,
}

/** Swatch color shown in the store. */
export function themeSwatch(id: string): string {
  return THEME_PALETTES[id]?.[600] ?? INDIGO[600]
}

/** Apply a theme by overriding the brand scale CSS variables at runtime. */
export function applyTheme(id: string | undefined) {
  const palette = THEME_PALETTES[id ?? 'theme-indigo'] ?? INDIGO
  const root = document.documentElement
  for (const [step, color] of Object.entries(palette)) {
    root.style.setProperty(`--color-brand-${step}`, color)
  }
}
