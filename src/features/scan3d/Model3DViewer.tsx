import { useEffect, useState } from 'react'
import { useObjectUrl } from '@/lib/useObjectUrl'

/**
 * Real 3D model viewer for AI-reconstructed GLB meshes, built on Google's
 * <model-viewer> web component (WebGL). Lazy-loaded so the heavy three.js
 * bundle only ships when a model actually exists.
 */

declare module 'react' {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      'model-viewer': React.DetailedHTMLProps<
        React.HTMLAttributes<HTMLElement> & {
          src?: string
          alt?: string
          'camera-controls'?: boolean
          'auto-rotate'?: boolean
          'auto-rotate-delay'?: number
          'rotation-per-second'?: string
          'shadow-intensity'?: string
          'touch-action'?: string
          exposure?: string
        },
        HTMLElement
      >
    }
  }
}

let loaderPromise: Promise<unknown> | null = null
function ensureModelViewer(): Promise<unknown> {
  if (!loaderPromise) loaderPromise = import('@google/model-viewer')
  return loaderPromise
}

export function Model3DViewer({ glb, compact = false }: { glb: Blob; compact?: boolean }) {
  const url = useObjectUrl(glb)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let cancelled = false
    void ensureModelViewer().then(() => {
      if (!cancelled) setReady(true)
    })
    return () => {
      cancelled = true
    }
  }, [])

  if (!url) return null

  if (compact) {
    // Bare viewer that fills its parent (pack reveal cards, thumbnails).
    return ready ? (
      <model-viewer
        src={url}
        alt="3D model"
        auto-rotate
        auto-rotate-delay={300}
        rotation-per-second="30deg"
        shadow-intensity="0.6"
        style={{ width: '100%', height: '100%', display: 'block' }}
      />
    ) : (
      <div className="flex h-full w-full items-center justify-center text-xl">⏳</div>
    )
  }

  return (
    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-b from-slate-100 to-slate-200">
      {ready ? (
        <model-viewer
          src={url}
          alt="3D model"
          camera-controls
          auto-rotate
          auto-rotate-delay={1200}
          rotation-per-second="24deg"
          shadow-intensity="0.9"
          touch-action="pan-y"
          style={{ width: '100%', aspectRatio: '4 / 3', display: 'block' }}
        />
      ) : (
        <div className="flex aspect-[4/3] w-full items-center justify-center text-sm text-slate-400">
          Loading 3D engine…
        </div>
      )}
      <span className="absolute left-2 top-2 rounded-full bg-violet-600/90 px-2 py-0.5 text-[10px] font-bold text-white">
        ✨ AI 3D MODEL
      </span>
    </div>
  )
}
