import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { db } from '@/db/database'
import { buildingsRepo, roomsRepo } from '@/db/repositories'
import { floorLabel } from './floors'
import type { Rect } from '@/types'
import { TopBar } from '@/components/layout/TopBar'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Modal } from '@/components/ui/Modal'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { PageLoader } from '@/components/ui/Spinner'
import {
  ChevronRightIcon,
  EditIcon,
  PlusIcon,
  RoomsIcon,
  TrashIcon,
} from '@/components/ui/Icon'
import { usePro } from '@/features/pro/ProContext'
import { useCapacity } from '@/features/pro/useCapacity'
import { containerEmoji, containerTypeLabel } from '@/features/containers/containerTypes'
import { BuildingMap } from './BuildingMap'
import { autoTileRect } from './layout'

export function BuildingDetailPage() {
  const { buildingId } = useParams()
  const navigate = useNavigate()
  const { openPaywall } = usePro()
  const { atLimit } = useCapacity()
  const [addOpen, setAddOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [shareBusy, setShareBusy] = useState<'tour' | 'dollhouse' | null>(null)

  const building = useLiveQuery(
    () => (buildingId ? buildingsRepo.get(buildingId) : undefined),
    [buildingId],
  )
  const rooms = useLiveQuery(
    () => (buildingId ? roomsRepo.listByBuilding(buildingId) : []),
    [buildingId],
  )
  const allRooms = useLiveQuery(() => db.rooms.toArray())
  const boxes = useLiveQuery(() => db.boxes.toArray())
  const fixtures = useLiveQuery(() => db.fixtures.toArray())

  if (building === undefined || rooms === undefined) return <PageLoader />
  if (!building) {
    return (
      <>
        <TopBar title="Building" back />
        <p className="p-6 text-center text-slate-500">Building not found.</p>
      </>
    )
  }

  const sortedRooms = [...rooms].sort((a, b) => a.name.localeCompare(b.name))
  const unassigned = (allRooms ?? []).filter((r) => !r.buildingId)

  const handleMoveRoom = (roomId: string, rect: Rect) => {
    roomsRepo.setBuildingRect(roomId, rect)
  }

  const handleShareTour = async () => {
    setShareBusy('tour')
    try {
      const { buildBuildingTour, shareTourFile } = await import('@/features/tours/tour')
      await shareTourFile(await buildBuildingTour(building.id))
    } catch {
      // empty building or share sheet dismissed
    } finally {
      setShareBusy(null)
    }
  }

  const handleDollhouse = async () => {
    setShareBusy('dollhouse')
    try {
      // Dynamic import keeps three.js out of the main bundle.
      const { exportBuildingDollhouse } = await import('@/features/print3d/dollhouse')
      await exportBuildingDollhouse(building.id)
    } catch {
      // empty building or share sheet dismissed
    } finally {
      setShareBusy(null)
    }
  }

  const attach = async (roomId: string) => {
    await roomsRepo.assignBuilding(roomId, building.id, autoTileRect(rooms.length))
    setAddOpen(false)
  }

  const handleDelete = async () => {
    await buildingsRepo.remove(building.id)
    navigate('/buildings', { replace: true })
  }

  const boxCount = boxes?.filter(
    (b) => b.roomId && rooms.some((r) => r.id === b.roomId),
  ).length

  // Containers parked directly at the building (e.g. a vehicle at a factory).
  const directContainers = (boxes ?? []).filter(
    (b) => b.parentType === 'building' && b.parentId === building.id,
  )

  return (
    <>
      <TopBar
        title={building.name}
        subtitle={`${rooms.length} room${rooms.length === 1 ? '' : 's'}${
          boxCount ? ` · ${boxCount} container${boxCount === 1 ? '' : 's'}` : ''
        }`}
        back
        actions={
          <button
            type="button"
            aria-label="Edit building"
            onClick={() => navigate(`/buildings/${building.id}/edit`)}
            className="flex h-10 w-10 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100 active:bg-slate-200"
          >
            <EditIcon />
          </button>
        }
      />

      <div className="flex flex-col gap-5 p-4">
        {(building.address || building.latitude != null) && (
          <Card className="flex flex-col gap-1 p-4">
            <p className="text-xs font-semibold tracking-wide text-slate-400 uppercase">
              Address
            </p>
            {building.address && (
              <p className="text-sm text-slate-700">{building.address}</p>
            )}
            {building.latitude != null && building.longitude != null && (
              <p className="text-xs text-slate-400">
                GPS arrival · {building.arrivalRadiusMeters ?? 100} m radius
              </p>
            )}
            {building.locationNotes && (
              <p className="mt-1 text-sm text-slate-500">{building.locationNotes}</p>
            )}
          </Card>
        )}

        {rooms.length === 0 ? (
          <Card className="flex flex-col items-center gap-3 p-6 text-center">
            <RoomsIcon className="text-slate-300" width={32} height={32} />
            <p className="text-sm text-slate-500">
              No rooms here yet. Add rooms to lay out this building.
            </p>
          </Card>
        ) : (
          <>
            <BuildingMap
              building={building}
              rooms={rooms}
              boxes={boxes ?? []}
              fixtures={fixtures ?? []}
              onMoveRoom={handleMoveRoom}
              onTapRoom={(id) => navigate(`/rooms/${id}`)}
              onTapBox={(id) => navigate(`/containers/${id}`)}
            />
            <p className="-mt-2 text-center text-xs text-slate-400">
              Drag rooms to arrange them · drag a corner to resize · tap a room or
              box to open it
            </p>
          </>
        )}

        {rooms.length > 0 && (
          <button
            type="button"
            onClick={() => navigate(`/buildings/${building.id}/world`)}
            className="flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-500 to-sky-500 px-4 py-3.5 text-sm font-extrabold text-white shadow-lg active:opacity-90"
          >
            🏝️ Enter Manticore World
            <span className="rounded-full bg-white/25 px-2 py-0.5 text-[10px] font-bold">
              walk your whole place
            </span>
          </button>
        )}

        {rooms.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={shareBusy != null}
              onClick={() => void handleShareTour()}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-2 py-2.5 text-xs font-semibold text-indigo-700"
            >
              {shareBusy === 'tour' ? 'Packing…' : '🌍 Share building tour'}
            </button>
            <button
              type="button"
              disabled={shareBusy != null}
              onClick={() => void handleDollhouse()}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-cyan-200 bg-cyan-50 px-2 py-2.5 text-xs font-semibold text-cyan-700"
            >
              {shareBusy === 'dollhouse' ? 'Building…' : '🖨️ Print dollhouse'}
            </button>
          </div>
        )}

        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold tracking-wide text-slate-500 uppercase">
            Rooms
          </h2>
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<PlusIcon width={16} height={16} />}
            onClick={() => setAddOpen(true)}
          >
            Add room
          </Button>
        </div>

        {/* Rooms grouped by floor, top floor first. */}
        {[...new Set(sortedRooms.map((r) => r.floor ?? 0))]
          .sort((a, b) => b - a)
          .map((floor) => (
            <section key={floor} className="flex flex-col gap-2">
              {sortedRooms.some((r) => (r.floor ?? 0) !== 0) && (
                <h3 className="text-xs font-bold tracking-wide text-slate-400 uppercase">
                  {floor < 0 ? '⬇' : floor > 0 ? '⬆' : '🏠'} {floorLabel(floor)}
                </h3>
              )}
              {sortedRooms
                .filter((r) => (r.floor ?? 0) === floor)
                .map((room) => (
                  <Link key={room.id} to={`/rooms/${room.id}`}>
                    <Card className="flex items-center gap-4 p-4 transition-colors active:bg-surface-muted">
                      <span
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
                        style={{ backgroundColor: room.color }}
                      >
                        <RoomsIcon width={20} height={20} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-slate-900">{room.name}</p>
                        <p className="truncate text-sm text-slate-500">
                          {(() => {
                            const n = boxes?.filter((b) => b.roomId === room.id).length ?? 0
                            return `${n} container${n === 1 ? '' : 's'}`
                          })()}
                        </p>
                      </div>
                      <ChevronRightIcon className="shrink-0 text-slate-300" />
                    </Card>
                  </Link>
                ))}
            </section>
          ))}

        {directContainers.length > 0 && (
          <section className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold tracking-wide text-slate-500 uppercase">
              Containers here ({directContainers.length})
            </h2>
            {directContainers.map((container) => (
              <Link key={container.id} to={`/containers/${container.id}`}>
                <Card className="flex items-center gap-4 p-4 transition-colors active:bg-surface-muted">
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xl"
                    style={{ backgroundColor: `${container.color}1a` }}
                  >
                    {containerEmoji(container.containerType)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-slate-900">{container.label}</p>
                    <p className="truncate text-sm text-slate-500">
                      {containerTypeLabel(container.containerType)}
                      {container.isMobile ? ' · Mobile' : ''}
                    </p>
                  </div>
                  <ChevronRightIcon className="shrink-0 text-slate-300" />
                </Card>
              </Link>
            ))}
          </section>
        )}

        <Button
          variant="ghost"
          className="text-red-600"
          leftIcon={<TrashIcon width={18} height={18} />}
          onClick={() => setConfirmDelete(true)}
        >
          Delete building
        </Button>
      </div>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add room">
        <div className="flex flex-col gap-3">
          <Button
            block
            leftIcon={<PlusIcon width={18} height={18} />}
            onClick={() => {
              if (atLimit('rooms')) {
                setAddOpen(false)
                openPaywall('capacity')
              } else {
                navigate(`/rooms/new?building=${building.id}`)
              }
            }}
          >
            Create new room
          </Button>
          {unassigned.length > 0 && (
            <>
              <p className="pt-1 text-xs font-semibold tracking-wide text-slate-400 uppercase">
                Attach existing room
              </p>
              {unassigned.map((room) => (
                <button
                  key={room.id}
                  type="button"
                  onClick={() => attach(room.id)}
                  className="flex items-center gap-3 rounded-xl border border-border bg-white p-3 text-left active:bg-surface-muted"
                >
                  <span
                    className="h-8 w-8 shrink-0 rounded-lg"
                    style={{ backgroundColor: room.color }}
                  />
                  <span className="flex-1 truncate font-medium text-slate-800">
                    {room.name}
                  </span>
                  <PlusIcon width={18} height={18} className="text-slate-400" />
                </button>
              ))}
            </>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete building?"
        message="The building will be removed. Its rooms and containers are kept and simply detached from the building."
        confirmLabel="Delete building"
        destructive
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  )
}
