import { Capacitor, registerPlugin } from '@capacitor/core'
import type { Point } from '@/types'

/**
 * AR structure scanning (Pro): the native side opens an ARCore session where the
 * user marks each corner of a location footprint; we get back a to-scale polygon.
 */

export interface ARScanResult {
  /** Footprint outline, normalized 0..1 within the bounding box. */
  points: Point[]
  /** Real measured bounding-box dimensions in meters. */
  widthMeters: number
  depthMeters: number
}

interface ManticoreARScanPluginType {
  isSupported(): Promise<{ supported: boolean }>
  /** @deprecated Use scanStructure — same native flow, building-level semantics. */
  scanRoom(): Promise<ARScanResult>
  scanStructure(): Promise<ARScanResult>
}

export const ManticoreARScan = registerPlugin<ManticoreARScanPluginType>('ManticoreARScan', {
  web: {
    isSupported: async () => ({ supported: false }),
    scanRoom: async () => {
      throw new Error('AR scanning requires an ARCore-capable Android device.')
    },
    scanStructure: async () => {
      throw new Error('AR scanning requires an ARCore-capable Android device.')
    },
  },
})

export function arAvailable(): boolean {
  return Capacitor.getPlatform() === 'android'
}

/** True when the user cancelled the scan (not an error worth surfacing). */
export function isArCancel(err: unknown): boolean {
  return err instanceof Error && /cancel/i.test(err.message)
}
