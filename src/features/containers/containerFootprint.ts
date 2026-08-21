import type { Box } from '@/types'

/** Default normalized footprint when unset (matches legacy map marker size). */
export const DEFAULT_CONTAINER_W = 0.11
export const DEFAULT_CONTAINER_H = 0.11
export const MIN_CONTAINER_SIZE = 0.025
export const MAX_CONTAINER_SIZE = 0.55

export function containerFootprint(box: Pick<Box, 'w' | 'h'>): { w: number; h: number } {
  return {
    w: box.w ?? DEFAULT_CONTAINER_W,
    h: box.h ?? DEFAULT_CONTAINER_H,
  }
}

/** World-space span on the floor (Three.js / isometric map). */
export function containerWorldSpan(
  box: Pick<Box, 'w' | 'h'>,
  mapW: number,
  mapH: number,
  sceneScale: number,
): number {
  const { w, h } = containerFootprint(box)
  return Math.max(w * mapW, h * mapH, sceneScale * 0.04)
}

export function clampContainerDim(v: number): number {
  return Math.min(MAX_CONTAINER_SIZE, Math.max(MIN_CONTAINER_SIZE, v))
}

export function scaleContainerFootprint(
  box: Pick<Box, 'w' | 'h'>,
  factor: number,
): { w: number; h: number } {
  const fp = containerFootprint(box)
  return {
    w: clampContainerDim(fp.w * factor),
    h: clampContainerDim(fp.h * factor),
  }
}
