import { useEffect, useState } from 'react'
import { createMesh3DTask, downloadGlb, pollMesh3DTask } from '@/features/scan3d/mesh3d'
import { forgeWorldPropFromPrompt } from '@/features/decor/decorPacks'
import { worldPlaceholdersRepo } from '@/db/repositories/worldPlaceholders'
import { wallPhotoPrompt } from '@/features/world/placeholderPrompts'
import {
  syncWorldAssetLocally,
  uploadWorldAsset,
} from '@/features/world/worldAssetsApi'
import { emitLoot } from '@/features/game/wallet'
import type { WorldPlaceholder } from '@/types'
import { Button } from '@/components/ui/Button'

interface ForgeSheetProps {
  placeholder: WorldPlaceholder | null
  buildingId: string
  onClose: () => void
  onForged: () => void
}

export function ForgeSheet({ placeholder, buildingId, onClose, onForged }: ForgeSheetProps) {
  const [prompt, setPrompt] = useState('')
  const [photo, setPhoto] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (placeholder) {
      setPrompt(placeholder.meshyPrompt)
      setPhoto(null)
      setError(null)
    }
  }, [placeholder])

  if (!placeholder) return null

  const runForge = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    await worldPlaceholdersRepo.update(placeholder.id, { status: 'generating', meshyPrompt: prompt })

    try {
      let glb: Blob
      if (photo) {
        const frames = [photo]
        const taskId = await createMesh3DTask(frames)
        await worldPlaceholdersRepo.update(placeholder.id, { taskId })
        let url: string | null = null
        for (let i = 0; i < 90; i++) {
          await new Promise((r) => setTimeout(r, 6000))
          const st = await pollMesh3DTask(taskId)
          if (st.status === 'SUCCEEDED' && st.glbUrl) {
            url = st.glbUrl
            break
          }
          if (st.status === 'FAILED') throw new Error(st.error ?? 'meshy_failed')
        }
        if (!url) throw new Error('timeout')
        glb = await downloadGlb(url)
      } else {
        glb = await forgeWorldPropFromPrompt(prompt)
      }

      let assetId: string | undefined
      try {
        const meta = await uploadWorldAsset({
          buildingId,
          kind: placeholder.kind,
          prompt,
          glb,
        })
        assetId = meta.id
        await syncWorldAssetLocally(meta, glb)
      } catch {
        const { worldAssetsRepo } = await import('@/db/repositories/worldPlaceholders')
        const saved = await worldAssetsRepo.upsert({
          buildingId,
          kind: placeholder.kind,
          prompt,
          model3d: glb,
        })
        assetId = saved.id
      }

      await worldPlaceholdersRepo.update(placeholder.id, {
        status: 'ready',
        worldAssetId: assetId,
      })
      emitLoot('✨ Asset forged!')
      onForged()
      onClose()
    } catch (e) {
      await worldPlaceholdersRepo.update(placeholder.id, { status: 'failed' })
      setError(e instanceof Error ? e.message : 'Forge failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="absolute inset-x-0 bottom-0 z-20 max-h-[70vh] overflow-y-auto rounded-t-3xl border border-cyan-500/30 bg-slate-950/95 p-4 shadow-2xl backdrop-blur-xl">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-cyan-400">Forge</p>
          <p className="text-lg font-bold text-white">{placeholder.kind}</p>
        </div>
        <button type="button" onClick={onClose} className="rounded-full bg-white/10 px-3 py-1 text-white">
          ✕
        </button>
      </div>

      <label className="mb-2 block text-xs font-semibold text-slate-400">Meshy prompt</label>
      <textarea
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        rows={3}
        className="mb-3 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-cyan-500/50"
      />

      <label className="mb-2 block text-xs font-semibold text-slate-400">
        Reference photo (optional — wall texture match)
      </label>
      <input
        type="file"
        accept="image/*"
        onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
        className="mb-3 w-full text-xs text-slate-400"
      />
      {photo && <p className="mb-2 text-xs text-cyan-300">Photo scan: {wallPhotoPrompt()}</p>}

      {error && <p className="mb-3 text-sm text-red-400">{error}</p>}

      <Button className="w-full" disabled={busy} onClick={() => void runForge()}>
        {busy ? '⏳ Forging…' : '✨ Generate with Meshy'}
      </Button>
    </div>
  )
}
