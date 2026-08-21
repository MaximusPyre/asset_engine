import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { WalkScene } from '@/features/rooms/RoomWalkPage'
import { PageLoader } from '@/components/ui/Spinner'
import { materializeTour } from './tour'
import { getCurrentTour } from './store'
import type { Fixture, Room } from '@/types'

/**
 * Walk a visited home. Pure in-memory: rooms and furniture come from the
 * loaded tour, there are no containers, and portals travel between the
 * tour's own rooms. Backing out ends the visit.
 */
export function TourWalkPage() {
  const navigate = useNavigate()
  const tour = getCurrentTour()
  const [world, setWorld] = useState<{
    rooms: Room[]
    fixturesByRoom: Map<string, Fixture[]>
  } | null>(null)
  const [roomId, setRoomId] = useState<string | null>(null)

  useEffect(() => {
    if (!tour) {
      navigate('/visit', { replace: true })
      return
    }
    let active = true
    void materializeTour(tour).then((w) => {
      if (!active) return
      setWorld(w)
      // Spawn on the main floor when there is one.
      const spawn =
        w.rooms.find((r) => (r.floor ?? 0) === 0) ?? w.rooms[0] ?? null
      setRoomId(spawn?.id ?? null)
    })
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!tour) return null
  const room = world?.rooms.find((r) => r.id === roomId)
  if (!world || !room) return <PageLoader />

  return (
    <WalkScene
      room={room}
      fixtures={world.fixturesByRoom.get(room.id) ?? []}
      boxes={[]}
      title={`🌍 ${tour.name} — ${room.name}`}
      onBack={() => navigate('/visit')}
      onTravel={(id) => {
        if (world.rooms.some((r) => r.id === id)) setRoomId(id)
      }}
      roomNames={new Map(world.rooms.map((r) => [r.id, r.name]))}
    />
  )
}
