import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { db } from '@/db/database'
import { containersRepo, roomsRepo } from '@/db/repositories'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { PageLoader } from '@/components/ui/Spinner'
import { EmptyState } from '@/components/ui/EmptyState'
import {
  BoxIcon,
  CheckIcon,
  ChevronRightIcon,
  EditIcon,
  MapPinIcon,
  MoveIcon,
  PlusIcon,
  QrIcon,
  ScanIcon,
  TagIcon,
  TrashIcon,
} from '@/components/ui/Icon'
import { formatDate, formatDateTime } from '@/lib/format'
import { positionHint } from '@/lib/location'
import { cn } from '@/lib/cn'
import { useObjectUrl } from '@/lib/useObjectUrl'
import { ItemsSection } from '@/features/items/ItemsSection'
import { TagsSection } from '@/features/tags/TagsSection'
import { usePro } from '@/features/pro/ProContext'
import { SpinCaptureModal } from '@/features/scan3d/SpinCaptureModal'
import { SpinViewer } from '@/features/scan3d/SpinViewer'
import { AiModelPanel } from '@/features/scan3d/AiModelPanel'
import { Model3DViewer } from '@/features/scan3d/Model3DViewer'
import { movementSourceLabel } from '@/features/location/arrivalTracker'
import { ContainerIdentitySection } from './ContainerIdentitySection'
import { NewContainerGuideModal } from './NewContainerGuideModal'
import { MoveContainerModal } from './MoveContainerModal'
import { containerEmoji, containerTypeLabel } from './containerTypes'
import { useCarrying } from './carrying'
import {
  buildLocationMaps,
  resolveContainerChain,
  type PathNode,
} from './location'

export function ContainerDetailPage() {
  const { containerId } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const autoAddItem = searchParams.get('add') === '1'
  const isNew = searchParams.get('new') === '1'
  const editItemId = searchParams.get('item') ?? undefined
  const navigate = useNavigate()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [moveOpen, setMoveOpen] = useState(false)
  const [newGuideOpen, setNewGuideOpen] = useState(isNew)
  const [addItemSignal, setAddItemSignal] = useState<number>(0)
  const [scan3dOpen, setScan3dOpen] = useState(false)
  const { isCarrying, toggleCarrying } = useCarrying()
  const { isPro, openPaywall } = usePro()

  const container = useLiveQuery(
    () => (containerId ? containersRepo.get(containerId) : undefined),
    [containerId],
  )
  const room = useLiveQuery(
    () => (container?.roomId ? roomsRepo.get(container.roomId) : undefined),
    [container?.roomId],
  )
  const children = useLiveQuery(
    () => (containerId ? containersRepo.children(containerId) : []),
    [containerId],
  )
  const allContainers = useLiveQuery(() => db.boxes.toArray(), [])
  const rooms = useLiveQuery(() => db.rooms.toArray(), [])
  const buildings = useLiveQuery(() => db.buildings.toArray(), [])

  if (container === undefined) {
    return (
      <>
        <TopBar title="Container" back />
        <PageLoader />
      </>
    )
  }

  if (container === null) {
    return (
      <>
        <TopBar title="Container" back />
        <EmptyState
          icon={<BoxIcon />}
          title="Container not found"
          description="This container may have been deleted."
          action={<Button onClick={() => navigate('/containers')}>Back to containers</Button>}
        />
      </>
    )
  }

  const handleDelete = async () => {
    await containersRepo.remove(container.id)
    navigate('/containers', { replace: true })
  }

  const maps =
    allContainers && rooms && buildings
      ? buildLocationMaps(allContainers, rooms, buildings)
      : null
  const chain = maps ? resolveContainerChain(container.id, maps) : []

  const goToNode = (node: PathNode) => {
    if (node.type === 'building') navigate(`/buildings/${node.id}`)
    else if (node.type === 'room') navigate(`/rooms/${node.id}`)
    else navigate(`/containers/${node.id}`)
  }

  const closeNewGuide = () => {
    setNewGuideOpen(false)
    if (isNew) {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          next.delete('new')
          return next
        },
        { replace: true },
      )
    }
  }

  const openAddItem = () => setAddItemSignal(Date.now())

  const handleLocateOrPlace = () => {
    if (!room) return
    if (container.x != null && container.y != null) {
      navigate(`/rooms/${room.id}?locate=${container.id}`)
      return
    }
    navigate(`/rooms/${room.id}`)
  }

  return (
    <>
      <TopBar
        title={container.label}
        subtitle={container.code}
        back
        actions={
          <button
            type="button"
            onClick={() => navigate(`/containers/${container.id}/edit`)}
            aria-label="Edit container"
            className="flex h-10 w-10 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100"
          >
            <EditIcon width={20} height={20} />
          </button>
        }
      />

      <div className="flex flex-col gap-3 p-4 pb-6">
        <Card className="flex flex-col gap-3 p-4">
          {container.model3d && (
            <Model3DViewer
              glb={container.model3d}
              onUseAsPhoto={async (blob) => {
                await containersRepo.update(container.id, {
                  photo: blob,
                  modelIcon: blob,
                })
              }}
            />
          )}
          <div className="flex items-center gap-4">
            <ContainerAvatar
              photo={container.photo}
              icon={container.modelIcon}
              emoji={containerEmoji(container.containerType)}
              color={container.color}
              label={container.label}
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge>{containerTypeLabel(container.containerType)}</Badge>
                {container.isMobile && <Badge tone="brand">Mobile</Badge>}
                {container.isMobile && isCarrying(container.id) && (
                  <Badge tone="success">With you</Badge>
                )}
              </div>
              {container.description ? (
                <p className="mt-1 text-sm text-slate-600">{container.description}</p>
              ) : (
                <p className="mt-1 text-sm text-slate-400">No description</p>
              )}
              <p className="mt-1 text-xs text-slate-400">
                Added {formatDate(container.createdAt)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<PlusIcon width={16} height={16} />}
              onClick={openAddItem}
            >
              Add item
            </Button>
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<MoveIcon width={16} height={16} />}
              onClick={() => setMoveOpen(true)}
            >
              Move
            </Button>
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<MapPinIcon width={16} height={16} />}
              onClick={handleLocateOrPlace}
              disabled={!room}
            >
              {room
                ? container.x != null && container.y != null
                  ? 'Locate'
                  : 'Place'
                : 'No room'}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<QrIcon width={16} height={16} />}
              onClick={() => navigate('/scan')}
            >
              Scan
            </Button>
            <Button
              size="sm"
              variant="secondary"
              className="col-span-2 sm:col-span-4"
              onClick={() => navigate(`/locate/${container.id}`)}
            >
              🧭 Guide me to it{isPro ? '' : ' · PRO'}
            </Button>
          </div>

          {container.spinFrames && container.spinFrames.length > 0 ? (
            <div className="flex flex-col gap-2">
              {/* The AI mesh replaces the photo-spin viewer once it exists. */}
              {!container.model3d && !container.model3dTaskId && (
                <SpinViewer frames={container.spinFrames} />
              )}
              <AiModelPanel container={container} hideViewer={Boolean(container.model3d)} />
              <button
                type="button"
                onClick={() =>
                  isPro ? setScan3dOpen(true) : openPaywall('item-3d')
                }
                className="self-end text-xs font-semibold text-brand-600"
              >
                🔄 Rescan in 3D
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() =>
                isPro ? setScan3dOpen(true) : openPaywall('item-3d')
              }
              className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-violet-300 bg-violet-50 px-3 py-2 text-sm font-semibold text-violet-700 transition-colors hover:bg-violet-100"
            >
              🧊 3D scan this container
              <span className="rounded-full bg-violet-600 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white">
                Pro
              </span>
            </button>
          )}

          {container.isMobile && (
            <button
              type="button"
              onClick={() => toggleCarrying(container.id)}
              className={cn(
                'flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold transition-colors',
                isCarrying(container.id)
                  ? 'border-emerald-500 bg-emerald-500 text-white'
                  : 'border-border bg-white text-slate-700 active:bg-surface-muted',
              )}
            >
              {isCarrying(container.id) ? (
                <>
                  <CheckIcon width={16} height={16} />
                  With me now
                </>
              ) : (
                <>Mark as with me</>
              )}
            </button>
          )}
        </Card>

        {/* Location: breadcrumb + move */}
        <Card className="flex flex-col gap-3 p-4">
          <div className="flex items-start gap-3">
            <MapPinIcon className="mt-0.5 shrink-0 text-brand-600" />
            <div className="min-w-0 flex-1">
              <p className="text-xs text-slate-500">Location</p>
              {chain.length === 0 ? (
                <p className="font-medium text-slate-400">No location set</p>
              ) : (
                <div className="mt-0.5 flex flex-wrap items-center gap-x-1 gap-y-0.5">
                  {chain.map((node, i) => (
                    <span key={`${node.type}:${node.id}`} className="flex items-center gap-1">
                      {i > 0 && <span className="text-slate-300">→</span>}
                      <button
                        type="button"
                        onClick={() => goToNode(node)}
                        className="font-medium text-slate-800 underline-offset-2 active:underline"
                      >
                        {node.name}
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {room && container.x != null && container.y != null && (
                <p className="mt-0.5 text-sm text-slate-500">
                  {positionHint(container.x, container.y)}
                </p>
              )}
              {container.lastMovedAt && (
                <p className="mt-2 text-xs text-slate-400">
                  Last moved {formatDateTime(container.lastMovedAt)}
                  {container.movementSource
                    ? ` · ${movementSourceLabel(container.movementSource)}`
                    : ''}
                </p>
              )}
            </div>
            {room ? (
              container.x != null && container.y != null ? (
                <Badge tone="success">Mapped</Badge>
              ) : (
                <Badge tone="warning">Not placed</Badge>
              )
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<MoveIcon width={18} height={18} />}
              onClick={() => setMoveOpen(true)}
            >
              Move
            </Button>
            {room &&
              (container.x != null && container.y != null ? (
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<MapPinIcon width={18} height={18} />}
                  onClick={() => navigate(`/rooms/${room.id}?locate=${container.id}`)}
                >
                  Locate
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => navigate(`/rooms/${room.id}`)}
                >
                  Place on map
                </Button>
              ))}
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<ScanIcon width={16} height={16} />}
              onClick={() => navigate('/scan')}
            >
              Scan open
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<TagIcon width={16} height={16} />}
              onClick={() => navigate('/store')}
            >
              Tags
            </Button>
          </div>
        </Card>

        {/* Contained containers */}
        {children && children.length > 0 && (
          <section className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold tracking-wide text-slate-500 uppercase">
              Contained containers ({children.length})
            </h2>
            {children.map((child) => (
              <Link key={child.id} to={`/containers/${child.id}`}>
                <Card className="flex items-center gap-4 p-4 transition-colors active:bg-surface-muted">
                  <span
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-xl"
                    style={{ backgroundColor: `${child.color}1a` }}
                  >
                    {containerEmoji(child.containerType)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-slate-900">{child.label}</p>
                    <p className="truncate text-sm text-slate-500">
                      {containerTypeLabel(child.containerType)}
                      {child.isMobile ? ' · Mobile' : ''}
                    </p>
                  </div>
                  <ChevronRightIcon className="shrink-0 text-slate-300" />
                </Card>
              </Link>
            ))}
          </section>
        )}

        <ItemsSection
          boxId={container.id}
          autoAddItem={autoAddItem || addItemSignal}
          editItemId={editItemId}
        />

        <TagsSection containerId={container.id} />

        <ContainerIdentitySection
          containerId={container.id}
          code={container.code}
          label={container.label}
          roomName={room?.name}
        />

        <Button
          variant="ghost"
          className="text-red-600"
          leftIcon={<TrashIcon width={18} height={18} />}
          onClick={() => setConfirmDelete(true)}
        >
          Delete container
        </Button>
      </div>

      <NewContainerGuideModal
        open={newGuideOpen}
        code={container.code}
        label={container.label}
        onClose={closeNewGuide}
      />

      <SpinCaptureModal
        open={scan3dOpen}
        onClose={() => setScan3dOpen(false)}
        onComplete={async (frames, icon) => {
          await containersRepo.update(container.id, {
            spinFrames: frames,
            modelIcon: icon ?? undefined,
            ...(icon && !container.photo ? { photo: icon } : {}),
          })
        }}
      />

      <MoveContainerModal
        container={container}
        open={moveOpen}
        onClose={() => setMoveOpen(false)}
      />

      <ConfirmDialog
        open={confirmDelete}
        title="Delete container?"
        message="This container and its items will be permanently removed. Any containers nested inside it are kept and moved up to its current location."
        confirmLabel="Delete"
        destructive
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  )
}

function ContainerAvatar({
  photo,
  icon,
  emoji,
  color,
  label,
}: {
  photo?: Blob
  /** 3D-scan cutout (PNG with transparency) — wins over the plain photo. */
  icon?: Blob
  emoji: string
  color: string
  label: string
}) {
  const photoUrl = useObjectUrl(photo)
  const iconUrl = useObjectUrl(icon)
  return (
    <span
      className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl text-2xl"
      style={{ backgroundColor: `${color}1a` }}
    >
      {iconUrl ? (
        <img src={iconUrl} alt={label} className="h-full w-full object-contain p-0.5" />
      ) : photoUrl ? (
        <img src={photoUrl} alt={label} className="h-full w-full object-cover" />
      ) : (
        emoji
      )}
    </span>
  )
}
