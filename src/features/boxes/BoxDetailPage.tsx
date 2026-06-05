import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { boxesRepo, roomsRepo } from '@/db/repositories'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { PageLoader } from '@/components/ui/Spinner'
import { EmptyState } from '@/components/ui/EmptyState'
import {
  BoxIcon,
  EditIcon,
  MapPinIcon,
  TrashIcon,
} from '@/components/ui/Icon'
import { formatDate } from '@/lib/format'
import { positionHint } from '@/lib/location'
import { ItemsSection } from '@/features/items/ItemsSection'
import { BoxQrCard } from './BoxQrCard'

export function BoxDetailPage() {
  const { boxId } = useParams()
  const navigate = useNavigate()
  const [confirmDelete, setConfirmDelete] = useState(false)

  const box = useLiveQuery(
    () => (boxId ? boxesRepo.get(boxId) : undefined),
    [boxId],
  )
  const room = useLiveQuery(
    () => (box?.roomId ? roomsRepo.get(box.roomId) : undefined),
    [box?.roomId],
  )

  if (box === undefined) {
    return (
      <>
        <TopBar title="Box" back />
        <PageLoader />
      </>
    )
  }

  if (box === null) {
    return (
      <>
        <TopBar title="Box" back />
        <EmptyState
          icon={<BoxIcon />}
          title="Box not found"
          description="This box may have been deleted."
          action={<Button onClick={() => navigate('/boxes')}>Back to boxes</Button>}
        />
      </>
    )
  }

  const handleDelete = async () => {
    await boxesRepo.remove(box.id)
    navigate('/boxes', { replace: true })
  }

  return (
    <>
      <TopBar
        title={box.label}
        subtitle={box.code}
        back
        actions={
          <button
            type="button"
            onClick={() => navigate(`/boxes/${box.id}/edit`)}
            aria-label="Edit box"
            className="flex h-10 w-10 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100"
          >
            <EditIcon width={20} height={20} />
          </button>
        }
      />

      <div className="flex flex-col gap-5 p-4">
        <Card className="flex items-center gap-4 p-4">
          <span
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-white"
            style={{ backgroundColor: box.color }}
          >
            <BoxIcon width={24} height={24} />
          </span>
          <div className="min-w-0 flex-1">
            {box.description ? (
              <p className="text-sm text-slate-600">{box.description}</p>
            ) : (
              <p className="text-sm text-slate-400">No description</p>
            )}
            <p className="mt-1 text-xs text-slate-400">
              Added {formatDate(box.createdAt)}
            </p>
          </div>
        </Card>

        {room ? (
          <Card className="flex flex-col gap-3 p-4">
            <Link
              to={`/rooms/${room.id}`}
              className="flex items-center gap-3 active:opacity-70"
            >
              <MapPinIcon className="text-brand-600" />
              <div className="flex-1">
                <p className="text-xs text-slate-500">Location</p>
                <p className="font-medium text-slate-900">{room.name}</p>
                {box.x != null && box.y != null && (
                  <p className="text-sm text-slate-500">
                    {positionHint(box.x, box.y)}
                  </p>
                )}
              </div>
              {box.x != null && box.y != null ? (
                <Badge tone="success">Mapped</Badge>
              ) : (
                <Badge tone="warning">Not placed</Badge>
              )}
            </Link>
            {box.x != null && box.y != null ? (
              <Button
                variant="secondary"
                block
                leftIcon={<MapPinIcon width={18} height={18} />}
                onClick={() => navigate(`/rooms/${room.id}?locate=${box.id}`)}
              >
                Locate on map
              </Button>
            ) : (
              <Button
                variant="secondary"
                block
                onClick={() => navigate(`/rooms/${room.id}`)}
              >
                Place on map
              </Button>
            )}
          </Card>
        ) : (
          <Card className="flex items-center gap-3 p-4">
            <MapPinIcon className="text-slate-400" />
            <p className="flex-1 text-sm text-slate-500">
              Not assigned to a room
            </p>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => navigate(`/boxes/${box.id}/edit`)}
            >
              Assign
            </Button>
          </Card>
        )}

        <ItemsSection boxId={box.id} />

        <BoxQrCard code={box.code} label={box.label} roomName={room?.name} />

        <Button
          variant="ghost"
          className="text-red-600"
          leftIcon={<TrashIcon width={18} height={18} />}
          onClick={() => setConfirmDelete(true)}
        >
          Delete box
        </Button>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete box?"
        message="This box and all of its items will be permanently removed."
        confirmLabel="Delete"
        destructive
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  )
}
