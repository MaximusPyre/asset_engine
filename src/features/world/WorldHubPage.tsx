import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate } from 'react-router-dom'
import { db } from '@/db/database'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { PageLoader } from '@/components/ui/Spinner'
import { BuildingIcon, ChevronRightIcon, PlusIcon, TreeIcon } from '@/components/ui/Icon'

/**
 * The World tab: your 3D islands front and center. Each building is an
 * island you can enter (Manticore World); the flat hierarchy browser lives
 * one tap away under "Browse as tree".
 */
export function WorldHubPage() {
  const navigate = useNavigate()
  const buildings = useLiveQuery(() => db.buildings.orderBy('name').toArray(), [])
  const rooms = useLiveQuery(() => db.rooms.toArray(), [])
  const boxes = useLiveQuery(() => db.boxes.toArray(), [])

  if (!buildings || !rooms || !boxes) return <PageLoader />

  return (
    <>
      <TopBar
        title="World"
        subtitle="Your places, as floating islands"
        actions={
          <Link
            to="/tree"
            className="flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-600 active:bg-slate-200"
          >
            <TreeIcon width={16} height={16} /> Tree
          </Link>
        }
      />

      <div className="flex flex-col gap-4 p-4">
        {buildings.length === 0 ? (
          <Card className="flex flex-col items-center gap-3 p-8 text-center">
            <span className="text-4xl">🏝️</span>
            <p className="text-sm font-semibold text-slate-700">
              No islands yet
            </p>
            <p className="text-sm text-slate-500">
              Create a building, lay out its rooms, and it becomes a floating
              island you can walk around.
            </p>
            <Button
              leftIcon={<PlusIcon width={18} height={18} />}
              onClick={() => navigate('/buildings/new')}
            >
              Create your first building
            </Button>
          </Card>
        ) : (
          buildings.map((b) => {
            const bRooms = rooms.filter((r) => r.buildingId === b.id)
            const roomIds = new Set(bRooms.map((r) => r.id))
            const boxCount = boxes.filter((x) => x.roomId && roomIds.has(x.roomId)).length
            const plants = b.garden?.length ?? 0
            return (
              <Card key={b.id} className="overflow-hidden">
                {/* Island banner */}
                <button
                  type="button"
                  onClick={() =>
                    bRooms.length > 0
                      ? navigate(`/buildings/${b.id}/world`)
                      : navigate(`/buildings/${b.id}`)
                  }
                  className="relative block w-full bg-gradient-to-b from-sky-300 via-sky-200 to-emerald-300 px-4 pb-5 pt-6 text-left"
                >
                  <span className="absolute right-3 top-3 rounded-full bg-white/70 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                    ☁️ {bRooms.length} room{bRooms.length === 1 ? '' : 's'}
                  </span>
                  <span className="text-3xl drop-shadow-sm">🏝️</span>
                  <p className="mt-1 text-lg font-extrabold text-slate-800">{b.name}</p>
                  <p className="text-xs font-semibold text-slate-600">
                    {boxCount} container{boxCount === 1 ? '' : 's'}
                    {plants > 0 && ` · 🌱 ${plants} plant${plants === 1 ? '' : 's'}`}
                  </p>
                </button>
                <div className="flex divide-x divide-border border-t border-border">
                  <button
                    type="button"
                    disabled={bRooms.length === 0}
                    onClick={() => navigate(`/buildings/${b.id}/world`)}
                    className="flex flex-1 items-center justify-center gap-1.5 py-2.5 text-xs font-bold text-emerald-600 disabled:text-slate-300"
                  >
                    🚶 Enter world
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`/buildings/${b.id}`)}
                    className="flex flex-1 items-center justify-center gap-1.5 py-2.5 text-xs font-bold text-slate-500"
                  >
                    <BuildingIcon width={14} height={14} /> Manage
                    <ChevronRightIcon width={14} height={14} />
                  </button>
                </div>
              </Card>
            )
          })
        )}

        {buildings.length > 0 && (
          <Button
            variant="secondary"
            leftIcon={<PlusIcon width={18} height={18} />}
            onClick={() => navigate('/buildings/new')}
          >
            Add building
          </Button>
        )}

        <Link
          to="/tree"
          className="flex items-center justify-between rounded-2xl border border-border bg-white p-4 active:bg-surface-muted"
        >
          <span className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <TreeIcon width={20} height={20} />
            </span>
            <span>
              <span className="block text-sm font-semibold text-slate-800">
                Browse as tree
              </span>
              <span className="block text-xs text-slate-500">
                Every building → room → container → item, in one list
              </span>
            </span>
          </span>
          <ChevronRightIcon className="text-slate-300" />
        </Link>
      </div>
    </>
  )
}
