import { buildingsRepo, containersRepo, roomsRepo } from '@/db/repositories'
import {
  buildLocationMaps,
  resolveCurrentPlace,
} from '@/features/containers/location'
import { encodeAnchorPayload } from '@/lib/qr'
import type { Container, Room, RoomAnchor } from '@/types'
import type { PrintPack, PrintPackLabel } from './types'

async function roomNameFor(container: Container): Promise<string | undefined> {
  const [containers, rooms, buildings] = await Promise.all([
    containersRepo.list(),
    roomsRepo.list(),
    buildingsRepo.list(),
  ])
  const maps = buildLocationMaps(containers, rooms, buildings)
  const place = resolveCurrentPlace(container.id, maps)
  if (!place) return undefined
  if (place.type === 'room') return place.name
  if (place.type === 'building') return place.name
  return undefined
}

export async function labelRowFromContainer(c: Container): Promise<PrintPackLabel> {
  return {
    code: c.code,
    label: c.label,
    roomName: await roomNameFor(c),
  }
}

export async function buildPrintPack(
  containers: Container[],
  title: string,
): Promise<PrintPack> {
  const labels = await Promise.all(containers.map(labelRowFromContainer))
  return {
    app: 'manticore-print-pack',
    v: 1,
    title: title.trim() || 'Container labels',
    createdAt: new Date().toISOString(),
    labels,
  }
}

export function labelRowFromAnchor(room: Room, anchor: RoomAnchor): PrintPackLabel {
  return {
    kind: 'anchor',
    code: anchor.id.slice(0, 8).toUpperCase(),
    label: `⚓ ${anchor.label}`,
    roomName: room.name,
    qrPayload: encodeAnchorPayload(room.id, anchor.id),
  }
}

export function buildAnchorPrintPack(
  entries: { room: Room; anchor: RoomAnchor }[],
  title: string,
): PrintPack {
  return {
    app: 'manticore-print-pack',
    v: 1,
    title: title.trim() || 'Origin point labels',
    createdAt: new Date().toISOString(),
    labels: entries.map(({ room, anchor }) => labelRowFromAnchor(room, anchor)),
  }
}

/** Merge container + origin labels into one pack for the print station. */
export async function buildMixedPrintPack(opts: {
  containers: Container[]
  anchors: { room: Room; anchor: RoomAnchor }[]
  title: string
}): Promise<PrintPack> {
  const boxLabels = await Promise.all(opts.containers.map(labelRowFromContainer))
  const anchorLabels = opts.anchors.map(({ room, anchor }) =>
    labelRowFromAnchor(room, anchor),
  )
  const labels = [...boxLabels, ...anchorLabels]
  return {
    app: 'manticore-print-pack',
    v: 1,
    title: opts.title.trim() || 'Manticore labels',
    createdAt: new Date().toISOString(),
    labels,
  }
}
