import type { WorldMode } from '@/features/world/worldTypes'

/** @deprecated use WorldMode */
export type SceneMode = 'orbit' | 'walk'

const KEY = 'mae-scene-mode'

const VALID: WorldMode[] = ['orbit', 'walk', 'fly', 'god']

export function getSavedSceneMode(): WorldMode {
  try {
    const v = localStorage.getItem(KEY)
    if (v && VALID.includes(v as WorldMode)) return v as WorldMode
    return v === 'walk' ? 'walk' : 'orbit'
  } catch {
    return 'orbit'
  }
}

/** Room walk only supports orbit/walk — map fly/god to orbit. */
export function getSavedWalkMode(): 'orbit' | 'walk' {
  const m = getSavedSceneMode()
  return m === 'walk' ? 'walk' : 'orbit'
}

export function saveSceneMode(mode: WorldMode): void {
  try {
    localStorage.setItem(KEY, mode)
  } catch {
    // storage unavailable — preference just won't stick
  }
}
