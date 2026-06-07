import { db } from '@/db/database'
import type { Box, Item, Room } from '@/types'
import { formatCurrency, formatDate } from '@/lib/format'
import { positionHint } from '@/lib/location'

interface ReportOptions {
  includePhotos?: boolean
}

const MARGIN = 15
const BRAND: [number, number, number] = [79, 70, 229]
const INK: [number, number, number] = [15, 23, 42]
const MUTED: [number, number, number] = [100, 116, 139]
const LINE: [number, number, number] = [226, 232, 240]

/** Build a polished, insurance-ready inventory PDF and return it as a Blob. */
export async function generateInventoryReport(
  opts: ReportOptions = {},
): Promise<Blob> {
  const includePhotos = opts.includePhotos ?? true
  const { jsPDF } = await import('jspdf')

  const [rooms, boxes, items] = await Promise.all([
    db.rooms.toArray(),
    db.boxes.toArray(),
    db.items.toArray(),
  ])

  // Group items by box and compute value rollups.
  const itemsByBox = new Map<string, Item[]>()
  const valueByBox = new Map<string, number>()
  for (const item of items) {
    ;(itemsByBox.get(item.boxId) ?? itemsByBox.set(item.boxId, []).get(item.boxId)!).push(item)
    const line = (item.value ?? 0) * (item.quantity ?? 1)
    valueByBox.set(item.boxId, (valueByBox.get(item.boxId) ?? 0) + line)
  }
  const total = [...valueByBox.values()].reduce((a, c) => a + c, 0)

  // Optionally pre-render square photo thumbnails.
  const thumbs = new Map<string, string>()
  if (includePhotos) {
    for (const item of items) {
      if (item.photo) {
        try {
          thumbs.set(item.id, await squareThumb(item.photo, 220))
        } catch {
          // skip unreadable photo
        }
      }
    }
  }

  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const contentW = pageW - MARGIN * 2
  let y = MARGIN

  const ensure = (needed: number) => {
    if (y + needed > pageH - MARGIN) {
      doc.addPage()
      y = MARGIN
    }
  }

  // ---- Cover -------------------------------------------------------------
  doc.setFillColor(...BRAND)
  doc.rect(0, 0, pageW, 70, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(26)
  doc.text('Inventory Report', MARGIN, 34)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(12)
  doc.text('Manticore Asset Engine', MARGIN, 44)
  doc.setFontSize(10)
  doc.text(`Generated ${formatDate(new Date().toISOString())}`, MARGIN, 53)

  y = 86

  // Summary card
  const cardH = 34
  doc.setDrawColor(...LINE)
  doc.setFillColor(248, 250, 252)
  doc.roundedRect(MARGIN, y, contentW, cardH, 3, 3, 'FD')
  doc.setTextColor(...MUTED)
  doc.setFontSize(10)
  doc.text('Total estimated value', MARGIN + 8, y + 12)
  doc.setTextColor(...INK)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(22)
  doc.text(formatCurrency(total), MARGIN + 8, y + 25)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.setTextColor(...MUTED)
  const stats =
    `${rooms.length} ${rooms.length === 1 ? 'room' : 'rooms'}   ·   ` +
    `${boxes.length} ${boxes.length === 1 ? 'container' : 'containers'}   ·   ` +
    `${items.length} ${items.length === 1 ? 'item' : 'items'}`
  doc.text(stats, pageW - MARGIN - 8, y + 25, { align: 'right' })
  y += cardH + 12

  // ---- Body --------------------------------------------------------------
  const groups = groupByRoom(rooms, boxes)

  for (const group of groups) {
    const roomValue = group.boxes.reduce(
      (s, b) => s + (valueByBox.get(b.id) ?? 0),
      0,
    )
    ensure(16)
    // Room heading
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(14)
    doc.setTextColor(...INK)
    doc.text(group.name, MARGIN, y)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(10)
    doc.setTextColor(...BRAND)
    doc.text(formatCurrency(roomValue), pageW - MARGIN, y, { align: 'right' })
    y += 3
    doc.setDrawColor(...BRAND)
    doc.setLineWidth(0.5)
    doc.line(MARGIN, y, pageW - MARGIN, y)
    y += 7

    if (group.boxes.length === 0) {
      doc.setTextColor(...MUTED)
      doc.setFontSize(9)
      doc.text('No containers in this room.', MARGIN, y)
      y += 8
      continue
    }

    for (const box of group.boxes) {
      const boxItems = itemsByBox.get(box.id) ?? []
      const boxValue = valueByBox.get(box.id) ?? 0
      ensure(18)

      // Box header
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(11)
      doc.setTextColor(...INK)
      doc.text(box.label, MARGIN, y)
      doc.setFont('courier', 'normal')
      doc.setFontSize(9)
      doc.setTextColor(...MUTED)
      doc.text(box.code, MARGIN, y + 5)
      if (box.x != null && box.y != null) {
        doc.setFont('helvetica', 'normal')
        doc.text(`·  ${positionHint(box.x, box.y)}`, MARGIN + 26, y + 5)
      }
      if (boxValue > 0) {
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(10)
        doc.setTextColor(...INK)
        doc.text(formatCurrency(boxValue), pageW - MARGIN, y, { align: 'right' })
      }
      y += 9

      // Items
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(10)
      if (boxItems.length === 0) {
        doc.setTextColor(...MUTED)
        doc.text('(empty)', MARGIN + 4, y)
        y += 6
      } else {
        for (const item of boxItems) {
          ensure(7)
          doc.setTextColor(...INK)
          const qty = item.quantity > 1 ? ` ×${item.quantity}` : ''
          doc.text(`•  ${item.name}${qty}`, MARGIN + 4, y)
          if (item.value != null) {
            doc.setTextColor(...MUTED)
            doc.text(
              formatCurrency(item.value * (item.quantity ?? 1)),
              pageW - MARGIN,
              y,
              { align: 'right' },
            )
          }
          y += 6
        }

        // Photo strip
        if (includePhotos) {
          const photoItems = boxItems.filter((i) => thumbs.has(i.id))
          if (photoItems.length > 0) {
            const size = 22
            const gap = 4
            const perRow = Math.floor((contentW - 4) / (size + gap))
            let col = 0
            ensure(size + 4)
            let rowY = y + 1
            for (const item of photoItems) {
              if (col >= perRow) {
                col = 0
                rowY += size + gap
                ensure(0)
                y = rowY
                ensure(size + 4)
                rowY = y
              }
              const x = MARGIN + 4 + col * (size + gap)
              try {
                doc.addImage(thumbs.get(item.id)!, 'JPEG', x, rowY, size, size)
                doc.setDrawColor(...LINE)
                doc.setLineWidth(0.2)
                doc.roundedRect(x, rowY, size, size, 1.5, 1.5, 'S')
              } catch {
                // ignore bad image
              }
              col++
            }
            y = rowY + size + 4
          }
        }
      }
      y += 4
    }
    y += 4
  }

  // ---- Footers -----------------------------------------------------------
  const pages = doc.getNumberOfPages()
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(...MUTED)
    doc.text(
      'Generated by Manticore Asset Engine',
      MARGIN,
      pageH - 8,
    )
    doc.text(`Page ${i} of ${pages}`, pageW - MARGIN, pageH - 8, {
      align: 'right',
    })
  }

  return doc.output('blob')
}

interface RoomGroup {
  name: string
  boxes: Box[]
}

function groupByRoom(rooms: Room[], boxes: Box[]): RoomGroup[] {
  const byRoom = new Map<string, Box[]>()
  const unassigned: Box[] = []
  for (const box of boxes) {
    if (box.roomId) {
      ;(byRoom.get(box.roomId) ?? byRoom.set(box.roomId, []).get(box.roomId)!).push(box)
    } else {
      unassigned.push(box)
    }
  }
  const groups: RoomGroup[] = rooms
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((room) => ({ name: room.name, boxes: byRoom.get(room.id) ?? [] }))
  if (unassigned.length > 0) {
    groups.push({ name: 'Unassigned', boxes: unassigned })
  }
  return groups
}

/** Center-crop an image blob to a square JPEG data URL. */
async function squareThumb(blob: Blob, size: number): Promise<string> {
  const bitmap = await createImageBitmap(blob)
  const side = Math.min(bitmap.width, bitmap.height)
  const sx = (bitmap.width - side) / 2
  const sy = (bitmap.height - side) / 2
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, size, size)
  bitmap.close()
  return canvas.toDataURL('image/jpeg', 0.8)
}
