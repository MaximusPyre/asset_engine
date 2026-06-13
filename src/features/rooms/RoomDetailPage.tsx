import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { db } from '@/db/database'
import { containersRepo, fixturesRepo, roomsRepo } from '@/db/repositories'
import type { Fixture } from '@/types'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { TextField } from '@/components/ui/Field'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { PageLoader } from '@/components/ui/Spinner'
import { EmptyState } from '@/components/ui/EmptyState'
import {
  BoxIcon,
  EditIcon,
  MapPinIcon,
  PlusIcon,
  RoomsIcon,
  RotateIcon,
  SparkIcon,
  TrashIcon,
} from '@/components/ui/Icon'
import { FloorPlanEditor } from '@/features/mapping/FloorPlanEditor'
import { FixturePalette } from '@/features/mapping/FixturePalette'
import { fixtureSpec, type FixtureSpec } from '@/features/mapping/fixtureCatalog'
import { locationHintSentence } from '@/features/mapping/relativeLocation'
import { FLOOR_STYLES } from '@/features/mapping/floorStyles'
import { usePro } from '@/features/pro/ProContext'
import { ManticoreARScan, arAvailable, isArCancel } from '@/features/ar/arScanPlugin'
import { AnchorsSection, makeAnchor } from '@/features/locate/AnchorsSection'
import { SpinCaptureModal } from '@/features/scan3d/SpinCaptureModal'
import { createMesh3DTask, Mesh3DError } from '@/features/scan3d/mesh3d'
import { useFixtureMeshTasks } from '@/features/scan3d/useFixtureMesh'
import { RoomBuildMeter } from './RoomBuildMeter'
import { Room3DView } from './Room3DView'
import { formatCurrency } from '@/lib/format'
import { captureItemPhoto } from '@/lib/photo'
import { useObjectUrl } from '@/lib/useObjectUrl'
import { cn } from '@/lib/cn'
import { useValuation } from '@/features/valuation/useValuation'

export function RoomDetailPage() {
  const { roomId } = useParams()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const locateBoxId = searchParams.get('locate')
  const [placingBoxId, setPlacingBoxId] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [decorating, setDecorating] = useState(false)
  const [selectedFixtureId, setSelectedFixtureId] = useState<string | null>(null)
  const [showReference, setShowReference] = useState(true)
  const [capturingPhoto, setCapturingPhoto] = useState(false)
  const [view3d, setView3d] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [scanMsg, setScanMsg] = useState<string | null>(null)
  const [placingAnchorName, setPlacingAnchorName] = useState<string | null>(null)
  const [scanFixtureId, setScanFixtureId] = useState<string | null>(null)
  const [fixtureScanMsg, setFixtureScanMsg] = useState<string | null>(null)
  const [shareBusy, setShareBusy] = useState<'tour' | 'dollhouse' | null>(null)
  const { isPro, openPaywall } = usePro()

  const valuation = useValuation()
  const room = useLiveQuery(
    () => (roomId ? roomsRepo.get(roomId) : undefined),
    [roomId],
  )
  const boxes = useLiveQuery(
    () => (roomId ? containersRepo.listByRoom(roomId) : []),
    [roomId],
  )
  const fixtures = useLiveQuery(
    () => (roomId ? fixturesRepo.listByRoom(roomId) : []),
    [roomId],
  )
  // Items placed loose in this room (shown as map markers).
  const looseItems = useLiveQuery(
    () => (roomId ? db.items.where('roomId').equals(roomId).toArray() : []),
    [roomId],
  )
  // Owned decor skins (gacha pulls) applicable to fixtures.
  const decorSkins = useLiveQuery(
    () =>
      db.decor
        .where('stage')
        .equals('ready')
        .filter((d) => d.kind === 'furniture-skin' || d.kind === 'structure-skin')
        .toArray(),
    [],
  )
  const referencePhotoUrl = useObjectUrl(room?.referencePhoto ?? null)
  const allRooms = useLiveQuery(() => roomsRepo.list(), [])
  // Drives any in-flight furniture mesh generations for this room.
  useFixtureMeshTasks(fixtures)

  if (room === undefined || boxes === undefined || fixtures === undefined) {
    return (
      <>
        <TopBar title="Room" back />
        <PageLoader />
      </>
    )
  }

  if (room === null) {
    return (
      <>
        <TopBar title="Room" back />
        <EmptyState
          icon={<RoomsIcon />}
          title="Room not found"
          description="This room may have been deleted."
          action={<Button onClick={() => navigate('/rooms')}>Back to rooms</Button>}
        />
      </>
    )
  }

  const placedBoxes = boxes.filter((b) => b.x != null && b.y != null)
  const unplacedBoxes = boxes.filter((b) => b.x == null || b.y == null)
  const placingBox = boxes.find((b) => b.id === placingBoxId)
  const locateBox = locateBoxId
    ? boxes.find((b) => b.id === locateBoxId)
    : undefined
  const selectedFixture = selectedFixtureId
    ? fixtures.find((f) => f.id === selectedFixtureId)
    : undefined

  const handleShareTour = async () => {
    setShareBusy('tour')
    try {
      const { buildRoomTour, shareTourFile } = await import('@/features/tours/tour')
      await shareTourFile(await buildRoomTour(room.id))
    } catch {
      // share sheet dismissed
    } finally {
      setShareBusy(null)
    }
  }

  const handleDollhouse = async () => {
    setShareBusy('dollhouse')
    try {
      // Dynamic import keeps three.js out of the main bundle.
      const { exportRoomDollhouse } = await import('@/features/print3d/dollhouse')
      await exportRoomDollhouse(room.id)
    } catch {
      // share sheet dismissed
    } finally {
      setShareBusy(null)
    }
  }

  const clearLocate = () => {
    searchParams.delete('locate')
    setSearchParams(searchParams, { replace: true })
  }

  const handlePlace = async (boxId: string, x: number, y: number) => {
    await containersRepo.setPosition(boxId, x, y)
    setPlacingBoxId(null)
  }
  const handleMove = (boxId: string, x: number, y: number) => {
    void containersRepo.setPosition(boxId, x, y)
  }
  const handleDeleteRoom = async () => {
    await roomsRepo.remove(room.id)
    navigate('/rooms', { replace: true })
  }

  const toggleDecorating = () => {
    setDecorating((d) => !d)
    setSelectedFixtureId(null)
    setPlacingBoxId(null)
    setView3d(false) // building happens on the 2D plan
  }

  const handleAddFixture = async (spec: FixtureSpec) => {
    // Drop near the center with a small offset so stacked drops stay visible.
    const jitter = () => (Math.random() - 0.5) * 0.12
    const created = await fixturesRepo.create({
      roomId: room.id,
      kind: spec.kind,
      name: spec.label,
      x: 0.5 + jitter(),
      y: 0.5 + jitter(),
      w: spec.w,
      h: spec.h,
      rotation: 0,
    })
    setSelectedFixtureId(created.id)
  }

  const handleFixtureChange = (
    id: string,
    changes: Partial<Pick<Fixture, 'x' | 'y' | 'w' | 'h'>>,
  ) => {
    void fixturesRepo.update(id, changes)
  }

  const handleRotateFixture = () => {
    if (!selectedFixture) return
    void fixturesRepo.update(selectedFixture.id, {
      rotation: (selectedFixture.rotation + 90) % 360,
    })
  }

  const handleDeleteFixture = async () => {
    if (!selectedFixture) return
    await fixturesRepo.remove(selectedFixture.id)
    setSelectedFixtureId(null)
  }

  const handleCapturePhoto = async () => {
    setCapturingPhoto(true)
    try {
      const blob = await captureItemPhoto()
      if (blob) {
        await roomsRepo.update(room.id, { referencePhoto: blob })
        setShowReference(true)
      }
    } finally {
      setCapturingPhoto(false)
    }
  }

  const handleRemovePhoto = () => {
    void roomsRepo.update(room.id, { referencePhoto: undefined })
  }

  /** AR room scan (Pro): mark each floor corner in AR → to-scale floor plan. */
  const handleArScan = async () => {
    if (!isPro) return openPaywall('ar-scan')
    setScanning(true)
    setScanMsg(null)
    try {
      const res = await ManticoreARScan.scanRoom()
      // Inset the polygon slightly so walls render inside the canvas; size the
      // canvas at 100 map units per meter so proportions stay true to life.
      const PAD = 0.04
      const SCALE = 100
      const points = res.points.map((p) => ({
        x: PAD + p.x * (1 - 2 * PAD),
        y: PAD + p.y * (1 - 2 * PAD),
      }))
      await roomsRepo.update(room.id, {
        mapWidth: Math.max(200, Math.round((res.widthMeters / (1 - 2 * PAD)) * SCALE)),
        mapHeight: Math.max(200, Math.round((res.depthMeters / (1 - 2 * PAD)) * SCALE)),
        shape: { kind: 'poly', points },
      })
      setScanMsg(
        `Room scanned ✓ ${res.widthMeters.toFixed(1)} m × ${res.depthMeters.toFixed(1)} m`,
      )
    } catch (err) {
      if (!isArCancel(err)) {
        setScanMsg(err instanceof Error ? err.message : 'AR scan failed.')
      }
    } finally {
      setScanning(false)
    }
  }

  const toggle3d = () => {
    if (!isPro) return openPaywall('ar-scan')
    setView3d((v) => !v)
  }

  return (
    <>
      <TopBar
        title={room.name}
        subtitle={
          `${boxes.length} container${boxes.length === 1 ? '' : 's'} · ${placedBoxes.length} mapped` +
          (valuation && (valuation.byRoom[room.id] ?? 0) > 0
            ? ` · ${formatCurrency(valuation.byRoom[room.id])}`
            : '')
        }
        back
        actions={
          <button
            type="button"
            onClick={() => navigate(`/rooms/${room.id}/edit`)}
            aria-label="Edit room"
            className="flex h-10 w-10 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100"
          >
            <EditIcon width={20} height={20} />
          </button>
        }
      />

      <div className="flex flex-col gap-4 p-4">
        <RoomBuildMeter
          fixtureCount={fixtures.length}
          placedCount={placedBoxes.length}
          totalContainers={boxes.length}
        />

        {placingBox && (
          <Card className="flex items-center gap-3 border-brand-200 bg-brand-50 p-3">
            <span className="text-sm text-brand-800">
              Tap the map to place <strong>{placingBox.label}</strong>
            </span>
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto"
              onClick={() => setPlacingBoxId(null)}
            >
              Cancel
            </Button>
          </Card>
        )}

        {locateBox && !placingBox && !decorating && (
          <Card className="flex items-center gap-3 border-emerald-200 bg-emerald-50 p-3">
            <MapPinIcon className="shrink-0 text-emerald-600" width={20} height={20} />
            <span className="text-sm text-emerald-900">
              Locating <strong>{locateBox.label}</strong>
              {locateBox.x != null && locateBox.y != null
                ? `. ${locationHintSentence(locateBox.x, locateBox.y, fixtures, room)}`
                : ' - not placed on the map yet.'}
            </span>
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto"
              onClick={clearLocate}
            >
              Done
            </Button>
          </Card>
        )}

        {view3d && !decorating && !placingBox ? (
          <div className="flex flex-col gap-2">
            <Room3DView
              room={room}
              fixtures={fixtures}
              boxes={boxes}
              onMarkerTap={(boxId) => navigate(`/containers/${boxId}`)}
            />
            <button
              type="button"
              onClick={() => navigate(`/rooms/${room.id}/walk`)}
              className="flex items-center justify-center gap-2 rounded-xl border border-brand-300 bg-gradient-to-r from-brand-50 to-violet-50 px-3 py-2.5 text-sm font-bold text-brand-700 transition-colors hover:bg-brand-100"
            >
              🚶 Walk this room in 3D
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={shareBusy != null}
                onClick={() => void handleShareTour()}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-2 py-2 text-xs font-semibold text-indigo-700"
              >
                {shareBusy === 'tour' ? 'Packing…' : '🌍 Share walkable tour'}
              </button>
              <button
                type="button"
                disabled={shareBusy != null}
                onClick={() => void handleDollhouse()}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-cyan-200 bg-cyan-50 px-2 py-2 text-xs font-semibold text-cyan-700"
              >
                {shareBusy === 'dollhouse' ? 'Building…' : '🖨️ Print dollhouse'}
              </button>
            </div>
          </div>
        ) : (
          <FloorPlanEditor
            room={room}
            boxes={boxes}
            fixtures={fixtures}
            looseItems={looseItems ?? []}
            placingBoxId={placingBoxId}
            highlightBoxId={placingBox || decorating ? null : locateBoxId}
            decorating={decorating}
            selectedFixtureId={selectedFixtureId}
            referencePhotoUrl={referencePhotoUrl ?? null}
            showReference={showReference}
            anchors={room.anchors ?? []}
            placingAnchor={placingAnchorName != null}
            onPlaceAnchor={(x, y) => {
              if (!placingAnchorName) return
              void roomsRepo.update(room.id, {
                anchors: [...(room.anchors ?? []), makeAnchor(placingAnchorName, x, y)],
              })
              setPlacingAnchorName(null)
            }}
            onPlace={handlePlace}
            onMove={handleMove}
            onMarkerTap={(boxId) => navigate(`/containers/${boxId}`)}
            onFixtureSelect={setSelectedFixtureId}
            onFixtureChange={handleFixtureChange}
          />
        )}

        {/* AR scan + 3D map (Pro) */}
        <div className="flex gap-2">
          {arAvailable() && (
            <Button
              variant="secondary"
              className="flex-1"
              disabled={scanning}
              onClick={() => void handleArScan()}
            >
              {scanning ? 'Scanning…' : `📐 AR room scan${isPro ? '' : ' · PRO'}`}
            </Button>
          )}
          <Button
            variant={view3d ? 'primary' : 'secondary'}
            className="flex-1"
            onClick={toggle3d}
          >
            {view3d ? '🗺️ 2D plan' : `🧊 3D map${isPro ? '' : ' · PRO'}`}
          </Button>
        </div>
        {scanMsg && (
          <p className="px-1 text-center text-xs font-medium text-emerald-700">
            {scanMsg}
          </p>
        )}

        <Button
          variant={decorating ? 'primary' : 'secondary'}
          block
          leftIcon={<SparkIcon width={18} height={18} />}
          onClick={toggleDecorating}
        >
          {decorating ? 'Done building' : 'Build mode — add furniture'}
        </Button>

        {decorating && (
          <>
            {selectedFixture && (
              <Card className="flex flex-col gap-3 border-brand-200 p-3.5">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-muted text-2xl">
                    {fixtureSpec(selectedFixture.kind).emoji}
                  </span>
                  <TextField
                    label="Name"
                    value={selectedFixture.name}
                    onChange={(e) =>
                      void fixturesRepo.update(selectedFixture.id, {
                        name: e.target.value,
                      })
                    }
                  />
                </div>
                <p className="text-xs text-slate-400">
                  Name it what you'd call it out loud — "red toolbox", "TV" — so
                  hints read like "by the {fixtureSpec(selectedFixture.kind).label.toLowerCase()}".
                </p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<RotateIcon width={16} height={16} />}
                    onClick={handleRotateFixture}
                  >
                    Rotate
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-red-600"
                    leftIcon={<TrashIcon width={16} height={16} />}
                    onClick={handleDeleteFixture}
                  >
                    Remove
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="ml-auto"
                    onClick={() => setSelectedFixtureId(null)}
                  >
                    Deselect
                  </Button>
                </div>

                {/* Furniture 3D scan (Pro): real mesh in the walkthrough. */}
                {selectedFixture.model3dTaskId ? (
                  <p className="rounded-xl bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-700">
                    ✨ Building this furniture's 3D model… it lands in the
                    walkthrough automatically (1–5 min).
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (!isPro) return openPaywall('item-3d')
                      setFixtureScanMsg(null)
                      setScanFixtureId(selectedFixture.id)
                    }}
                    className="flex items-center justify-center gap-2 rounded-xl border border-violet-300 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-700"
                  >
                    🧊 {selectedFixture.model3d ? 'Rescan in 3D' : '3D scan this furniture'}
                    {selectedFixture.model3d && (
                      <span className="text-emerald-600">· ✓ has model</span>
                    )}
                  </button>
                )}
                {fixtureScanMsg && (
                  <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">
                    {fixtureScanMsg}
                  </p>
                )}

                {/* 3D model look — AI scans often come out dark or mis-sized. */}
                {selectedFixture.model3d && (
                  <div className="flex flex-col gap-2 rounded-xl bg-surface-muted p-3">
                    <p className="text-xs font-bold text-slate-600">🎛️ 3D model look</p>
                    {(
                      [
                        ['model3dScale', 'Size', 0.4, 2.5, selectedFixture.model3dScale ?? 1],
                        ['model3dBright', 'Brightness', 0.4, 2.2, selectedFixture.model3dBright ?? 1],
                        ['model3dContrast', 'Contrast', 0.5, 2, selectedFixture.model3dContrast ?? 1],
                      ] as const
                    ).map(([field, label, min, max, value]) => (
                      <label key={field} className="flex items-center gap-2 text-[11px] font-semibold text-slate-500">
                        <span className="w-16">{label}</span>
                        <input
                          type="range"
                          min={min}
                          max={max}
                          step={0.05}
                          value={value}
                          onChange={(e) =>
                            void fixturesRepo.update(selectedFixture.id, {
                              [field]: Number(e.target.value),
                            })
                          }
                          className="flex-1 accent-violet-500"
                        />
                        <span className="w-9 text-right tabular-nums">
                          {Math.round(value * 100)}%
                        </span>
                      </label>
                    ))}
                    <p className="text-[10px] text-slate-400">
                      Applies in the walkthrough & dollhouse. Size also follows the
                      footprint you drag on the map.
                    </p>
                  </div>
                )}

                {/* Decor skin — swap the rendered model for a gacha pull. */}
                {(decorSkins ?? []).some(
                  (d) => d.skinFor === '*' || d.skinFor === selectedFixture.kind,
                ) && (
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-semibold text-slate-600">
                      🎨 Decor skin
                    </label>
                    <select
                      value={selectedFixture.skinDecorId ?? ''}
                      onChange={(e) =>
                        void fixturesRepo.update(selectedFixture.id, {
                          skinDecorId: e.target.value || undefined,
                        })
                      }
                      className="rounded-xl border border-border bg-white px-3 py-2 text-sm"
                    >
                      <option value="">No skin (default look)</option>
                      {(decorSkins ?? [])
                        .filter(
                          (d) => d.skinFor === '*' || d.skinFor === selectedFixture.kind,
                        )
                        .map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name} ({d.rarity})
                          </option>
                        ))}
                    </select>
                    <p className="text-[11px] text-slate-400">
                      Skins come from 🎴 Decor Packs and show in the 3D walkthrough.
                    </p>
                  </div>
                )}

                {/* Stairs / doors can lead to another room. */}
                {(selectedFixture.kind === 'stairs' || selectedFixture.kind === 'door') && (
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-semibold text-slate-600">
                      {selectedFixture.kind === 'stairs' ? '🪜 Stairs lead to…' : '🚪 Door leads to…'}
                    </label>
                    <select
                      value={selectedFixture.linkRoomId ?? ''}
                      onChange={(e) =>
                        void fixturesRepo.update(selectedFixture.id, {
                          linkRoomId: e.target.value || undefined,
                        })
                      }
                      className="rounded-xl border border-border bg-white px-3 py-2 text-sm"
                    >
                      <option value="">Not linked</option>
                      {(allRooms ?? [])
                        .filter((r) => r.id !== room.id)
                        .map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                    </select>
                    <p className="text-[11px] text-slate-400">
                      Linked stairs become portals in the 3D walkthrough — tap
                      them to travel between floors.
                    </p>
                  </div>
                )}
              </Card>
            )}
            <FixturePalette onAdd={(spec) => void handleAddFixture(spec)} />

            {/* Floor material */}
            <Card className="flex flex-col gap-2 p-3.5">
              <p className="text-sm font-semibold text-slate-800">Flooring</p>
              <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
                {FLOOR_STYLES.map((style) => {
                  const active = (room.floorStyle ?? 'plain') === style.id
                  return (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() =>
                        void roomsRepo.update(room.id, { floorStyle: style.id })
                      }
                      className={cn(
                        'flex w-16 shrink-0 flex-col items-center gap-1 rounded-xl border p-2 transition active:scale-95',
                        active
                          ? 'border-brand-500 bg-brand-50'
                          : 'border-border bg-white',
                      )}
                    >
                      <span
                        className="h-6 w-10 rounded-md border border-black/10"
                        style={{ backgroundColor: style.base }}
                      />
                      <span className="text-[10px] font-medium text-slate-600">
                        {style.label}
                      </span>
                    </button>
                  )
                })}
              </div>
            </Card>

            {/* Photo assist (AR-style reference underlay) */}
            <Card className="flex flex-col gap-2.5 p-3.5">
              <p className="text-sm font-semibold text-slate-800">
                📷 Photo assist
              </p>
              <p className="text-xs text-slate-500">
                Snap a photo of the real room and trace over it — the photo
                shows through the map while you build.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={capturingPhoto}
                  onClick={() => void handleCapturePhoto()}
                >
                  {capturingPhoto
                    ? 'Opening camera…'
                    : room.referencePhoto
                      ? 'Retake photo'
                      : 'Take room photo'}
                </Button>
                {room.referencePhoto && (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setShowReference((v) => !v)}
                    >
                      {showReference ? 'Hide overlay' : 'Show overlay'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-red-600"
                      onClick={handleRemovePhoto}
                    >
                      Remove
                    </Button>
                  </>
                )}
              </div>
            </Card>
          </>
        )}

        {!decorating && (
          <p className="px-1 text-xs text-slate-400">
            Tip: drag a marker to reposition it, or tap to open the container.
            Use Build mode to furnish the room like the real thing.
          </p>
        )}

        {!decorating && (
          <AnchorsSection
            room={room}
            placingName={placingAnchorName}
            onStartPlacing={(name) => {
              setView3d(false)
              setPlacingAnchorName(name)
            }}
            onCancelPlacing={() => setPlacingAnchorName(null)}
          />
        )}

        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold tracking-wide text-slate-500 uppercase">
            Containers in this room
          </h2>
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<PlusIcon width={16} height={16} />}
            onClick={() => navigate(`/containers/new?roomId=${room.id}`)}
          >
            Add container
          </Button>
        </div>

        {boxes.length === 0 ? (
          <Card className="p-5 text-center text-sm text-slate-500">
            No containers here yet. Add one, then place it on the map.
          </Card>
        ) : (
          <div className="flex flex-col gap-2">
            {unplacedBoxes.length > 0 && (
              <p className="text-xs font-medium text-amber-600">
                {unplacedBoxes.length} container
                {unplacedBoxes.length === 1 ? '' : 's'} not yet placed
              </p>
            )}
            {boxes.map((box) => {
              const isPlaced = box.x != null && box.y != null
              return (
                <Card key={box.id} className="flex items-center gap-3 p-3.5">
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white"
                    style={{ backgroundColor: box.color }}
                  >
                    <BoxIcon width={18} height={18} />
                  </span>
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left"
                    onClick={() => navigate(`/containers/${box.id}`)}
                  >
                    <p className="truncate font-medium text-slate-900">
                      {box.label}
                    </p>
                    <p className="font-mono text-xs text-slate-400">{box.code}</p>
                  </button>
                  {isPlaced ? (
                    <Badge tone="success">Mapped</Badge>
                  ) : (
                    <Button
                      size="sm"
                      onClick={() => setPlacingBoxId(box.id)}
                    >
                      Place
                    </Button>
                  )}
                </Card>
              )
            })}
          </div>
        )}

        <Button
          variant="ghost"
          className="mt-2 text-red-600"
          leftIcon={<TrashIcon width={18} height={18} />}
          onClick={() => setConfirmDelete(true)}
        >
          Delete room
        </Button>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete room?"
        message="The room will be removed. Containers in it will be kept but unassigned."
        confirmLabel="Delete"
        destructive
        onConfirm={handleDeleteRoom}
        onCancel={() => setConfirmDelete(false)}
      />

      {/* Furniture 3D scan: orbit capture → AI mesh task on the fixture. */}
      <SpinCaptureModal
        open={scanFixtureId != null}
        subject="furniture"
        onClose={() => setScanFixtureId(null)}
        onComplete={async (frames, icon) => {
          const fixtureId = scanFixtureId
          if (!fixtureId) return
          try {
            const taskId = await createMesh3DTask(frames)
            await fixturesRepo.update(fixtureId, {
              model3dTaskId: taskId,
              // Cutout from the first frame: the fixture's face on 2D/3D maps.
              icon: icon ?? undefined,
            })
          } catch (err) {
            setFixtureScanMsg(
              err instanceof Mesh3DError
                ? err.message
                : 'Could not start the 3D build. Set up a provider on any container first (⚙️ 3D provider settings).',
            )
          }
        }}
      />
    </>
  )
}
