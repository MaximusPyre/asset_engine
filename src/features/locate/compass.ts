import { useEffect, useRef, useState } from 'react'

/**
 * Live compass heading (degrees clockwise from north), or null when the
 * device exposes no orientation sensor. Prefers absolute orientation events;
 * falls back to relative ones (better than nothing for turn guidance).
 */
export function useCompass(): number | null {
  const [heading, setHeading] = useState<number | null>(null)
  const hasAbsolute = useRef(false)

  useEffect(() => {
    const handler = (e: DeviceOrientationEvent) => {
      if (e.alpha == null) return
      const isAbsolute = e.type === 'deviceorientationabsolute' || e.absolute
      if (isAbsolute) hasAbsolute.current = true
      else if (hasAbsolute.current) return // ignore relative once absolute flows

      // iOS exposes webkitCompassHeading; Android alpha is counter-clockwise.
      const webkit = (e as DeviceOrientationEvent & { webkitCompassHeading?: number })
        .webkitCompassHeading
      const h = typeof webkit === 'number' ? webkit : (360 - e.alpha) % 360
      setHeading(h)
    }

    window.addEventListener('deviceorientationabsolute', handler as EventListener)
    window.addEventListener('deviceorientation', handler)
    return () => {
      window.removeEventListener('deviceorientationabsolute', handler as EventListener)
      window.removeEventListener('deviceorientation', handler)
    }
  }, [])

  return heading
}

/** Normalise any angle to [0, 360). */
export function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360
}

/**
 * Bearing on the floor plan from point A to point B, in degrees clockwise
 * from "map up" (the top edge of the map). Inputs are normalised coords;
 * the room's width/height keep the aspect ratio honest.
 */
export function mapBearingDeg(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  mapWidth: number,
  mapHeight: number,
): number {
  const dx = (bx - ax) * mapWidth
  const dy = (by - ay) * mapHeight
  return normalizeDeg((Math.atan2(dx, -dy) * 180) / Math.PI)
}

/** Straight-line distance between two normalised map points, in map units. */
export function mapDistance(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  mapWidth: number,
  mapHeight: number,
): number {
  return Math.hypot((bx - ax) * mapWidth, (by - ay) * mapHeight)
}

/** Turn a relative bearing into a human instruction ("ahead", "to your left"). */
export function turnPhrase(relativeDeg: number): string {
  const d = normalizeDeg(relativeDeg)
  if (d < 22.5 || d >= 337.5) return 'straight ahead'
  if (d < 67.5) return 'ahead to your right'
  if (d < 112.5) return 'to your right'
  if (d < 157.5) return 'behind you, to the right'
  if (d < 202.5) return 'behind you'
  if (d < 247.5) return 'behind you, to the left'
  if (d < 292.5) return 'to your left'
  return 'ahead to your left'
}
