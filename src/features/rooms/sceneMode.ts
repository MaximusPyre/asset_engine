/**
 * Shared camera-mode preference for all 3D scenes (room walkthrough and the
 * world island). If you were walking, every scene you enter starts in walk
 * mode — going through a door or stepping outside never kicks you back to
 * orbit.
 */
export type SceneMode = 'orbit' | 'walk'

const KEY = 'mae-scene-mode'

export function getSavedSceneMode(): SceneMode {
  try {
    return localStorage.getItem(KEY) === 'walk' ? 'walk' : 'orbit'
  } catch {
    return 'orbit'
  }
}

export function saveSceneMode(mode: SceneMode): void {
  try {
    localStorage.setItem(KEY, mode)
  } catch {
    // storage unavailable — preference just won't stick
  }
}
