import { db } from '@/db/database'
import { itemsRepo } from '@/db/repositories'
import type { Id } from '@/types'

const DEBUG_PREFIX = '[debug] '

/** Example gear for testing transfer flows without manual data entry. */
export const DEBUG_ITEM_CATALOG: {
  name: string
  quantity: number
  value: number
  glyph: string
  from: string
  to: string
}[] = [
  { name: 'Laptop Charger', quantity: 1, value: 45, glyph: '🔌', from: '#6366f1', to: '#4338ca' },
  { name: 'Camera', quantity: 1, value: 850, glyph: '📷', from: '#a855f7', to: '#6d28d9' },
  { name: 'Knife', quantity: 1, value: 35, glyph: '🔪', from: '#64748b', to: '#334155' },
  { name: 'Gloves', quantity: 1, value: 18, glyph: '🧤', from: '#f97316', to: '#c2410c' },
  { name: 'Spark Slider Pack', quantity: 1, value: 12, glyph: '✨', from: '#eab308', to: '#ca8a04' },
  { name: 'USB Cable', quantity: 2, value: 9, glyph: '🔗', from: '#0ea5e9', to: '#0369a1' },
  { name: 'Multimeter', quantity: 1, value: 65, glyph: '📟', from: '#14b8a6', to: '#0f766e' },
  { name: 'Notebook', quantity: 1, value: 8, glyph: '📓', from: '#f59e0b', to: '#b45309' },
  { name: 'Flashlight', quantity: 1, value: 28, glyph: '🔦', from: '#22c55e', to: '#15803d' },
  { name: 'Socket Set', quantity: 1, value: 55, glyph: '🔧', from: '#ef4444', to: '#991b1b' },
]

function makePhoto(glyph: string, from: string, to: string): Promise<Blob> {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const grad = ctx.createLinearGradient(0, 0, size, size)
  grad.addColorStop(0, from)
  grad.addColorStop(1, to)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  ctx.font = `${size * 0.45}px "Apple Color Emoji","Segoe UI Emoji",sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(glyph, size / 2, size * 0.52)
  return new Promise((resolve) =>
    canvas.toBlob((b) => resolve(b!), 'image/jpeg', 0.88),
  )
}

function pickRandom<T>(arr: T[], count: number): T[] {
  const pool = [...arr]
  const out: T[] = []
  while (out.length < count && pool.length > 0) {
    const i = Math.floor(Math.random() * pool.length)
    out.push(pool.splice(i, 1)[0]!)
  }
  return out
}

async function addItemsToBox(boxId: Id, count: number): Promise<number> {
  const picks = pickRandom(DEBUG_ITEM_CATALOG, count)
  for (const def of picks) {
    await itemsRepo.create({
      boxId,
      name: `${DEBUG_PREFIX}${def.name}`,
      quantity: def.quantity,
      value: def.value,
      photo: await makePhoto(def.glyph, def.from, def.to),
    })
  }
  return picks.length
}

export async function addRandomDebugItems(boxId: Id): Promise<string> {
  const n = await addItemsToBox(boxId, 5 + Math.floor(Math.random() * 4))
  return `Added ${n} random debug items.`
}

export async function addDebugItems(boxId: Id, count: 10 | 50): Promise<string> {
  const n = await addItemsToBox(boxId, count)
  return `Added ${n} debug items.`
}

export async function fillBackpackWithDebugItems(boxId: Id): Promise<string> {
  const n = await addItemsToBox(boxId, DEBUG_ITEM_CATALOG.length)
  return `Filled with ${n} debug items.`
}

export async function clearDebugItems(boxId?: Id): Promise<string> {
  const items = boxId
    ? await itemsRepo.listByBox(boxId)
    : await db.items.toArray()
  const debug = items.filter((it) => it.name.startsWith(DEBUG_PREFIX))
  await Promise.all(debug.map((it) => itemsRepo.remove(it.id)))
  return `Removed ${debug.length} debug item${debug.length === 1 ? '' : 's'}.`
}

export function isDebugItemName(name: string): boolean {
  return name.startsWith(DEBUG_PREFIX)
}
