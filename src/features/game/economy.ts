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

// Ids match the LIVE Play Console products exactly (Diamonds x60/x150/x400).
export const DIAMOND_PACKS: DiamondPack[] = [
  { id: '60_diamonds', diamonds: 60, fallbackPrice: '$2.99' },
  { id: '150_diamonds', diamonds: 150, fallbackPrice: '$5.99', tag: 'Popular' },
  { id: '400_diamonds', diamonds: 400, fallbackPrice: '$12.99', tag: 'Best value' },
]

export const isDiamondPack = (productId: string) =>
  DIAMOND_PACKS.some((p) => p.id === productId)

/* ----------------------------- AI pricing ------------------------------ */

/**
 * Manticore Cloud 3D model build, in diamonds — priced PER ENGINE because
 * vendor costs differ wildly:
 * - fal.ai Hunyuan3D: ~$0.05–0.10/build → 12 💎 (8 Pro) is pure margin.
 * - Meshy multi-image (meshy-6, textured): 30 credits = $0.72–1.20/build
 *   → must charge 45 💎 (40 Pro) to stay profitable at every pack rate.
 */
export const MESH3D_COST_BASE = 12
export const MESH3D_COST_PRO = 8
export const MESH3D_MESHY_COST_BASE = 45
export const MESH3D_MESHY_COST_PRO = 40

export function mesh3dDiamondCost(
  pro: boolean = isProActive(),
  engine: 'fal' | 'meshy' = 'fal',
): number {
  if (engine === 'meshy') return pro ? MESH3D_MESHY_COST_PRO : MESH3D_MESHY_COST_BASE
  return pro ? MESH3D_COST_PRO : MESH3D_COST_BASE
}

/**
 * AI receipt import: one OCR'd receipt → structured line items, bulk-added
 * with purchase date/cost/receipt photo attached. Costs us <$0.001 at
 * gpt-4o-mini; 1 💎 (≈ $0.03+) is pure margin. Free for Pro — it drives the
 * core documentation loop the subscription sells.
 */
export const RECEIPT_IMPORT_COST_BASE = 1
export const RECEIPT_IMPORT_COST_PRO = 0

export function receiptImportDiamondCost(pro: boolean = isProActive()): number {
  return pro ? RECEIPT_IMPORT_COST_PRO : RECEIPT_IMPORT_COST_BASE
}

/**
 * AI Identify: one product photo → name, notes, and optional resale value.
 * Vision call on gpt-4o-mini costs us ~$0.001; 1 💎 (free for Pro) mirrors receipt import.
 */
export const IDENTIFY_ITEM_COST_BASE = 1
export const IDENTIFY_ITEM_COST_PRO = 0

export function identifyItemDiamondCost(pro: boolean = isProActive()): number {
  return pro ? IDENTIFY_ITEM_COST_PRO : IDENTIFY_ITEM_COST_BASE
}

/**
 * Decor Packs: unique AI-generated cosmetic models (Meshy text-to-3D).
 *
 * REAL unit economics (verified on the Meshy dashboard, Jun 2026):
 * - One model = preview (20 credits) + texture refine (10) = 30 credits.
 * - Credits cost $4/100 on the cheapest plan, $2.40/100 bought in 4k bulk
 *   → one model costs US $0.72–1.20.
 * - Diamonds net (after Google's 15% cut): $0.0276 (best-value pack) to
 *   $0.0423 (smallest pack) each.
 * - Single forge 60 💎 → nets ≥ $1.66 vs ≤ $1.20 cost: profitable always.
 * - Triple pack 150 💎 → nets ≥ $4.14 vs ≤ $3.60 cost: profitable always,
 *   comfortable once credits are bought in bulk ($2.16 cost).
 * - Pro discounts stay above worst-case cost (55 → $1.52, 140 → $3.86).
 */
export type DecorPackSize = 1 | 3

export const DECOR_PACK_COSTS: Record<DecorPackSize, { base: number; pro: number }> = {
  1: { base: 60, pro: 55 },
  3: { base: 150, pro: 140 },
}

export function decorPackDiamondCost(
  size: DecorPackSize = 3,
  pro: boolean = isProActive(),
): number {
  const c = DECOR_PACK_COSTS[size]
  return pro ? c.pro : c.base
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
