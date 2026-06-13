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

/** Manticore Cloud 3D model build, in diamonds. */
export const MESH3D_COST_BASE = 12
export const MESH3D_COST_PRO = 8

export function mesh3dDiamondCost(pro: boolean = isProActive()): number {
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
 * Decor Packs: 3 unique AI-generated cosmetic models per pack (Meshy
 * text-to-3D, preview + texture refine ≈ 15 credits ≈ $0.30 each → ~$0.90
 * per pack). 30 💎 sells for ~$0.96–1.50 depending on pack rate, so every
 * pull clears cost; the Pro price still does at typical rates.
 */
export const DECOR_PACK_COST_BASE = 30
export const DECOR_PACK_COST_PRO = 24

export function decorPackDiamondCost(pro: boolean = isProActive()): number {
  return pro ? DECOR_PACK_COST_PRO : DECOR_PACK_COST_BASE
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
