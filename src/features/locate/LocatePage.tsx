import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { db } from '@/db/database'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { PageLoader } from '@/components/ui/Spinner'
import { EmptyState } from '@/components/ui/EmptyState'
import { ScanIcon, TagIcon } from '@/components/ui/Icon'
import { parseScanPayload } from '@/lib/qr'
import { isNativePlatform } from '@/lib/platform'
import { scanQrCode, ScanError } from '@/features/scanner/scanner'
import { isNfcSupported, readNfcTag, NfcError } from '@/features/tags/nfc'
import { usePro } from '@/features/pro/ProContext'
import { containerEmoji } from '@/features/containers/containerTypes'
import {
  buildLocationMaps,
  formatLocationPath,
  resolveContainerPath,
} from '@/features/containers/location'
import { locationHintSentence } from '@/features/mapping/relativeLocation'
import { fixtureSpec } from '@/features/mapping/fixtureCatalog'
import { useViewportPanZoom } from '@/hooks/useViewportPanZoom'
import { buildingWorldWalkPath } from '@/features/buildings/worldWalkNav'
import type { Container, Fixture, Room, RoomAnchor } from '@/types'
import {
  mapBearingDeg,
  mapDistanceMeters,
  normalizeDeg,
  turnPhrase,
  compassFallbackHint,
  useCompassPermission,
} from './compass'

/**
 * Guided find (Pro): walk to a physical origin point, scan it, and the app
 * leads you from there to the container — live compass arrow when the anchor
 * has a calibrated heading, map-aligned guidance otherwise, always ending in
 * a human phrase like "under the bed, in box BX-X343".
 */

type Step =
  | { kind: 'scan' }
  | { kind: 'guide'; anchor: RoomAnchor }

export function LocatePage() {
  const { boxId } = useParams()
  const navigate = useNavigate()
  const { isPro, openPaywall } = usePro()
  const native = isNativePlatform()

  const containers = useLiveQuery(() => db.boxes.toArray(), [])
  const rooms = useLiveQuery(() => db.rooms.toArray(), [])
  const buildings = useLiveQuery(() => db.buildings.toArray(), [])
  const fixtures = useLiveQuery(() => db.fixtures.toArray(), [])

  const [step, setStep] = useState<Step>({ kind: 'scan' })
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState<'qr' | 'nfc' | null>(null)
  const [nfcSupported, setNfcSupported] = useState(false)

  useEffect(() => {
    void isNfcSupported().then(setNfcSupported)
  }, [])

  const maps = useMemo(
    () =>
      containers && rooms && buildings
        ? buildLocationMaps(containers, rooms, buildings)
        : null,
    [containers, rooms, buildings],
  )

  // Resolve the target: the scanned/requested container, plus the outermost
  // physically-placed container holding it (that's the dot on the map).
  const target = useMemo(() => {
    if (!maps || !boxId) return null
    const box = maps.containers.get(boxId)
    if (!box) return null
    let outer: Container = box
    const visited = new Set<string>()
    while (
      outer.parentType === 'container' &&
      outer.parentId &&
      !visited.has(outer.id)
    ) {
      visited.add(outer.id)
      const parent = maps.containers.get(outer.parentId)
      if (!parent) break
      outer = parent
    }
    const room =
      outer.roomId && outer.x != null && outer.y != null
        ? maps.rooms.get(outer.roomId)
        : undefined
    return { box, outer, room: room ?? null }
  }, [maps, boxId])

  const roomFixtures = useMemo(
    () =>
      target?.room
        ? (fixtures ?? []).filter((f: Fixture) => f.roomId === target.room!.id)
        : [],
    [fixtures, target],
  )

  if (!containers || !rooms || !buildings || fixtures === undefined) {
    return <PageLoader />
  }

  if (!target) {
    return (
      <>
        <TopBar title="Guide me" back />
        <EmptyState
          icon={<span className="text-4xl">🧭</span>}
          title="Container not found"
          description="It may have been deleted."
        />
      </>
    )
  }

  if (!isPro) {
    return (
      <>
        <TopBar title="Guide me" subtitle="Origin-point navigation" back />
        <div className="p-4">
          <Card className="flex flex-col items-center gap-3 p-8 text-center">
            <span className="text-5xl">🧭</span>
            <h2 className="text-lg font-bold text-slate-900">
              Let the app walk you to it
            </h2>
            <p className="max-w-xs text-sm text-slate-500">
              Stick origin-point QR markers in your rooms, scan one, and get
              live arrow + distance guidance straight to any container — ending
              with "{`under the bed, in box ${target.outer.code}`}".
            </p>
            <Button block size="lg" onClick={() => openPaywall('guided-find')}>
              Unlock guided find
            </Button>
          </Card>
        </div>
      </>
    )
  }

  const { box, outer, room } = target

  if (!room) {
    return (
      <>
        <TopBar title="Guide me" back />
        <div className="flex flex-col gap-3 p-4">
          <Card className="flex flex-col gap-2 p-5">
            <p className="text-sm text-slate-600">
              <span className="font-semibold">{box.label}</span> isn't placed on
              any room map yet, so there's nothing to navigate to.
            </p>
            <p className="text-xs text-slate-400">
              Open the container, use <strong>Place</strong> to drop it on its
              room's floor plan, then guidance will work.
            </p>
            <Button variant="secondary" onClick={() => navigate(`/containers/${box.id}`)}>
              Open container
            </Button>
          </Card>
        </div>
      </>
    )
  }

  const anchors = room.anchors ?? []
  const nested = box.id !== outer.id

  const destinationCard = (
    <Card className="flex items-center gap-3 p-4">
      <span
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-2xl"
        style={{ backgroundColor: `${outer.color}1a` }}
      >
        {containerEmoji(outer.containerType)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-slate-900">
          {nested ? `${box.label} → inside ${outer.label}` : outer.label}
        </p>
        <p className="truncate text-xs text-slate-500">
          {formatLocationPath(resolveContainerPath(outer.id, maps!).slice(1)) ||
            room.name}
        </p>
        <p className="mt-0.5 text-xs font-medium text-emerald-600">
          {locationHintSentence(outer.x!, outer.y!, roomFixtures, room)}{' '}
          In <span className="font-mono">{outer.code}</span>.
        </p>
      </div>
    </Card>
  )

  if (anchors.length === 0) {
    return (
      <>
        <TopBar title="Guide me" subtitle={room.name} back />
        <div className="flex flex-col gap-3 p-4">
          {destinationCard}
          <Card className="flex flex-col gap-2 p-5">
            <h2 className="text-sm font-bold text-slate-900">
              ⚓ No origin points in {room.name} yet
            </h2>
            <p className="text-sm text-slate-500">
              Origin points are QR markers you stick at fixed spots (a door
              frame, a shelf corner). Scan one and the app knows exactly where
              you're standing — then it walks you to the box.
            </p>
            <Link to={`/rooms/${room.id}`}>
              <Button block>Set up origin points</Button>
            </Link>
            <Link to={`/rooms/${room.id}?locate=${outer.id}`}>
              <Button block variant="secondary">
                Just show it on the map
              </Button>
            </Link>
            {room.buildingId && (
              <Button
                block
                variant="secondary"
                onClick={() =>
                  navigate(buildingWorldWalkPath(room.buildingId!), {
                    state: { spawn: { roomId: room.id, findBox: outer.id } },
                  })
                }
              >
                🎯 Show in 3D world
              </Button>
            )}
          </Card>
        </div>
      </>
    )
  }

  const startGuidance = (anchor: RoomAnchor) => {
    setNotice(null)
    setStep({ kind: 'guide', anchor })
  }

  const handlePayload = (raw: string) => {
    const result = parseScanPayload(raw)
    if (!result || result.kind !== 'anchor') {
      setNotice('That code is not an origin point. Look for the ⚓ label.')
      return
    }
    if (result.roomId !== room.id) {
      const otherRoom = maps!.rooms.get(result.roomId)
      setNotice(
        otherRoom
          ? `That origin point is in ${otherRoom.name} — your item is in ${room.name}. Head there first.`
          : 'That origin point belongs to a different room.',
      )
      return
    }
    const anchor = anchors.find((a) => a.id === result.anchorId)
    if (!anchor) {
      setNotice('This origin point was removed from the room. Scan another one.')
      return
    }
    startGuidance(anchor)
  }

  const handleScanQr = async () => {
    setBusy('qr')
    setNotice(null)
    try {
      const raw = await scanQrCode()
      if (raw != null) handlePayload(raw)
    } catch (err) {
      setNotice(err instanceof ScanError ? err.message : 'Scanning failed.')
    } finally {
      setBusy(null)
    }
  }

  const handleNfc = async () => {
    setBusy('nfc')
    setNotice(null)
    try {
      const raw = await readNfcTag()
      if (raw != null) handlePayload(raw)
    } catch (err) {
      setNotice(err instanceof NfcError ? err.message : 'NFC read failed.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <TopBar title="Guide me" subtitle={`${box.label} · ${room.name}`} back />
      <div className="flex flex-col gap-3 p-4 pb-8">
        {destinationCard}

        {notice && (
          <Card className="border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            {notice}
          </Card>
        )}

        {step.kind === 'scan' ? (
          <Card className="flex flex-col gap-3 p-5">
            <div className="text-center">
              <span className="text-4xl">⚓</span>
              <h2 className="mt-1 text-base font-bold text-slate-900">
                Go to an origin point and scan it
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                {room.name} has {anchors.length} origin point
                {anchors.length === 1 ? '' : 's'}:{' '}
                {anchors.map((a) => a.label).join(', ')}. Walk to the nearest
                one and scan its label.
              </p>
            </div>
            {native && (
              <Button
                block
                size="lg"
                disabled={busy != null}
                leftIcon={<ScanIcon width={18} height={18} />}
                onClick={handleScanQr}
              >
                {busy === 'qr' ? 'Opening camera…' : 'Scan origin QR'}
              </Button>
            )}
            {native && nfcSupported && (
              <Button
                block
                variant="secondary"
                disabled={busy != null}
                leftIcon={<TagIcon width={18} height={18} />}
                onClick={handleNfc}
              >
                {busy === 'nfc' ? 'Hold tag to phone…' : 'Tap origin NFC tag'}
              </Button>
            )}
            <div className="flex flex-col gap-1.5">
              <p className="text-center text-xs text-slate-400">
                …or tell me where you're standing:
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {anchors.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => startGuidance(a)}
                    className="rounded-full border border-border bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 shadow-sm active:bg-slate-100"
                  >
                    ⚓ {a.label}
                  </button>
                ))}
              </div>
            </div>
          </Card>
        ) : (
          <Guidance
            anchor={step.anchor}
            room={room}
            fixtures={roomFixtures}
            outer={outer}
            nested={nested ? box : null}
            onRescan={() => setStep({ kind: 'scan' })}
            onFound={() => navigate(`/containers/${box.id}`)}
            onShow3d={
              room.buildingId
                ? () =>
                    navigate(buildingWorldWalkPath(room.buildingId!), {
                      state: { spawn: { roomId: room.id, findBox: outer.id } },
                    })
                : undefined
            }
          />
        )}
      </div>
    </>
  )
}

function Guidance({
  anchor,
  room,
  fixtures,
  outer,
  nested,
  onRescan,
  onFound,
  onShow3d,
}: {
  anchor: RoomAnchor
  room: Room
  fixtures: Fixture[]
  outer: Container
  nested: Container | null
  onRescan: () => void
  onFound: () => void
  onShow3d?: () => void
}) {
  const { heading, requestAccess } = useCompassPermission(true)

  const distanceM = mapDistanceMeters(
    anchor.x,
    anchor.y,
    outer.x!,
    outer.y!,
    room.mapWidth,
    room.mapHeight,
  )
  const bearingOnMap = mapBearingDeg(
    anchor.x,
    anchor.y,
    outer.x!,
    outer.y!,
    room.mapWidth,
    room.mapHeight,
  )

  const calibrated = anchor.headingDeg != null
  const targetBearing = calibrated
    ? normalizeDeg(anchor.headingDeg! + bearingOnMap)
    : bearingOnMap
  const liveCompass = heading != null
  const arrowDeg = liveCompass
    ? normalizeDeg(targetBearing - heading!)
    : targetBearing

  const phrase = locationHintSentence(outer.x!, outer.y!, fixtures, room)

  return (
    <>
      <Card className="flex flex-col items-center gap-2 p-6">
        <div
          className="flex h-28 w-28 items-center justify-center rounded-full bg-brand-50 text-6xl transition-transform duration-200"
          style={{ transform: `rotate(${arrowDeg}deg)` }}
        >
          ⬆️
        </div>
        <p className="text-lg font-bold text-slate-900">
          {distanceM < 0.5 ? "You're right on top of it!" : turnPhrase(arrowDeg)}
        </p>
        {!liveCompass && (
          <p className="text-center text-xs text-slate-500">
            {compassFallbackHint(calibrated)}
          </p>
        )}
        {!liveCompass && (
          <Button size="sm" variant="secondary" onClick={() => void requestAccess()}>
            Enable live compass arrow
          </Button>
        )}
        {liveCompass && !calibrated && (
          <p className="text-center text-xs text-slate-500">
            Tip: calibrate direction at this origin (room map → ⚓ → 🧭) for better accuracy.
          </p>
        )}
        <p className="text-3xl font-black tabular-nums text-brand-600">
          ~{distanceM < 10 ? distanceM.toFixed(1) : Math.round(distanceM)} m
        </p>
        <p className="text-center text-sm font-medium text-emerald-700">
          {phrase} In{' '}
          <span className="font-mono font-bold">{outer.code}</span>
          {nested ? (
            <>
              {' '}
              — then look inside for{' '}
              <span className="font-semibold">{nested.label}</span>.
            </>
          ) : (
            '.'
          )}
        </p>
      </Card>

      <MiniRouteMap anchor={anchor} room={room} fixtures={fixtures} outer={outer} />

      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={onRescan}>
          ⚓ Rescan origin
        </Button>
        <Button onClick={onFound}>🎉 Found it!</Button>
      </div>
      {onShow3d && (
        <Button block variant="secondary" onClick={onShow3d}>
          🎯 Open 3D world beacon
        </Button>
      )}
    </>
  )
}

/** Tiny route map: room outline, fixtures, anchor → target line (pan + zoom). */
function MiniRouteMap({
  anchor,
  room,
  fixtures,
  outer,
}: {
  anchor: RoomAnchor
  room: Room
  fixtures: Fixture[]
  outer: Container
}) {
  const W = room.mapWidth
  const H = room.mapHeight
  const { innerStyle, handlers, zoomIn, zoomOut, reset } = useViewportPanZoom()
  const outlinePoints =
    room.shape?.kind === 'poly' && room.shape.points.length >= 3
      ? room.shape.points
      : [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 1 },
          { x: 0, y: 1 },
        ]
  const outline =
    outlinePoints
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x * W},${p.y * H}`)
      .join(' ') + ' Z'

  const ax = anchor.x * W
  const ay = anchor.y * H
  const tx = outer.x! * W
  const ty = outer.y! * H
  const unit = Math.max(W, H)

  return (
    <Card className="relative overflow-hidden p-2">
      <div className="overflow-hidden rounded-xl" style={{ touchAction: 'none' }} {...handlers}>
        <div style={innerStyle}>
          <svg
            viewBox={`${-unit * 0.03} ${-unit * 0.03} ${W + unit * 0.06} ${H + unit * 0.06}`}
            className="block h-auto w-full min-h-[140px]"
          >
            <path d={outline} fill="#f8fafc" stroke="#cbd5e1" strokeWidth={unit * 0.008} />
            {fixtures.map((f) => {
              const spec = fixtureSpec(f.kind)
              return (
                <g
                  key={f.id}
                  transform={`translate(${f.x * W}, ${f.y * H}) rotate(${f.rotation})`}
                >
                  <rect
                    x={(-f.w * W) / 2}
                    y={(-f.h * H) / 2}
                    width={f.w * W}
                    height={f.h * H}
                    rx={unit * 0.01}
                    fill={`${spec.color}33`}
                    stroke={`${spec.color}66`}
                    strokeWidth={unit * 0.004}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={Math.min(f.w * W, f.h * H) * 0.6}
                    style={{ userSelect: 'none' }}
                  >
                    {spec.emoji}
                  </text>
                </g>
              )
            })}
            <line
              x1={ax}
              y1={ay}
              x2={tx}
              y2={ty}
              stroke="#6366f1"
              strokeWidth={unit * 0.012}
              strokeDasharray={`${unit * 0.025} ${unit * 0.02}`}
              strokeLinecap="round"
            />
            <circle cx={ax} cy={ay} r={unit * 0.028} fill="#0ea5e9" stroke="#ffffff" strokeWidth={unit * 0.008} />
            <text x={ax} y={ay} textAnchor="middle" dominantBaseline="central" fontSize={unit * 0.035}>
              ⚓
            </text>
            <circle cx={tx} cy={ty} r={unit * 0.03} fill={outer.color} stroke="#ffffff" strokeWidth={unit * 0.008}>
              <animate attributeName="r" values={`${unit * 0.03};${unit * 0.05};${unit * 0.03}`} dur="1.6s" repeatCount="indefinite" />
            </circle>
            <text x={tx} y={ty} textAnchor="middle" dominantBaseline="central" fontSize={unit * 0.04}>
              {containerEmoji(outer.containerType)}
            </text>
          </svg>
        </div>
      </div>
      <div className="absolute right-3 top-3 flex flex-col gap-1">
        <button type="button" aria-label="Zoom in" onClick={zoomIn} className="flex h-7 w-7 items-center justify-center rounded-md bg-white/95 text-xs font-bold text-slate-700 shadow">
          +
        </button>
        <button type="button" aria-label="Zoom out" onClick={zoomOut} className="flex h-7 w-7 items-center justify-center rounded-md bg-white/95 text-xs font-bold text-slate-700 shadow">
          −
        </button>
        <button type="button" aria-label="Reset view" onClick={reset} className="flex h-7 w-7 items-center justify-center rounded-md bg-white/95 text-[9px] font-bold text-slate-600 shadow">
          ⟲
        </button>
      </div>
      <p className="pb-1 pt-1.5 text-center text-[10px] font-medium text-slate-400">
        Pinch or drag to explore · ⚓ you · {containerEmoji(outer.containerType)} {outer.code}
      </p>
    </Card>
  )
}
