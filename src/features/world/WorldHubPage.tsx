import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate } from 'react-router-dom'
import { db } from '@/db/database'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { PageLoader } from '@/components/ui/Spinner'
import { BuildingIcon, ChevronRightIcon, PlusIcon, TreeIcon } from '@/components/ui/Icon'

/**
 * The World tab: cosmic habitat hub. Each building is a forgeable station in deep space.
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
        subtitle="Your digital twin universe"
        actions={
          <div className="flex gap-2">
            <Link
              to="/universe"
              className="flex items-center gap-1.5 rounded-full border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-200"
            >
              🚀 Universe
            </Link>
            <Link
              to="/tree"
              className="flex items-center gap-1.5 rounded-full border border-white/10 bg-slate-900/60 px-3 py-2 text-xs font-semibold text-slate-300"
            >
              <TreeIcon width={16} height={16} /> Tree
            </Link>
          </div>
        }
      />

      <div className="relative flex flex-col gap-4 p-4">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(99,102,241,0.15),transparent_50%)]" />

        {buildings.length === 0 ? (
          <Card className="relative flex flex-col items-center gap-3 border border-cyan-500/20 bg-slate-950/80 p-8 text-center">
            <span className="text-4xl">✨</span>
            <p className="text-sm font-semibold text-slate-200">No habitats yet</p>
            <p className="text-sm text-slate-400">
              Create a building, lay out rooms, and enter god mode to forge your cosmic digital twin.
            </p>
            <Button
              leftIcon={<PlusIcon width={18} height={18} />}
              onClick={() => navigate('/buildings/new')}
            >
              Create your first habitat
            </Button>
          </Card>
        ) : (
          buildings.map((b) => {
            const bRooms = rooms.filter((r) => r.buildingId === b.id)
            const roomIds = new Set(bRooms.map((r) => r.id))
            const boxCount = boxes.filter((x) => x.roomId && roomIds.has(x.roomId)).length
            const plants = b.garden?.length ?? 0
            return (
              <Card key={b.id} className="relative overflow-hidden border border-cyan-500/20 bg-slate-950/80">
                <button
                  type="button"
                  onClick={() =>
                    bRooms.length > 0
                      ? navigate(`/buildings/${b.id}/world`)
                      : navigate(`/buildings/${b.id}`)
                  }
                  className="relative block w-full bg-gradient-to-b from-indigo-950 via-slate-900 to-cyan-950 px-4 pb-5 pt-6 text-left"
                >
                  <span className="absolute right-3 top-3 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-bold text-cyan-200">
                    ✨ {bRooms.length} room{bRooms.length === 1 ? '' : 's'}
                  </span>
                  <span className="text-3xl drop-shadow-sm">🛸</span>
                  <p className="mt-1 text-lg font-extrabold text-white">{b.name}</p>
                  <p className="text-xs font-semibold text-cyan-100/70">
                    {boxCount} container{boxCount === 1 ? '' : 's'}
                    {plants > 0 && ` · 🌱 ${plants} plant${plants === 1 ? '' : 's'}`}
                  </p>
                </button>
                <div className="flex divide-x divide-white/10 border-t border-white/10">
                  <button
                    type="button"
                    disabled={bRooms.length === 0}
                    onClick={() => navigate(`/buildings/${b.id}/world`)}
                    className="flex flex-1 items-center justify-center gap-1.5 py-2.5 text-xs font-bold text-cyan-300 disabled:text-slate-600"
                  >
                    ✨ Enter cosmos
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`/buildings/${b.id}`)}
                    className="flex flex-1 items-center justify-center gap-1.5 py-2.5 text-xs font-bold text-slate-400"
                  >
                    <BuildingIcon width={14} height={14} /> Manage
                    <ChevronRightIcon width={14} height={14} />
                  </button>
                </div>
              </Card>
            )
          })
        )}
      </div>
    </>
  )
}
