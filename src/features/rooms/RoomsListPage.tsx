import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate } from 'react-router-dom'
import { db } from '@/db/database'
import { roomsRepo } from '@/db/repositories'
import { TopBar } from '@/components/layout/TopBar'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { PageLoader } from '@/components/ui/Spinner'
import {
  ChevronRightIcon,
  PlusIcon,
  RoomsIcon,
} from '@/components/ui/Icon'

export function RoomsListPage() {
  const navigate = useNavigate()

  const rooms = useLiveQuery(() => roomsRepo.list())
  const boxCounts = useLiveQuery(async () => {
    const all = await db.boxes.toArray()
    const counts: Record<string, number> = {}
    for (const box of all) {
      if (box.roomId) counts[box.roomId] = (counts[box.roomId] ?? 0) + 1
    }
    return counts
  })

  return (
    <>
      <TopBar
        title="Rooms"
        subtitle="Spaces and their floor plans"
        actions={
          <Button
            size="sm"
            leftIcon={<PlusIcon width={18} height={18} />}
            onClick={() => navigate('/rooms/new')}
          >
            New
          </Button>
        }
      />

      {rooms === undefined ? (
        <PageLoader />
      ) : rooms.length === 0 ? (
        <EmptyState
          icon={<RoomsIcon />}
          title="No rooms yet"
          description="Create your first room to start mapping where your boxes live."
          action={
            <Button
              leftIcon={<PlusIcon width={18} height={18} />}
              onClick={() => navigate('/rooms/new')}
            >
              Create room
            </Button>
          }
        />
      ) : (
        <div className="flex flex-col gap-3 p-4">
          {rooms.map((room) => (
            <Link key={room.id} to={`/rooms/${room.id}`}>
              <Card className="flex items-center gap-4 p-4 transition-colors active:bg-surface-muted">
                <span
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white"
                  style={{ backgroundColor: room.color }}
                >
                  <RoomsIcon width={22} height={22} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-slate-900">
                    {room.name}
                  </p>
                  <p className="truncate text-sm text-slate-500">
                    {(boxCounts?.[room.id] ?? 0)} box
                    {(boxCounts?.[room.id] ?? 0) === 1 ? '' : 'es'}
                    {room.description ? ` · ${room.description}` : ''}
                  </p>
                </div>
                <ChevronRightIcon className="shrink-0 text-slate-300" />
              </Card>
            </Link>
          ))}
        </div>
      )}
    </>
  )
}
