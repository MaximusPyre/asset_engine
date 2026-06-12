import { isProActive } from '@/features/pro/proState'

/**
 * The diamond economy — single source of truth for AI service pricing and
 * Google Play diamond packs.
 *
 * Unit economics (operator math, see OPERATOR-TODO.md):
 * - Diamonds sell from ~$0.032 (best pack) to ~$0.05 each.
 * - A Manticore Cloud 3D build costs us ~$0.05–0.10 at fal.ai.
 *   Charging 12 💎 (≈ $0.38–0.60 revenue) clears cost at every pack rate;
 *   the Pro discount price of 8 💎 (≈ $0.26–0.40) still does.
 * - An appraisal batch (20 items, gpt-4o-mini) costs us well under $0.01.
 *   1 💎 per 20 items (40 with Pro) is effectively pure margin.
 * - Pro itself grants 60 💎/month, so the subscription stays the best deal
 *   and every spend path funnels toward it.
 */

/** Google Play consumable products. Create these ids in Play Console. */
export interface DiamondPack {
  /** Play Console product id. */
  id: string
  diamonds: number
  /** Shown until the localized store price loads. */
  fallbackPrice: string
  /** Marketing tag for the middle/best packs. */
  tag?: string
}

export const DIAMOND_PACKS: DiamondPack[] = [
  { id: 'diamonds_60', diamonds: 60, fallbackPrice: '$2.99' },
  { id: 'diamonds_150', diamonds: 150, fallbackPrice: '$5.99', tag: 'Popular' },
  { id: 'diamonds_400', diamonds: 400, fallbackPrice: '$12.99', tag: 'Best value' },
]

export const isDiamondPack = (productId: string) =>
  DIAMOND_PACKS.some((p) => p.id === productId)

/* ----------------------------- AI pricing ------------------------------ */

/** Manticore Cloud 3D model build, in diamonds. */
export const MESH3D_COST_BASE = 12
export const MESH3D_COST_PRO = 8

export function mesh3dDiamondCost(pro: boolean = isProActive()): number {
  return pro ? MESH3D_COST_PRO : MESH3D_COST_BASE
}

/** AI appraisal: items covered per diamond. */
export const APPRAISE_ITEMS_PER_DIAMOND_BASE = 20
export const APPRAISE_ITEMS_PER_DIAMOND_PRO = 40

export function appraiseDiamondCost(
  itemCount: number,
  pro: boolean = isProActive(),
): number {
  if (itemCount <= 0) return 0
  const perDiamond = pro
    ? APPRAISE_ITEMS_PER_DIAMOND_PRO
    : APPRAISE_ITEMS_PER_DIAMOND_BASE
  return Math.max(1, Math.ceil(itemCount / perDiamond))
}
