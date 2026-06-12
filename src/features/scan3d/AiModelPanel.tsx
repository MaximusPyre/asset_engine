import { useCallback, useEffect, useRef, useState } from 'react'
import { containersRepo } from '@/db/repositories'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { TextField } from '@/components/ui/Field'
import { openExternal } from '@/lib/openExternal'
import { usePro } from '@/features/pro/ProContext'
import type { Container } from '@/types'
import { Model3DViewer } from './Model3DViewer'
import {
  createMeshTask,
  downloadGlb,
  getMeshyKey,
  setMeshyKey,
  pollMeshTask,
  MeshyError,
} from './meshy'

const POLL_MS = 6000

/**
 * AI photogrammetry panel: turns the container's orbit capture into a real
 * textured GLB mesh via Meshy, with resumable cloud progress, and renders the
 * finished model in a WebGL viewer.
 */
export function AiModelPanel({ container }: { container: Container }) {
  const { isPro, openPaywall } = usePro()
  const [keyModal, setKeyModal] = useState(false)
  const [keyDraft, setKeyDraft] = useState('')
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const busyRef = useRef(false)

  const taskId = container.model3dTaskId ?? null
  const hasFrames = (container.spinFrames?.length ?? 0) > 0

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
    const key = getMeshyKey()
    if (!key) return
    let stopped = false

    const tick = async () => {
      if (busyRef.current || stopped) return
      busyRef.current = true
      try {
        const state = await pollMeshTask(taskId, key)
        if (stopped) return
        if (state.status === 'SUCCEEDED' && state.glbUrl) {
          await finishTask(state.glbUrl)
        } else if (state.status === 'FAILED' || state.status === 'CANCELED') {
          setError(state.error ?? 'Model generation failed — try a new capture.')
          setProgress(null)
          await containersRepo.update(container.id, { model3dTaskId: undefined })
        } else {
          setProgress(state.progress)
        }
      } catch (err) {
        if (!stopped) {
          setError(err instanceof MeshyError ? err.message : 'Network hiccup — retrying…')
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

  const start = async () => {
    if (!isPro) return openPaywall('item-3d')
    const key = getMeshyKey()
    if (!key) {
      setKeyDraft('')
      setKeyModal(true)
      return
    }
    setError(null)
    try {
      setProgress(0)
      const id = await createMeshTask(container.spinFrames ?? [], key)
      await containersRepo.update(container.id, { model3dTaskId: id })
    } catch (err) {
      setProgress(null)
      setError(err instanceof MeshyError ? err.message : 'Could not start generation.')
    }
  }

  const saveKey = () => {
    setMeshyKey(keyDraft)
    setKeyModal(false)
    if (keyDraft.trim()) void start()
  }

  return (
    <div className="flex flex-col gap-2">
      {container.model3d && <Model3DViewer glb={container.model3d} />}

      {taskId ? (
        <div className="flex flex-col gap-1.5 rounded-xl border border-violet-200 bg-violet-50 p-3">
          <p className="text-sm font-semibold text-violet-800">
            ✨ Sculpting your 3D model in the cloud…
            {progress != null && progress > 0 ? ` ${progress}%` : ''}
          </p>
          <div className="h-1.5 overflow-hidden rounded-full bg-violet-200/60">
            <div
              className="h-full rounded-full bg-violet-500 transition-all duration-700"
              style={{ width: `${Math.max(progress ?? 0, 4)}%` }}
            />
          </div>
          <p className="text-[11px] text-violet-600">
            Usually 2–5 minutes. Safe to leave this page — it resumes whenever
            you come back.
          </p>
        </div>
      ) : hasFrames ? (
        <button
          type="button"
          onClick={() => void start()}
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

      {error && (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>
      )}

      <Modal open={keyModal} onClose={() => setKeyModal(false)} title="✨ AI 3D models">
        <div className="flex flex-col gap-3">
          <p className="text-sm text-slate-600">
            Real mesh reconstruction runs on{' '}
            <span className="font-semibold">Meshy</span> — your orbit photos are
            sent once, a textured 3D model comes back and is stored on your
            device. You need a free Meshy account and API key.
          </p>
          <ol className="list-decimal pl-5 text-xs leading-relaxed text-slate-500">
            <li>
              Create an account at{' '}
              <button
                type="button"
                className="font-semibold text-brand-600 underline"
                onClick={() => void openExternal('https://www.meshy.ai/api')}
              >
                meshy.ai
              </button>{' '}
              (free tier includes credits)
            </li>
            <li>Open Settings → API Keys → create a key</li>
            <li>Paste it below — it never leaves this device</li>
          </ol>
          <TextField
            label="Meshy API key"
            placeholder="msy_…"
            value={keyDraft}
            onChange={(e) => setKeyDraft(e.target.value)}
            autoCapitalize="none"
          />
          <Button block disabled={!keyDraft.trim()} onClick={saveKey}>
            Save & start building
          </Button>
        </div>
      </Modal>
    </div>
  )
}
