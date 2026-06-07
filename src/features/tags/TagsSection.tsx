import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { tagsRepo } from '@/db/repositories'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { Modal } from '@/components/ui/Modal'
import { TextField } from '@/components/ui/Field'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { PlusIcon, ScanIcon, TagIcon, TrashIcon } from '@/components/ui/Icon'
import { isNativePlatform } from '@/lib/platform'
import { parseTagPayload } from '@/lib/qr'
import { scanQrCode, ScanError } from '@/features/scanner/scanner'
import { cn } from '@/lib/cn'
import { TAG_MATERIALS, tagMaterialEmoji, tagMaterialLabel } from './tagMeta'
import { isNfcSupported, readNfcTag, writeNfcTag, NfcError } from './nfc'
import { generateTagCode } from '@/lib/ids'
import type { Id, Tag, TagMaterial } from '@/types'

interface TagsSectionProps {
  containerId: Id
}

/** Physical tags bound to a container, with add / disable / remove controls. */
export function TagsSection({ containerId }: TagsSectionProps) {
  const navigate = useNavigate()
  const tags = useLiveQuery(() => tagsRepo.listForTarget('container', containerId), [containerId])
  const [adding, setAdding] = useState(false)
  const [removeTag, setRemoveTag] = useState<Tag | null>(null)

  const list = tags ?? []

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold tracking-wide text-slate-500 uppercase">
          Physical tags{list.length > 0 ? ` (${list.length})` : ''}
        </h2>
        <Button
          size="sm"
          variant="secondary"
          leftIcon={<PlusIcon width={16} height={16} />}
          onClick={() => setAdding(true)}
        >
          Add tag
        </Button>
      </div>

      {list.length === 0 ? (
        <Card className="flex flex-col gap-3 border-dashed p-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
              <TagIcon width={20} height={20} />
            </span>
            <p className="text-sm text-slate-500">
              No tag needed — you can already find this container by name, photo or
              search. Add a QR/NFC tag (or write its code on the box) when you want to
              open it with one scan.
            </p>
          </div>
          <Button
            size="sm"
            variant="ghost"
            className="self-start text-brand-600"
            onClick={() => navigate('/store')}
          >
            Browse tags
          </Button>
        </Card>
      ) : (
        <div className="flex flex-col gap-2">
          {list.map((tag) => (
            <Card key={tag.id} className="flex items-center gap-3 p-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-muted text-xl">
                {tagMaterialEmoji(tag.material)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-sm font-medium text-slate-900">
                  <span className="font-mono">{tag.code}</span>
                  {tag.status === 'disabled' && <Badge tone="warning">Disabled</Badge>}
                </p>
                <p className="truncate text-xs text-slate-500">
                  {tagMaterialLabel(tag.material)}
                  {tag.note ? ` · ${tag.note}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  tagsRepo.setStatus(tag.id, tag.status === 'active' ? 'disabled' : 'active')
                }
                className="rounded-lg px-2 py-1 text-xs font-medium text-slate-500 active:bg-surface-muted"
              >
                {tag.status === 'active' ? 'Disable' : 'Enable'}
              </button>
              <button
                type="button"
                aria-label="Remove tag"
                onClick={() => setRemoveTag(tag)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-red-500 active:bg-red-50"
              >
                <TrashIcon width={16} height={16} />
              </button>
            </Card>
          ))}
        </div>
      )}

      <AddTagModal
        open={adding}
        containerId={containerId}
        onClose={() => setAdding(false)}
      />

      <ConfirmDialog
        open={removeTag !== null}
        title="Remove this tag?"
        message={`Tag ${removeTag?.code ?? ''} will be unlinked from this container. The physical tag can be re-claimed by scanning it again.`}
        confirmLabel="Remove"
        destructive
        onConfirm={async () => {
          if (removeTag) await tagsRepo.remove(removeTag.id)
          setRemoveTag(null)
        }}
        onCancel={() => setRemoveTag(null)}
      />
    </section>
  )
}

function AddTagModal({
  open,
  containerId,
  onClose,
}: {
  open: boolean
  containerId: Id
  onClose: () => void
}) {
  const native = isNativePlatform()
  const [code, setCode] = useState('')
  const [note, setNote] = useState('')
  const [material, setMaterial] = useState<TagMaterial | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [nfcBusy, setNfcBusy] = useState<null | 'read' | 'write'>(null)
  const [nfcSupported, setNfcSupported] = useState(false)
  const [error, setError] = useState<string>()
  const [info, setInfo] = useState<string>()

  useEffect(() => {
    if (open) void isNfcSupported().then(setNfcSupported)
  }, [open])

  const reset = () => {
    setCode('')
    setNote('')
    setMaterial(undefined)
    setError(undefined)
    setInfo(undefined)
    setNfcBusy(null)
  }

  const close = () => {
    reset()
    onClose()
  }

  const handleScan = async () => {
    setError(undefined)
    try {
      const raw = await scanQrCode()
      if (raw == null) return
      const parsed = parseTagPayload(raw)
      if (!parsed) {
        setError('That QR code is not a Manticore tag.')
        return
      }
      setCode(parsed)
    } catch (err) {
      setError(err instanceof ScanError ? err.message : 'Scanning failed.')
    }
  }

  const handleNfcRead = async () => {
    setError(undefined)
    setInfo(undefined)
    setNfcBusy('read')
    try {
      const raw = await readNfcTag()
      if (raw == null) return
      const parsed = parseTagPayload(raw)
      if (!parsed) {
        setError('That NFC tag does not hold a Manticore code.')
        return
      }
      setCode(parsed)
      setMaterial((cur) => cur ?? 'nfc')
      setInfo('Read tag ' + parsed)
    } catch (err) {
      setError(err instanceof NfcError ? err.message : 'NFC read failed.')
    } finally {
      setNfcBusy(null)
    }
  }

  const handleNfcWrite = async () => {
    setError(undefined)
    setInfo(undefined)
    let value = parseTagPayload(code) ?? code.trim().toUpperCase()
    if (!/^MT-[A-Z0-9]+$/.test(value)) {
      // Generate a fresh code so a blank NFC tag can be programmed in one step.
      value = generateTagCode()
      setCode(value)
      setMaterial((cur) => cur ?? 'nfc')
    }
    setNfcBusy('write')
    try {
      await writeNfcTag(value)
      setInfo('Wrote ' + value + ' to the NFC tag. Tap "Add tag" to link it here.')
    } catch (err) {
      setError(err instanceof NfcError ? err.message : 'NFC write failed.')
    } finally {
      setNfcBusy(null)
    }
  }

  const submit = async () => {
    const parsed = parseTagPayload(code) ?? code.trim().toUpperCase()
    if (!/^MT-[A-Z0-9]+$/.test(parsed)) {
      setError('Enter a valid tag code (MT-XXXXXX).')
      return
    }
    setBusy(true)
    setError(undefined)
    try {
      await tagsRepo.claim({
        code: parsed,
        targetType: 'container',
        targetId: containerId,
        material,
        note: note.trim() || undefined,
      })
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add this tag.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={close} title="Add physical tag">
      <div className="flex flex-col gap-4">
        {native && (
          <div className="grid grid-cols-1 gap-2">
            <Button
              variant="secondary"
              block
              leftIcon={<ScanIcon width={18} height={18} />}
              onClick={handleScan}
              disabled={nfcBusy !== null}
            >
              Scan tag QR
            </Button>
            {nfcSupported && (
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="secondary"
                  leftIcon={<TagIcon width={18} height={18} />}
                  onClick={handleNfcRead}
                  disabled={nfcBusy !== null}
                >
                  {nfcBusy === 'read' ? 'Hold tag…' : 'Read NFC'}
                </Button>
                <Button
                  variant="secondary"
                  leftIcon={<TagIcon width={18} height={18} />}
                  onClick={handleNfcWrite}
                  disabled={nfcBusy !== null}
                >
                  {nfcBusy === 'write' ? 'Hold tag…' : 'Write NFC'}
                </Button>
              </div>
            )}
          </div>
        )}

        <TextField
          label="Tag code"
          placeholder="MT-XXXXXX"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoCapitalize="characters"
        />

        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-slate-700">Material (optional)</span>
          <div className="grid grid-cols-3 gap-2">
            {TAG_MATERIALS.map((m) => (
              <button
                key={m.value}
                type="button"
                onClick={() => setMaterial((cur) => (cur === m.value ? undefined : m.value))}
                className={cn(
                  'flex flex-col items-center gap-1 rounded-xl border-2 p-2 text-center transition-colors',
                  material === m.value
                    ? 'border-brand-500 bg-brand-50'
                    : 'border-border bg-white active:bg-surface-muted',
                )}
              >
                <span className="text-lg leading-none">{m.emoji}</span>
                <span className="text-[10px] font-medium text-slate-600">{m.label}</span>
              </button>
            ))}
          </div>
        </div>

        <TextField
          label="Note (optional)"
          placeholder="e.g. lid, side panel"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />

        {info && (
          <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{info}</p>
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}

        <Button block size="lg" disabled={busy || nfcBusy !== null || !code.trim()} onClick={submit}>
          {busy ? 'Adding…' : 'Add tag'}
        </Button>
      </div>
    </Modal>
  )
}
