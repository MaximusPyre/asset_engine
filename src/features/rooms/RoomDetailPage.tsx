import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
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
import { RoomBuildMeter } from './RoomBuildMeter'
import { formatCurrency } from '@/lib/format'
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

        <FloorPlanEditor
          room={room}
          boxes={boxes}
          fixtures={fixtures}
          placingBoxId={placingBoxId}
          highlightBoxId={placingBox || decorating ? null : locateBoxId}
          decorating={decorating}
          selectedFixtureId={selectedFixtureId}
          onPlace={handlePlace}
          onMove={handleMove}
          onMarkerTap={(boxId) => navigate(`/containers/${boxId}`)}
          onFixtureSelect={setSelectedFixtureId}
          onFixtureChange={handleFixtureChange}
        />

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
              </Card>
            )}
            <FixturePalette onAdd={(spec) => void handleAddFixture(spec)} />
          </>
        )}

        {!decorating && (
          <p className="px-1 text-xs text-slate-400">
            Tip: drag a marker to reposition it, or tap to open the container.
            Use Build mode to furnish the room like the real thing.
          </p>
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
    </>
  )
}
