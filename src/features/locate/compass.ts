import { useCallback, useEffect, useRef, useState } from 'react'

/** iOS 13+ requires explicit permission before compass events fire. */
export async function requestCompassPermission(): Promise<boolean> {
  const DOE = DeviceOrientationEvent as typeof DeviceOrientationEvent & {
    requestPermission?: () => Promise<'granted' | 'denied' | 'default'>
  }
  if (typeof DOE.requestPermission !== 'function') return true
  try {
    return (await DOE.requestPermission()) === 'granted'
  } catch {
    return false
  }
}

function readHeading(e: DeviceOrientationEvent): number | null {
  const webkit = (e as DeviceOrientationEvent & { webkitCompassHeading?: number })
    .webkitCompassHeading
  if (typeof webkit === 'number' && Number.isFinite(webkit)) {
    return normalizeDeg(webkit)
  }
  if (e.alpha == null || !Number.isFinite(e.alpha)) return null

  const isAbsolute = e.type === 'deviceorientationabsolute' || e.absolute === true
  // Absolute: alpha is device rotation from north (CCW). Convert to clockwise heading.
  // Relative: best-effort fallback when absolute events are unavailable (some Android WebViews).
  return normalizeDeg(isAbsolute ? 360 - e.alpha : e.alpha)
}

/**
 * Live compass heading (degrees clockwise from north), or null when the
 * device exposes no orientation sensor.
 */
export function useCompass(active = true): number | null {
  const [heading, setHeading] = useState<number | null>(null)
  const hasAbsolute = useRef(false)

  useEffect(() => {
    if (!active) return
    const handler = (e: DeviceOrientationEvent) => {
      const isAbsolute = e.type === 'deviceorientationabsolute' || e.absolute === true
      if (isAbsolute) hasAbsolute.current = true
      else if (hasAbsolute.current) return

      const h = readHeading(e)
      if (h != null) setHeading(h)
    }

    window.addEventListener('deviceorientationabsolute', handler as EventListener)
    window.addEventListener('deviceorientation', handler)
    return () => {
      window.removeEventListener('deviceorientationabsolute', handler as EventListener)
      window.removeEventListener('deviceorientation', handler)
    }
  }, [active])

  return heading
}

/** Prompt for compass access when guidance starts (no-op on Android / desktop). */
export function useCompassPermission(enabled: boolean): {
  heading: number | null
  requestAccess: () => Promise<boolean>
} {
  const [active, setActive] = useState(false)
  const heading = useCompass(active && enabled)

  const requestAccess = useCallback(async () => {
    const ok = await requestCompassPermission()
    if (ok) setActive(true)
    return ok
  }, [])

  useEffect(() => {
    if (!enabled) return
    // User just scanned/tapped an origin — try starting the compass immediately.
    void requestAccess()
  }, [enabled, requestAccess])

  return { heading, requestAccess }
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

/** Approximate real-world metres using the same scale as the 3D walk scene (~8 m room span). */
export function mapDistanceMeters(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  mapWidth: number,
  mapHeight: number,
): number {
  const canvasDist = mapDistance(ax, ay, bx, by, mapWidth, mapHeight)
  return (canvasDist / Math.max(mapWidth, mapHeight, 1)) * 8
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

/** Guidance hint when the live compass is unavailable. */
export function compassFallbackHint(calibrated: boolean): string {
  if (calibrated) {
    return 'Compass unavailable — hold the phone flat and follow the fixed arrow. Tap below to retry live compass.'
  }
  return 'Align the phone with the map (top of screen = top of map), then follow the arrow.'
}
