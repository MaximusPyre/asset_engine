import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate } from 'react-router-dom'
import { db } from '@/db/database'
import { buildingsRepo } from '@/db/repositories'
import { TopBar } from '@/components/layout/TopBar'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { PageLoader } from '@/components/ui/Spinner'
import { BuildingIcon, ChevronRightIcon, PlusIcon } from '@/components/ui/Icon'

export function BuildingsListPage() {
  const navigate = useNavigate()

  const buildings = useLiveQuery(() => buildingsRepo.list())
  const roomCounts = useLiveQuery(async () => {
    const rooms = await db.rooms.toArray()
    const counts: Record<string, number> = {}
    for (const room of rooms) {
      if (room.buildingId) counts[room.buildingId] = (counts[room.buildingId] ?? 0) + 1
    }
    return counts
  })

  return (
    <>
      <TopBar
        title="Buildings"
        subtitle="Sites and their connected rooms"
        actions={
          <Button
            size="sm"
            leftIcon={<PlusIcon width={18} height={18} />}
            onClick={() => navigate('/buildings/new')}
          >
            New
          </Button>
        }
      />

      {buildings === undefined ? (
        <PageLoader />
      ) : buildings.length === 0 ? (
        <EmptyState
          icon={<BuildingIcon />}
          title="No buildings yet"
          description="Create a building to lay out its rooms and see every box in one place."
          action={
            <Button
              leftIcon={<PlusIcon width={18} height={18} />}
              onClick={() => navigate('/buildings/new')}
            >
              Create building
            </Button>
          }
        />
      ) : (
        <div className="flex flex-col gap-3 p-4">
          {buildings.map((building) => (
            <Link key={building.id} to={`/buildings/${building.id}`}>
              <Card className="flex items-center gap-4 p-4 transition-colors active:bg-surface-muted">
                <span
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white"
                  style={{ backgroundColor: building.color }}
                >
                  <BuildingIcon width={22} height={22} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-slate-900">
                    {building.name}
                  </p>
                  <p className="truncate text-sm text-slate-500">
                    {roomCounts?.[building.id] ?? 0} room
                    {(roomCounts?.[building.id] ?? 0) === 1 ? '' : 's'}
                    {building.description ? ` · ${building.description}` : ''}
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
