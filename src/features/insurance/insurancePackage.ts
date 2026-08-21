import { db } from '@/db/database'
import type { Container, Item, ItemEvent, Room } from '@/types'
import { formatCurrency, formatDate } from '@/lib/format'
import { buildLocationMaps, resolveItemPath } from '@/features/containers/location'
import { netGain } from '@/features/items/provenance'
import { floorLabel } from '@/features/buildings/floors'

/**
 * The Insurance Package: a single self-contained HTML dossier of EVERYTHING —
 * the digital twin summary, room-by-room inventory with photos, purchase
 * records & receipts, 3D scan registry, lending history, the full provenance
 * log per item, and disposed-asset analytics.
 *
 * Why HTML and not PDF? It's self-contained (photos embedded as data URLs),
 * opens on any device an adjuster owns, prints cleanly to PDF from any
 * browser, and has no page-size limits fighting thousands of items.
 */

export interface InsurancePackageResult {
  html: Blob
  filename: string
  /** Quick stats for the success UI. */
  items: number
  documented: number
  receipts: number
  totalValue: number
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Downscale an image blob to a JPEG data URL bounded by `max` px. */
async function thumbDataUrl(blob: Blob, max: number): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(blob)
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
    const w = Math.max(1, Math.round(bitmap.width * scale))
    const h = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h)
    bitmap.close()
    return canvas.toDataURL('image/jpeg', 0.78)
  } catch {
    return null
  }
}

const EVENT_LABEL: Record<ItemEvent['type'], string> = {
  acquired: 'Acquired',
  moved: 'Moved',
  lent: 'Lent out',
  returned: 'Returned',
  sold: 'Sold',
  lost: 'Lost',
  stolen: 'Stolen',
  donated: 'Donated',
  consumed: 'Consumed (eaten)',
  restored: 'Back in possession',
}

function historyHtml(item: Item, containerName: (id: string) => string): string {
  const events = item.history ?? []
  if (events.length === 0) return ''
  const rows = events
    .map((e) => {
      const note =
        e.type === 'moved' && e.ref ? `Moved to ${esc(containerName(e.ref))}` : esc(e.note ?? '')
      return `<li><span class="when">${formatDate(e.at)}</span> <strong>${EVENT_LABEL[e.type]}</strong>${note ? ` — ${note}` : ''}</li>`
    })
    .join('')
  return `<details class="history"><summary>Provenance log (${events.length})</summary><ul>${rows}</ul></details>`
}

export async function buildInsurancePackage(): Promise<InsurancePackageResult> {
  const [buildings, rooms, boxes, items, fixtures, tags] = await Promise.all([
    db.buildings.toArray(),
    db.rooms.toArray(),
    db.boxes.toArray(),
    db.items.toArray(),
    db.fixtures.toArray(),
    db.tags.count(),
  ])

  const maps = buildLocationMaps(boxes, rooms, buildings)
  const containerName = (id: string) => maps.containers.get(id)?.label ?? 'unknown container'

  // ---- Pre-render imagery ---------------------------------------------------
  const photoThumbs = new Map<string, string>()
  const receiptThumbs = new Map<string, string>()
  for (const it of items) {
    if (it.photo) {
      const t = await thumbDataUrl(it.photo, 320)
      if (t) photoThumbs.set(it.id, t)
    }
    if (it.receipt) {
      // Receipts stay legible — they are the proof.
      const t = await thumbDataUrl(it.receipt, 900)
      if (t) receiptThumbs.set(it.id, t)
    }
  }
  const containerIcons = new Map<string, string>()
  for (const b of boxes) {
    const src = b.modelIcon ?? b.photo
    if (src) {
      const t = await thumbDataUrl(src, 160)
      if (t) containerIcons.set(b.id, t)
    }
  }

  // ---- Aggregates -------------------------------------------------------------
  const owned = (it: Item) => it.status == null || it.status === 'owned'
  const itemsByBox = new Map<string, Item[]>()
  for (const it of items) {
    ;(itemsByBox.get(it.boxId) ?? itemsByBox.set(it.boxId, []).get(it.boxId)!).push(it)
  }

  let totalValue = 0
  let documented = 0
  let receipts = 0
  let scans3d = 0
  for (const it of items) {
    if (owned(it) && it.value != null) totalValue += it.value * (it.quantity ?? 1)
    if (it.photo && it.value != null && (it.purchaseDate || it.receipt)) documented++
    if (it.receipt) receipts++
  }
  for (const b of boxes) if (b.model3d) scans3d++
  for (const f of fixtures) if (f.model3d) scans3d++

  const disposed = items.filter((it) => !owned(it))
  const lentOut = items.filter((it) => it.lentTo)
  const everLent = items.filter((it) => (it.history ?? []).some((e) => e.type === 'lent'))
  const realized = disposed
    .filter((it) => it.status === 'sold')
    .reduce((s, it) => s + (netGain(it) ?? 0), 0)

  // ---- Item row -----------------------------------------------------------
  const itemHtml = (it: Item): string => {
    const thumb = photoThumbs.get(it.id)
    const receipt = receiptThumbs.get(it.id)
    const lineValue = it.value != null ? it.value * (it.quantity ?? 1) : null
    const badges: string[] = []
    if (it.status && it.status !== 'owned') badges.push(`<span class="badge st-${it.status}">${it.status.toUpperCase()}</span>`)
    if (it.lentTo) badges.push(`<span class="badge st-lent">LENT TO ${esc(it.lentTo.toUpperCase())}</span>`)
    if (receipt) badges.push('<span class="badge st-receipt">🧾 RECEIPT ON FILE</span>')

    const facts: string[] = []
    if (it.quantity > 1) facts.push(`Qty ${it.quantity}`)
    if (it.purchaseDate) facts.push(`Purchased ${formatDate(it.purchaseDate)}`)
    if (it.purchaseCost != null) facts.push(`Paid ${formatCurrency(it.purchaseCost)} each`)
    if (it.status === 'sold' && it.soldPrice != null) {
      facts.push(
        `Sold ${it.soldAt ? formatDate(it.soldAt) : ''} for ${formatCurrency(it.soldPrice)}` +
          (it.soldFees ? ` (fees ${formatCurrency(it.soldFees)})` : ''),
      )
      const g = netGain(it)
      if (g != null) facts.push(`Net ${g >= 0 ? '+' : ''}${formatCurrency(g)}`)
    }
    if (it.notes) facts.push(esc(it.notes))

    return `<div class="item">
      ${thumb ? `<img class="thumb" src="${thumb}" alt="">` : '<div class="thumb empty"></div>'}
      <div class="item-body">
        <div class="item-head"><strong>${esc(it.name)}</strong>${badges.join('')}
          ${lineValue != null ? `<span class="val">${formatCurrency(lineValue)}</span>` : ''}
        </div>
        ${facts.length ? `<p class="facts">${facts.join(' · ')}</p>` : ''}
        ${historyHtml(it, containerName)}
        ${receipt ? `<details class="receipt"><summary>View receipt</summary><img src="${receipt}" alt="Receipt"></details>` : ''}
      </div>
    </div>`
  }

  // ---- Container card -------------------------------------------------------
  const containerHtml = (b: Container): string => {
    const its = itemsByBox.get(b.id) ?? []
    const value = its.reduce(
      (s, it) => (owned(it) && it.value != null ? s + it.value * (it.quantity ?? 1) : s),
      0,
    )
    const icon = containerIcons.get(b.id)
    return `<div class="container-card">
      <div class="container-head">
        ${icon ? `<img class="cicon" src="${icon}" alt="">` : ''}
        <div>
          <strong>${esc(b.label)}</strong> <code>${esc(b.code)}</code>
          ${b.model3d ? '<span class="badge st-3d">3D SCAN ON FILE</span>' : ''}
        </div>
        <span class="val">${value > 0 ? formatCurrency(value) : ''}</span>
      </div>
      ${its.length === 0 ? '<p class="muted">Empty.</p>' : its.map(itemHtml).join('')}
    </div>`
  }

  // ---- Rooms grouped by building/floor ---------------------------------------
  const boxesByRoom = new Map<string, Container[]>()
  const orphans: Container[] = []
  for (const b of boxes) {
    const roomId =
      b.parentType === 'room' && b.parentId ? b.parentId : (b.roomId ?? null)
    if (roomId && maps.rooms.has(roomId)) {
      ;(boxesByRoom.get(roomId) ?? boxesByRoom.set(roomId, []).get(roomId)!).push(b)
    } else if (!(b.parentType === 'container' && b.parentId)) {
      // Nested containers appear inside their parent's room section via the
      // location chain; only truly homeless containers go to "Unassigned".
      orphans.push(b)
    }
  }
  // Nested containers: file them under the room their chain terminates in.
  for (const b of boxes) {
    if (b.parentType === 'container' && b.parentId) {
      const path = resolveItemPath(b.id, maps)
      const room = path.find((n) => n.type === 'room')
      if (room) {
        ;(boxesByRoom.get(room.id) ?? boxesByRoom.set(room.id, []).get(room.id)!).push(b)
      } else {
        orphans.push(b)
      }
    }
  }

  const roomHtml = (room: Room): string => {
    const rb = boxesByRoom.get(room.id) ?? []
    const fxs = fixtures.filter((f) => f.roomId === room.id)
    const value = rb.reduce(
      (s, b) =>
        s +
        (itemsByBox.get(b.id) ?? []).reduce(
          (s2, it) => (owned(it) && it.value != null ? s2 + it.value * (it.quantity ?? 1) : s2),
          0,
        ),
      0,
    )
    return `<section class="room">
      <h3>${esc(room.name)} <span class="val">${value > 0 ? formatCurrency(value) : ''}</span></h3>
      <p class="muted">${rb.length} container${rb.length === 1 ? '' : 's'} · ${fxs.length} fixture${fxs.length === 1 ? '' : 's'}${room.shape ? ' · floor plan on file' : ''}${(room.anchors?.length ?? 0) > 0 ? ' · origin-point anchors installed' : ''}</p>
      ${rb.map(containerHtml).join('')}
    </section>`
  }

  const buildingSections = buildings
    .map((bld) => {
      const bldRooms = rooms.filter((r) => r.buildingId === bld.id)
      const byFloor = new Map<number, Room[]>()
      for (const r of bldRooms) {
        const f = r.floor ?? 0
        ;(byFloor.get(f) ?? byFloor.set(f, []).get(f)!).push(r)
      }
      const floors = [...byFloor.keys()].sort((a, b) => b - a)
      return `<section class="building">
        <h2>🏠 ${esc(bld.name)}</h2>
        ${floors
          .map(
            (f) =>
              `<h4 class="floor">${esc(floorLabel(f))}</h4>` +
              byFloor.get(f)!.map(roomHtml).join(''),
          )
          .join('')}
      </section>`
    })
    .join('')

  const looseRooms = rooms.filter((r) => !r.buildingId)
  const looseSection = looseRooms.length
    ? `<section class="building"><h2>📍 Standalone rooms</h2>${looseRooms.map(roomHtml).join('')}</section>`
    : ''
  const orphanSection = orphans.length
    ? `<section class="building"><h2>📦 Unassigned containers</h2>${orphans.map(containerHtml).join('')}</section>`
    : ''

  // ---- Lending ledger -------------------------------------------------------
  const lendingSection = everLent.length
    ? `<section class="building"><h2>📤 Lending ledger</h2>
       ${lentOut.length ? `<p>${lentOut.length} item${lentOut.length === 1 ? ' is' : 's are'} currently out.</p>` : '<p>Nothing currently lent out.</p>'}
       ${everLent
         .map(
           (it) => `<div class="item slim"><div class="item-body">
             <div class="item-head"><strong>${esc(it.name)}</strong>${it.lentTo ? `<span class="badge st-lent">OUT — WITH ${esc(it.lentTo.toUpperCase())}</span>` : ''}</div>
             ${historyHtml(it, containerName)}
           </div></div>`,
         )
         .join('')}
     </section>`
    : ''

  // ---- Disposed assets ------------------------------------------------------
  const disposedSection = disposed.length
    ? `<section class="building"><h2>🗂 Former assets (sold / lost / stolen / donated)</h2>
       <p>Realized net gains from sales: <strong>${realized >= 0 ? '+' : ''}${formatCurrency(realized)}</strong></p>
       ${disposed.map(itemHtml).join('')}
     </section>`
    : ''

  const now = new Date()
  const generated = formatDate(now.toISOString())
  const docCount = items.length

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Insurance Package — Manticore Asset Engine</title>
<style>
  :root { --brand:#4f46e5; --ink:#0f172a; --muted:#64748b; --line:#e2e8f0; }
  * { box-sizing: border-box; }
  body { font: 15px/1.5 system-ui, -apple-system, sans-serif; color: var(--ink); margin: 0; background:#f8fafc; }
  .wrap { max-width: 880px; margin: 0 auto; padding: 0 16px 64px; }
  header { background: var(--brand); color:#fff; padding: 36px 16px; }
  header .wrap { padding-bottom: 0; }
  header h1 { margin: 0 0 4px; font-size: 28px; }
  header p { margin: 0; opacity: .85; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit,minmax(150px,1fr)); gap: 10px; margin: -26px auto 26px; }
  .card { background:#fff; border:1px solid var(--line); border-radius: 12px; padding: 12px 14px; box-shadow: 0 4px 14px rgba(15,23,42,.06); }
  .card .k { font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
  .card .v { font-size: 20px; font-weight: 700; }
  h2 { font-size: 20px; border-bottom: 2px solid var(--brand); padding-bottom: 6px; margin: 34px 0 12px; }
  h3 { font-size: 16px; margin: 22px 0 4px; display:flex; justify-content: space-between; }
  h4.floor { color: var(--muted); text-transform: uppercase; font-size: 12px; letter-spacing: .06em; margin: 18px 0 4px; }
  .muted { color: var(--muted); font-size: 13px; margin: 2px 0 10px; }
  .val { color: var(--brand); font-weight: 700; margin-left: auto; }
  .container-card { background:#fff; border:1px solid var(--line); border-radius: 12px; padding: 12px 14px; margin: 8px 0; }
  .container-head { display:flex; align-items:center; gap:10px; margin-bottom: 8px; }
  .container-head code { background:#eef2ff; color: var(--brand); border-radius: 6px; padding: 1px 6px; font-size: 12px; }
  .cicon { width: 38px; height: 38px; border-radius: 8px; object-fit: cover; border: 1px solid var(--line); }
  .item { display:flex; gap: 10px; padding: 9px 0; border-top: 1px solid var(--line); }
  .item.slim { border-top: none; padding: 4px 0; }
  .thumb { width: 64px; height: 64px; border-radius: 10px; object-fit: cover; flex: none; border:1px solid var(--line); }
  .thumb.empty { background:#f1f5f9; }
  .item-body { flex: 1; min-width: 0; }
  .item-head { display:flex; align-items:center; gap: 6px; flex-wrap: wrap; }
  .facts { margin: 2px 0; font-size: 13px; color: var(--muted); }
  .badge { font-size: 10px; font-weight: 800; letter-spacing:.03em; border-radius: 6px; padding: 2px 6px; }
  .st-sold { background:#dcfce7; color:#15803d; } .st-lost { background:#fef9c3; color:#a16207; }
  .st-stolen { background:#fee2e2; color:#b91c1c; } .st-donated { background:#e0e7ff; color:#4338ca; }
  .st-lent { background:#fef3c7; color:#b45309; } .st-receipt { background:#ecfdf5; color:#047857; }
  .st-3d { background:#ede9fe; color:#6d28d9; }
  details { margin: 4px 0; font-size: 13px; }
  details summary { cursor: pointer; color: var(--brand); }
  .history ul { margin: 4px 0; padding-left: 18px; }
  .history .when { color: var(--muted); font-size: 12px; margin-right: 4px; }
  .receipt img { max-width: 100%; border-radius: 10px; border: 1px solid var(--line); margin-top: 6px; }
  footer { color: var(--muted); font-size: 12px; text-align: center; margin-top: 40px; }
  @media print {
    body { background: #fff; }
    details { open: true; }
    .card { box-shadow: none; }
  }
</style></head>
<body>
<header><div class="wrap">
  <h1>🛡️ Insurance Package</h1>
  <p>Complete asset dossier &amp; provenance ledger · Generated ${generated} · Manticore Asset Engine</p>
</div></header>
<div class="wrap">
  <div class="cards">
    <div class="card"><div class="k">Net worth (owned)</div><div class="v">${formatCurrency(totalValue)}</div></div>
    <div class="card"><div class="k">Items on ledger</div><div class="v">${docCount}</div></div>
    <div class="card"><div class="k">Insurance-grade docs</div><div class="v">${documented}</div></div>
    <div class="card"><div class="k">Receipts on file</div><div class="v">${receipts}</div></div>
    <div class="card"><div class="k">3D scans</div><div class="v">${scans3d}</div></div>
    <div class="card"><div class="k">Tagged assets</div><div class="v">${tags}</div></div>
  </div>
  <p class="muted">This dossier was generated from a continuously maintained personal asset ledger:
  every item below carries its own provenance log — acquisition, paid price, receipts, physical
  location history, lending records, and disposal records with realized gains. Estimated values are
  owner estimates unless otherwise documented. A machine-readable full backup and a 3D digital-twin
  tour file accompany this document in the same folder.</p>
  ${buildingSections}
  ${looseSection}
  ${orphanSection}
  ${lendingSection}
  ${disposedSection}
  <footer>Generated by Manticore Asset Engine · ${esc(now.toISOString())}</footer>
</div>
</body></html>`

  return {
    html: new Blob([html], { type: 'text/html' }),
    filename: `Insurance_Package_${now.toISOString().slice(0, 10)}.html`,
    items: docCount,
    documented,
    receipts,
    totalValue,
  }
}
