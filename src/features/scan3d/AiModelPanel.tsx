import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { containersRepo } from '@/db/repositories'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { usePro } from '@/features/pro/ProContext'
import { diamondBalance, useWallet } from '@/features/game/wallet'
import { mesh3dDiamondCost } from '@/features/game/economy'
import type { Container } from '@/types'
import { Model3DViewer } from './Model3DViewer'
import { exportCloneStl } from './cloneStl'
import {
  MANTICORE_3D_ENDPOINT,
  Mesh3DError,
  createMesh3DTask,
  downloadGlb,
  getCloudEngine,
  getMesh3DProvider,
  getProviderKey,
  pollMesh3DTask,
} from './mesh3d'

const POLL_MS = 6000

/**
 * AI mesh panel: turns the container's orbit capture into a real textured
 * GLB via a pluggable cloud provider (Manticore Cloud / fal.ai / Meshy),
 * with resumable cloud progress and a WebGL viewer for the result.
 */
export function AiModelPanel({
  container,
  hideViewer = false,
}: {
  container: Container
  hideViewer?: boolean
}) {
  const navigate = useNavigate()
  const { isPro, openPaywall } = usePro()
  const wallet = useWallet()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cloneOpen, setCloneOpen] = useState(false)
  const [cloning, setCloning] = useState(false)
  const busyRef = useRef(false)

  const taskId = container.model3dTaskId ?? null
  const hasFrames = (container.spinFrames?.length ?? 0) > 0
  const cloudEngine = getCloudEngine()
  const cost = mesh3dDiamondCost(isPro, cloudEngine)
  const balance = diamondBalance(wallet)

  const finishTask = useCallback(
    async (glbUrl: string) => {
      const glb = await downloadGlb(glbUrl)
      await containersRepo.update(container.id, {
        model3d: glb,
        model3dTaskId: undefined,
      })
      setProgress(null)
    },
    [container.id],
  )

  // Resumable polling: any open container page with a pending task drives it.
  useEffect(() => {
    if (!taskId) return
    let stopped = false

    const tick = async () => {
      if (busyRef.current || stopped) return
      busyRef.current = true
      try {
        const state = await pollMesh3DTask(taskId)
        if (stopped) return
        if (state.status === 'SUCCEEDED' && state.glbUrl) {
          await finishTask(state.glbUrl)
        } else if (state.status === 'FAILED') {
          setError(state.error ?? 'Model generation failed — try a new capture.')
          setProgress(null)
          await containersRepo.update(container.id, { model3dTaskId: undefined })
        } else {
          setProgress(state.progress)
          setError(null)
        }
      } catch (err) {
        if (!stopped) {
          setError(err instanceof Mesh3DError ? err.message : 'Network hiccup — retrying…')
        }
      } finally {
        busyRef.current = false
      }
    }

    void tick()
    const interval = setInterval(() => void tick(), POLL_MS)
    return () => {
      stopped = true
      clearInterval(interval)
    }
  }, [taskId, container.id, finishTask])

  const begin = useCallback(async () => {
    setError(null)
    try {
      setProgress(0)
      const id = await createMesh3DTask(container.spinFrames ?? [])
      await containersRepo.update(container.id, { model3dTaskId: id })
    } catch (err) {
      setProgress(null)
      setError(err instanceof Mesh3DError ? err.message : 'Could not start generation.')
    }
  }, [container.id, container.spinFrames])

  const start = () => {
    if (!isPro) return openPaywall('item-3d')
    const active = getMesh3DProvider()
    if (active === 'manticore') {
      // Diamond-charged build — confirm the cost first.
      setConfirmOpen(true)
      return
    }
    if (!getProviderKey(active)) {
      setError(
        'No API key set for your advanced 3D provider — add one in Settings → AI & Cloud, or switch back to Manticore Cloud there.',
      )
      return
    }
    void begin()
  }

  const runClone = async () => {
    if (!container.model3d) return
    setCloning(true)
    setError(null)
    try {
      await exportCloneStl(container.model3d, container.label)
      setCloneOpen(false)
    } catch (err) {
      const msg = err instanceof Error ? err.message : ''
      if (!/cancel/i.test(msg)) setError('Could not export the print file.')
    } finally {
      setCloning(false)
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {container.model3d && !hideViewer && (
        <Model3DViewer
          glb={container.model3d}
          onUseAsPhoto={async (blob) => {
            await containersRepo.update(container.id, { photo: blob, modelIcon: blob })
          }}
        />
      )}

      {container.model3d && (
        <button
          type="button"
          onClick={() => setCloneOpen(true)}
          className="flex items-center justify-center gap-2 rounded-xl border border-cyan-300 bg-gradient-to-r from-cyan-50 to-sky-50 px-3 py-2 text-sm font-semibold text-cyan-700 transition-colors hover:bg-cyan-100"
        >
          🧬 Clone Item — 3D print it
        </button>
      )}

      {taskId ? (
        <div className="flex flex-col gap-1.5 rounded-xl border border-violet-200 bg-violet-50 p-3">
          <p className="text-sm font-semibold text-violet-800">
            ✨ Sculpting your 3D model in the cloud…
            {progress != null && progress > 0 ? ` ${progress}%` : ''}
          </p>
          <div className="h-1.5 overflow-hidden rounded-full bg-violet-200/60">
            {progress != null && progress > 0 ? (
              <div
                className="h-full rounded-full bg-violet-500 transition-all duration-700"
                style={{ width: `${Math.max(progress, 4)}%` }}
              />
            ) : (
              <div className="h-full w-1/3 animate-pulse rounded-full bg-violet-500" />
            )}
          </div>
          <p className="text-[11px] text-violet-600">
            Usually 1–5 minutes. Safe to leave this page — it resumes whenever
            you come back.
          </p>
        </div>
      ) : hasFrames ? (
        <button
          type="button"
          onClick={start}
          className="flex items-center justify-center gap-2 rounded-xl border border-violet-300 bg-gradient-to-r from-violet-50 to-fuchsia-50 px-3 py-2 text-sm font-semibold text-violet-700 transition-colors hover:bg-violet-100"
        >
          ✨ {container.model3d ? 'Re-build real 3D model' : 'Build a real 3D model (AI)'}
          {!isPro && (
            <span className="rounded-full bg-violet-600 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white">
              Pro
            </span>
          )}
        </button>
      ) : null}

      {!taskId && hasFrames && (
        <button
          type="button"
          onClick={() => navigate('/settings')}
          className="self-end text-[11px] font-semibold text-slate-400"
        >
          ⚙️ Advanced 3D settings
        </button>
      )}

      {error && (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>
      )}

      <Modal open={cloneOpen} onClose={() => setCloneOpen(false)} title="🧬 Clone Item">
        <div className="flex flex-col gap-3">
          <p className="text-sm leading-relaxed text-slate-600">
            Exports this item's 3D model as a <strong>print-ready STL</strong>{' '}
            and opens the share sheet. Send it to{' '}
            <strong>Bambu Handy</strong> (or open it in Bambu Studio / any
            slicer), pick your printer — like an A1 Mini — slice, and print
            your clone.
          </p>
          <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-500">
            Printers only accept sliced files, so the slicer does the last
            step — same as a paper printer needing a driver. Scanned meshes
            print best small: try 50–100% scale with tree supports.
          </p>
          <Button block disabled={cloning} onClick={() => void runClone()}>
            {cloning ? 'Building STL…' : '🧬 Export & share STL'}
          </Button>
        </div>
      </Modal>

      <Modal open={confirmOpen} onClose={() => setConfirmOpen(false)} title="✨ Build 3D model">
        <div className="flex flex-col gap-3">
          <p className="text-sm text-slate-600">
            Your orbit photos go to Manticore Cloud once; a textured 3D model
            comes back and is stored on your device. No account, no API key.
          </p>

          <div className="rounded-xl bg-violet-50 px-3 py-2.5 text-sm text-violet-900">
            <div className="flex items-center justify-between font-semibold">
              <span>Build cost</span>
              <span>{cost} 💎</span>
            </div>
            <div className="mt-0.5 flex items-center justify-between text-xs text-violet-700">
              <span>Your balance</span>
              <span>{balance} 💎</span>
            </div>
            {isPro ? (
              <p className="mt-1.5 text-[11px] text-violet-600">
                👑 Pro discount applied (
                {mesh3dDiamondCost(false, cloudEngine)} 💎 →{' '}
                {mesh3dDiamondCost(true, cloudEngine)} 💎).
              </p>
            ) : (
              <p className="mt-1.5 text-[11px] text-violet-600">
                👑 Pro pays only {mesh3dDiamondCost(true, cloudEngine)} 💎 per
                build + gets diamonds monthly.
              </p>
            )}
          </div>

          {balance >= cost ? (
            <Button
              block
              onClick={() => {
                setConfirmOpen(false)
                void begin()
              }}
            >
              ✨ Build now · {cost} 💎
            </Button>
          ) : (
            <Button block onClick={() => navigate('/game/store')}>
              💎 Get diamonds
            </Button>
          )}

          {!MANTICORE_3D_ENDPOINT && (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Manticore Cloud is still coming online — meanwhile you can use
              your own provider key in Settings → AI &amp; Cloud.
            </p>
          )}

          <button
            type="button"
            onClick={() => navigate('/settings')}
            className="text-center text-[11px] font-semibold text-slate-400"
          >
            Advanced: bring your own fal.ai / Meshy key →
          </button>
        </div>
      </Modal>
    </div>
  )
}
