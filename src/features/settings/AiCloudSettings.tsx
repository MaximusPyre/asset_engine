import { useState } from 'react'
import { Card } from '@/components/ui/Card'
import { TextField } from '@/components/ui/Field'
import { openExternal } from '@/lib/openExternal'
import {
  CLOUD_ENGINES,
  MESH3D_PROVIDERS,
  getCloudEngine,
  getMesh3DProvider,
  getProviderKey,
  setCloudEngine,
  setMesh3DProvider,
  setProviderKey,
  testProviderKey,
  type CloudEngine,
  type Mesh3DProvider,
} from '@/features/scan3d/mesh3d'
import { getAppraiserKey, setAppraiserKey } from '@/features/valuation/aiAppraise'
import {
  MESH3D_COST_BASE,
  MESH3D_COST_PRO,
  MESH3D_MESHY_COST_BASE,
  MESH3D_MESHY_COST_PRO,
  APPRAISE_ITEMS_PER_DIAMOND_BASE,
  APPRAISE_ITEMS_PER_DIAMOND_PRO,
} from '@/features/game/economy'

/**
 * Settings → AI & Cloud: where the advanced knobs live. Defaults need zero
 * setup (Manticore Cloud + diamonds); power users can plug their own
 * provider keys here and bypass diamond charges entirely.
 */
export function AiCloudSettings() {
  const [open, setOpen] = useState(false)
  const [provider, setProvider] = useState<Mesh3DProvider>(getMesh3DProvider)
  const [keyDraft, setKeyDraft] = useState(() => getProviderKey(getMesh3DProvider()))
  const [keyTest, setKeyTest] = useState<{ ok: boolean; message: string } | null>(null)
  const [testing, setTesting] = useState(false)
  const [openaiDraft, setOpenaiDraft] = useState(getAppraiserKey)
  const [engine, setEngine] = useState<CloudEngine>(getCloudEngine)
  const [savedMsg, setSavedMsg] = useState<string | null>(null)

  const providerInfo = MESH3D_PROVIDERS.find((p) => p.id === provider) ?? MESH3D_PROVIDERS[0]!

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

  const save = () => {
    setMesh3DProvider(provider)
    setCloudEngine(engine)
    if (providerInfo.needsKey) setProviderKey(provider, keyDraft)
    setAppraiserKey(openaiDraft)
    setSavedMsg('✓ Saved.')
    setTimeout(() => setSavedMsg(null), 2500)
  }

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold tracking-wide text-slate-500 uppercase">
        AI &amp; Cloud
      </h2>
      <Card className="flex flex-col gap-3 p-4">
        <p className="text-sm leading-relaxed text-slate-600">
          AI features run on <strong>Manticore Cloud</strong> by default — no
          accounts, no keys, charged in 💎 diamonds: 3D builds{' '}
          {MESH3D_COST_BASE} 💎 ({MESH3D_COST_PRO} 💎 Pro) on Hunyuan3D or{' '}
          {MESH3D_MESHY_COST_BASE} 💎 ({MESH3D_MESHY_COST_PRO} 💎 Pro) on
          Meshy, appraisals 1 💎 per {APPRAISE_ITEMS_PER_DIAMOND_BASE} items (
          {APPRAISE_ITEMS_PER_DIAMOND_PRO} with Pro).
        </p>

        {/* Cloud engine — which AI builds the mesh (engine sets the price). */}
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
            3D scan engine
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {CLOUD_ENGINES.map((e) => (
              <button
                key={e.id}
                type="button"
                onClick={() => {
                  setEngine(e.id)
                  setCloudEngine(e.id)
                }}
                className={`rounded-xl border px-3 py-2 text-left transition-colors ${
                  engine === e.id
                    ? 'border-violet-400 bg-violet-50'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <span className="block text-sm font-semibold text-slate-800">
                  {e.name}
                </span>
                <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">
                  {e.blurb}
                </span>
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="self-start text-xs font-semibold text-brand-600"
        >
          {open ? '▾ Hide advanced setup' : '▸ Advanced: bring your own API keys'}
        </button>

        {open && (
          <div className="flex flex-col gap-3 border-t border-border pt-3">
            {/* 3D provider */}
            <p className="text-xs font-bold uppercase tracking-wide text-slate-400">
              3D model provider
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

            {providerInfo.needsKey && (
              <>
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
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={testing || !keyDraft.trim()}
                    onClick={() => void runKeyTest()}
                    className="text-xs font-semibold text-brand-600 disabled:opacity-40"
                  >
                    {testing ? 'Testing…' : '🔑 Test this key'}
                  </button>
                  {providerInfo.keyUrl && (
                    <button
                      type="button"
                      onClick={() => void openExternal(providerInfo.keyUrl!)}
                      className="text-xs font-semibold text-slate-400 underline"
                    >
                      Get a key →
                    </button>
                  )}
                </div>
                {keyTest && (
                  <p
                    className={`rounded-xl px-3 py-2 text-xs ${
                      keyTest.ok
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {keyTest.message}
                  </p>
                )}
              </>
            )}

            {/* Appraiser key */}
            <p className="mt-1 text-xs font-bold uppercase tracking-wide text-slate-400">
              AI Appraiser
            </p>
            <TextField
              label="OpenAI API key (optional)"
              placeholder="sk-…"
              value={openaiDraft}
              onChange={(e) => setOpenaiDraft(e.target.value)}
              autoCapitalize="none"
              hint="Leave empty to use Manticore Cloud (diamonds). With a key, appraisals use your OpenAI account with web search enabled."
            />

            <button
              type="button"
              onClick={save}
              className="self-start rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white"
            >
              Save AI settings
            </button>
            {savedMsg && <p className="text-xs text-emerald-600">{savedMsg}</p>}
          </div>
        )}
      </Card>
    </section>
  )
}
