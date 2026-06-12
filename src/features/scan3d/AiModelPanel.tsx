import { useCallback, useEffect, useRef, useState } from 'react'
import { containersRepo } from '@/db/repositories'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { TextField } from '@/components/ui/Field'
import { openExternal } from '@/lib/openExternal'
import { usePro } from '@/features/pro/ProContext'
import { diamondBalance, useWallet } from '@/features/game/wallet'
import type { Container } from '@/types'
import { Model3DViewer } from './Model3DViewer'
import { exportCloneStl } from './cloneStl'
import {
  MESH3D_PROVIDERS,
  MESH3D_DIAMOND_COST,
  Mesh3DError,
  createMesh3DTask,
  downloadGlb,
  getMesh3DProvider,
  getProviderKey,
  pollMesh3DTask,
  setMesh3DProvider,
  setProviderKey,
  testProviderKey,
  type Mesh3DProvider,
} from './mesh3d'

const POLL_MS = 6000

/**
 * AI mesh panel: turns the container's orbit capture into a real textured
 * GLB via a pluggable cloud provider (Manticore Cloud / fal.ai / Meshy),
 * with resumable cloud progress and a WebGL viewer for the result.
 */
export function AiModelPanel({ container }: { container: Container }) {
  const { isPro, openPaywall } = usePro()
  const wallet = useWallet()
  const [setupOpen, setSetupOpen] = useState(false)
  const [provider, setProvider] = useState<Mesh3DProvider>(getMesh3DProvider)
  const [keyDraft, setKeyDraft] = useState('')
  const [keyTest, setKeyTest] = useState<{ ok: boolean; message: string } | null>(null)
  const [testing, setTesting] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cloneOpen, setCloneOpen] = useState(false)
  const [cloning, setCloning] = useState(false)
  const busyRef = useRef(false)

  const taskId = container.model3dTaskId ?? null
  const hasFrames = (container.spinFrames?.length ?? 0) > 0
  const providerInfo = MESH3D_PROVIDERS.find((p) => p.id === provider) ?? MESH3D_PROVIDERS[0]!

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
    const info = MESH3D_PROVIDERS.find((p) => p.id === active)
    if (info?.needsKey && !getProviderKey(active)) {
      openSetup(active)
      return
    }
    void begin()
  }

  const openSetup = (p?: Mesh3DProvider) => {
    const pick = p ?? getMesh3DProvider()
    setProvider(pick)
    setKeyDraft(getProviderKey(pick))
    setKeyTest(null)
    setSetupOpen(true)
  }

  const pickProvider = (p: Mesh3DProvider) => {
    setProvider(p)
    setKeyDraft(getProviderKey(p))
    setKeyTest(null)
  }

  const runKeyTest = async () => {
    setTesting(true)
    setKeyTest(null)
    try {
      setKeyTest(await testProviderKey(provider, keyDraft))
    } finally {
      setTesting(false)
    }
  }

  const saveSetup = () => {
    setMesh3DProvider(provider)
    if (providerInfo.needsKey) setProviderKey(provider, keyDraft)
    setSetupOpen(false)
    const ready = !providerInfo.needsKey || keyDraft.trim()
    if (ready && hasFrames) void begin()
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
      {container.model3d && <Model3DViewer glb={container.model3d} />}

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
          onClick={() => openSetup()}
          className="self-end text-[11px] font-semibold text-slate-400"
        >
          ⚙️ 3D provider settings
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

      <Modal open={setupOpen} onClose={() => setSetupOpen(false)} title="✨ AI 3D models">
        <div className="flex flex-col gap-3">
          <p className="text-sm text-slate-600">
            Your orbit photos are sent once to a 3D AI service, a textured
            model comes back and is stored on your device.
          </p>

          <div className="flex flex-col gap-1.5">
            {MESH3D_PROVIDERS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => pickProvider(p.id)}
                className={`rounded-xl border px-3 py-2 text-left transition-colors ${
                  provider === p.id
                    ? 'border-violet-400 bg-violet-50'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <span className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                  {p.name}
                  {p.id === 'manticore' && (
                    <span className="rounded-full bg-violet-600 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
                      Pro · easiest
                    </span>
                  )}
                  {p.id === 'fal' && (
                    <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-emerald-700">
                      BYO key
                    </span>
                  )}
                  {p.needsKey && getProviderKey(p.id) && (
                    <span className="text-[10px] font-normal text-emerald-600">
                      ✓ key saved
                    </span>
                  )}
                </span>
                <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">
                  {p.blurb}
                </span>
              </button>
            ))}
          </div>

          {providerInfo.needsKey ? (
            <>
              <ol className="list-decimal pl-5 text-xs leading-relaxed text-slate-500">
                {providerInfo.steps.map((s, i) =>
                  i === 0 && providerInfo.keyUrl ? (
                    <li key={s}>
                      <button
                        type="button"
                        className="font-semibold text-brand-600 underline"
                        onClick={() => void openExternal(providerInfo.keyUrl!)}
                      >
                        {s}
                      </button>
                    </li>
                  ) : (
                    <li key={s}>{s}</li>
                  ),
                )}
              </ol>

              <TextField
                label={providerInfo.keyLabel ?? 'API key'}
                placeholder={providerInfo.keyPlaceholder}
                value={keyDraft}
                onChange={(e) => {
                  setKeyDraft(e.target.value)
                  setKeyTest(null)
                }}
                autoCapitalize="none"
              />
              <button
                type="button"
                disabled={testing || !keyDraft.trim()}
                onClick={() => void runKeyTest()}
                className="self-start text-xs font-semibold text-brand-600 disabled:opacity-40"
              >
                {testing ? 'Testing…' : '🔑 Test this key'}
              </button>
              {keyTest && (
                <p
                  className={`rounded-xl px-3 py-2 text-xs ${
                    keyTest.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                  }`}
                >
                  {keyTest.message}
                </p>
              )}
            </>
          ) : (
            <div className="rounded-xl bg-violet-50 px-3 py-2.5 text-xs leading-relaxed text-violet-800">
              <p className="font-semibold">
                No account, no key — builds run on Manticore's cloud.
              </p>
              <p className="mt-1">
                Each model costs <strong>{MESH3D_DIAMOND_COST} 💎</strong>. You have{' '}
                <strong>{diamondBalance(wallet)} 💎</strong>. Earn more from the
                Lucky Spin and level-ups — Pro drops diamonds monthly.
              </p>
            </div>
          )}

          <Button block onClick={saveSetup}>
            {!providerInfo.needsKey || keyDraft.trim() ? 'Save & start building' : 'Save'}
          </Button>
        </div>
      </Modal>
    </div>
  )
}
