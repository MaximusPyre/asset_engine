import { saveSceneMode } from '@/features/rooms/sceneMode'
import type { WorldMode } from '@/features/world/worldTypes'

const MODES: { id: WorldMode; icon: string; pro?: boolean }[] = [
  { id: 'walk', icon: '🚶' },
  { id: 'orbit', icon: '🛸' },
  { id: 'fly', icon: '🚀' },
  { id: 'god', icon: '✨', pro: true },
]

interface WorldModeBarProps {
  mode: WorldMode
  isPro: boolean
  onModeChange: (mode: WorldMode) => void
  onProRequired?: () => void
}

export function WorldModeBar({ mode, isPro, onModeChange, onProRequired }: WorldModeBarProps) {
  const pick = (m: WorldMode, needsPro?: boolean) => {
    if (needsPro && !isPro) {
      onProRequired?.()
      return
    }
    saveSceneMode(m)
    onModeChange(m)
  }

  return (
    <div className="flex overflow-hidden rounded-full border border-cyan-500/30 bg-slate-950/80 shadow-lg shadow-cyan-500/10 backdrop-blur-md">
      {MODES.map(({ id, icon, pro }) => (
        <button
          key={id}
          type="button"
          onClick={() => pick(id, pro)}
          className={`px-3.5 py-2 text-sm font-bold transition-colors ${
            mode === id
              ? 'bg-gradient-to-r from-cyan-500 to-indigo-500 text-white'
              : 'text-white/60 hover:text-white/90'
          }`}
          title={id}
        >
          {icon}
        </button>
      ))}
    </div>
  )
}

export function modeHint(mode: WorldMode, fpsLocked: boolean, desktop: boolean): string {
  if (mode === 'orbit') return 'Drag to orbit · scroll/pinch to zoom · tap to select'
  if (mode === 'fly') return 'WASD move · look up/down for altitude · epic space traversal'
  if (mode === 'god')
    return 'Fly freely · tap ✨ placeholders to forge · place build kit from wizard'
  if (desktop) {
    return fpsLocked
      ? 'WASD move · mouse look · Esc to release cursor · tap to interact'
      : 'Click world to capture mouse · WASD move · tap to interact'
  }
  return 'Stick to move · drag to look · tap to interact'
}
