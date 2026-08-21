import { db } from '@/db/database'
import { uuid } from '@/lib/ids'
import { effectiveDiamondBalance, spendDiamondsSecure } from '@/features/account/walletCloud'
import { confirmDiamondSpend } from '@/features/game/diamondConfirm'
import { decorPackDiamondCost, type DecorPackSize } from '@/features/game/economy'
import {
  MANTICORE_3D_ENDPOINT,
  Mesh3DError,
  downloadGlb,
  maeHeaders,
  request,
} from '@/features/scan3d/mesh3d'
import type { DecorItem, DecorKind, DecorRarity } from '@/types'

/**
 * Decor Packs — gacha for DIGITAL-ONLY cosmetic 3D models.
 *
 * Pay diamonds → Meshy text-to-3D forges 3 unique models from randomized
 * prompts → open the pack like cards. Pulls are plants/exterior pieces for
 * the world island, or skins you can apply to furniture & structural
 * fixtures (pull a door → reskin any door).
 *
 * These are NOT inventory. No value, no provenance, never in exports.
 */

export type PackTheme = 'garden' | 'skins'

export const PACK_THEMES: {
  id: PackTheme
  name: string
  emoji: string
  blurb: string
}[] = [
  {
    id: 'garden',
    name: 'Garden & Outdoors Pack',
    emoji: '🌿',
    blurb: 'Plants, trees and exterior pieces for your island',
  },
  {
    id: 'skins',
    name: 'Furniture & Structure Pack',
    emoji: '🚪',
    blurb: 'Skins for your furniture, doors, windows & stairs',
  },
]

export const RARITY_INFO: Record<
  DecorRarity,
  { label: string; color: string; glow: string; weight: number }
> = {
  common: { label: 'Common', color: '#94a3b8', glow: '#cbd5e1', weight: 60 },
  rare: { label: 'Rare', color: '#3b82f6', glow: '#93c5fd', weight: 25 },
  epic: { label: 'Epic', color: '#a855f7', glow: '#d8b4fe', weight: 12 },
  legendary: { label: 'LEGENDARY', color: '#f59e0b', glow: '#fde68a', weight: 3 },
}

/* ------------------------------ prompt pools ------------------------------ */

interface Blueprint {
  kind: DecorKind
  skinFor?: string
  /** Base subject, e.g. "potted fern". */
  subject: string
}

const GARDEN_BLUEPRINTS: Blueprint[] = [
  { kind: 'plant', subject: 'potted fern plant' },
  { kind: 'plant', subject: 'flowering rose bush' },
  { kind: 'plant', subject: 'small maple tree' },
  { kind: 'plant', subject: 'cactus in a clay pot' },
  { kind: 'plant', subject: 'sunflower cluster' },
  { kind: 'plant', subject: 'bonsai tree' },
  { kind: 'exterior', subject: 'garden gnome' },
  { kind: 'exterior', subject: 'stone fountain' },
  { kind: 'exterior', subject: 'park bench' },
  { kind: 'exterior', subject: 'birdbath' },
  { kind: 'exterior', subject: 'decorative boulder with moss' },
  { kind: 'exterior', subject: 'wooden mailbox' },
  { kind: 'exterior', subject: 'garden lantern' },
  { kind: 'exterior', subject: 'koi pond statue' },
]

const SKIN_BLUEPRINTS: Blueprint[] = [
  { kind: 'structure-skin', skinFor: 'door', subject: 'wooden door' },
  { kind: 'structure-skin', skinFor: 'door', subject: 'double door' },
  { kind: 'structure-skin', skinFor: 'window', subject: 'window with frame' },
  { kind: 'structure-skin', skinFor: 'stairs', subject: 'staircase' },
  { kind: 'structure-skin', skinFor: 'fireplace', subject: 'fireplace with mantel' },
  { kind: 'furniture-skin', skinFor: '*', subject: 'armchair' },
  { kind: 'furniture-skin', skinFor: '*', subject: 'side table' },
  { kind: 'furniture-skin', skinFor: '*', subject: 'bookshelf' },
  { kind: 'furniture-skin', skinFor: '*', subject: 'floor lamp' },
  { kind: 'furniture-skin', skinFor: '*', subject: 'storage chest' },
  { kind: 'furniture-skin', skinFor: '*', subject: 'display cabinet' },
]

/** Style adjectives per rarity — higher tiers get wilder prompts. */
const STYLE: Record<DecorRarity, string[]> = {
  common: ['simple', 'rustic', 'plain wooden', 'modern minimalist', 'cozy'],
  rare: ['ornate carved', 'vintage brass', 'painted ceramic', 'art deco', 'weathered stone'],
  epic: [
    'glowing crystal',
    'steampunk bronze and gears',
    'ancient overgrown ruins style',
    'futuristic neon-accented',
    'hand-painted porcelain',
  ],
  legendary: [
    'majestic golden baroque',
    'mythical dragon-themed',
    'celestial starlit enchanted',
    'lost-civilization jade and gold',
  ],
}

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]!
}

function rollRarity(): DecorRarity {
  const total = Object.values(RARITY_INFO).reduce((s, r) => s + r.weight, 0)
  let roll = Math.random() * total
  for (const [rarity, info] of Object.entries(RARITY_INFO)) {
    roll -= info.weight
    if (roll <= 0) return rarity as DecorRarity
  }
  return 'common'
}

function titleCase(s: string): string {
  return s.replace(/\b\w/g, (c) => c.toUpperCase())
}

export interface PackRoll {
  name: string
  kind: DecorKind
  skinFor?: string
  rarity: DecorRarity
  prompt: string
}

/** Roll the contents of one pack (names + generation prompts). */
export function rollPack(theme: PackTheme, count: number): PackRoll[] {
  const pool = theme === 'garden' ? GARDEN_BLUEPRINTS : SKIN_BLUEPRINTS
  const rolls: PackRoll[] = []
  for (let i = 0; i < count; i++) {
    const bp = pick(pool)
    const rarity = rollRarity()
    const style = pick(STYLE[rarity])
    rolls.push({
      name: titleCase(`${style} ${bp.subject}`),
      kind: bp.kind,
      skinFor: bp.skinFor,
      rarity,
      prompt: `a ${style} ${bp.subject}, single standalone object, centered, clean topology, game asset`,
    })
  }
  return rolls
}

/* ------------------------------ cloud calls ------------------------------ */

const configured = () => MANTICORE_3D_ENDPOINT !== ''

async function decorSubmit(prompt: string): Promise<string> {
  const data = await request<{ task_id?: string }>({
    method: 'POST',
    url: `${MANTICORE_3D_ENDPOINT}/api/decor/submit`,
    headers: maeHeaders(),
    body: { prompt },
  })
  if (!data.task_id) throw new Mesh3DError('Decor forge did not return a task id.')
  return data.task_id
}

async function decorRefine(previewId: string): Promise<string> {
  const data = await request<{ task_id?: string }>({
    method: 'POST',
    url: `${MANTICORE_3D_ENDPOINT}/api/decor/refine`,
    headers: maeHeaders(),
    body: { task_id: previewId },
  })
  if (!data.task_id) throw new Mesh3DError('Decor refine did not return a task id.')
  return data.task_id
}

async function decorStatus(
  taskId: string,
): Promise<{ status: string; url?: string; error?: string }> {
  return request({
    method: 'GET',
    url: `${MANTICORE_3D_ENDPOINT}/api/decor/status/${taskId}`,
    headers: maeHeaders(),
  })
}

/* ------------------------------- pack flow ------------------------------- */

/**
 * Buy + start forging a pack. Confirms the diamond spend, submits the
 * generation tasks, then charges. Returns the new pack id.
 */
export async function buyDecorPack(
  theme: PackTheme,
  size: DecorPackSize = 3,
): Promise<string> {
  if (!configured()) throw new Mesh3DError('Decor packs need Manticore Cloud.')
  const cost = decorPackDiamondCost(size)
  if (effectiveDiamondBalance() < cost) {
    throw new Mesh3DError(
      `You need ${cost} 💎 for a pack — grab diamonds in the Coin Store or go Pro for the monthly drop.`,
    )
  }
  const themeInfo = PACK_THEMES.find((t) => t.id === theme)!
  if (
    !(await confirmDiamondSpend(
      cost,
      size === 1
        ? `Forge 1 unique AI decor model from the ${themeInfo.name} pool (digital cosmetic)`
        : `Open a ${themeInfo.name} — ${size} unique AI-forged decor models (digital cosmetics)`,
    ))
  ) {
    throw new Mesh3DError('Cancelled — no diamonds were spent.')
  }

  const rolls = rollPack(theme, size)
  const packId = uuid()
  const now = new Date().toISOString()
  const created: DecorItem[] = []
  for (const roll of rolls) {
    try {
      const taskId = await decorSubmit(roll.prompt)
      created.push({
        id: uuid(),
        name: roll.name,
        kind: roll.kind,
        skinFor: roll.skinFor,
        rarity: roll.rarity,
        prompt: roll.prompt,
        packId,
        taskId,
        stage: 'preview',
        createdAt: now,
      })
    } catch (err) {
      if (created.length === 0) throw err // nothing submitted → nothing charged
      break
    }
  }
  // Charge proportionally if the provider hiccupped mid-pack.
  const charge = Math.ceil((cost * created.length) / size)
  if (!(await spendDiamondsSecure(charge))) {
    throw new Mesh3DError('Could not charge diamonds.')
  }
  await db.decor.bulkAdd(created)
  return packId
}

/**
 * Advance one decor item's generation: preview → refine → download GLB.
 * Returns true when something changed.
 */
export async function advanceDecorTask(d: DecorItem): Promise<boolean> {
  if (!d.taskId || (d.stage !== 'preview' && d.stage !== 'refine')) return false
  const state = await decorStatus(d.taskId)

  if (state.status === 'FAILED') {
    await db.decor.update(d.id, { stage: 'failed', taskId: '' })
    return true
  }
  if (state.status !== 'COMPLETED') return false

  if (d.stage === 'preview') {
    // Geometry done — kick off the texture refine pass.
    const refineId = await decorRefine(d.taskId)
    await db.decor.update(d.id, { stage: 'refine', taskId: refineId })
    return true
  }
  // Refine complete: store the final textured model.
  if (!state.url) {
    await db.decor.update(d.id, { stage: 'failed', taskId: '' })
    return true
  }
  const glb = await downloadGlb(state.url)
  await db.decor.update(d.id, { stage: 'ready', taskId: '', model3d: glb })
  return true
}

/**
 * One-shot text-to-3D forge for god-mode world placeholders (preview → refine → GLB).
 */
export async function forgeWorldPropFromPrompt(prompt: string): Promise<Blob> {
  if (!configured()) throw new Mesh3DError('Manticore Cloud required for forging.')
  let taskId = await decorSubmit(prompt)
  for (let i = 0; i < 90; i++) {
    await new Promise((r) => setTimeout(r, 5000))
    const st = await decorStatus(taskId)
    if (st.status === 'FAILED') throw new Mesh3DError(st.error ?? 'Forge failed.')
    if (st.status === 'COMPLETED') {
      taskId = await decorRefine(taskId)
      break
    }
  }
  for (let i = 0; i < 90; i++) {
    await new Promise((r) => setTimeout(r, 5000))
    const st = await decorStatus(taskId)
    if (st.status === 'FAILED') throw new Mesh3DError(st.error ?? 'Refine failed.')
    if (st.status === 'COMPLETED' && st.url) return downloadGlb(st.url)
  }
  throw new Mesh3DError('Forge timed out — try again.')
}
