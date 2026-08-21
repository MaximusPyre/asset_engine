import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { roomsRepo } from '@/db/repositories'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { TextField } from '@/components/ui/Field'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { LockIcon } from '@/components/ui/Icon'
import { anchorQrDataUrl, encodeAnchorPayload } from '@/lib/qr'
import { uuid } from '@/lib/ids'
import { shareOrDownload } from '@/lib/labelRender'
import { isNfcSupported, writeNfcPayload, NfcError } from '@/features/tags/nfc'
import { usePro } from '@/features/pro/ProContext'
import type { Room, RoomAnchor } from '@/types'
import { useCompass } from './compass'

/**
 * Origin points manager (guided find): place ⚓ anchors on the floor plan,
 * print their QR labels (or program NFC tags), and optionally calibrate the
 * real-world direction so guidance can show a live compass arrow.
 */

interface AnchorsSectionProps {
  room: Room
  /** Parent enters map-tap placement mode with the pending anchor name. */
  onStartPlacing: (name: string) => void
  placingName: string | null
  onCancelPlacing: () => void
}

export function AnchorsSection({
  room,
  onStartPlacing,
  placingName,
  onCancelPlacing,
}: AnchorsSectionProps) {
  const navigate = useNavigate()
  const { isPro, openPaywall } = usePro()
  const anchors = room.anchors ?? []
  const [newName, setNewName] = useState('')
  const [qrAnchor, setQrAnchor] = useState<RoomAnchor | null>(null)
  const [calibrating, setCalibrating] = useState<RoomAnchor | null>(null)
  const [deleting, setDeleting] = useState<RoomAnchor | null>(null)
  const [nfcSupported, setNfcSupported] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    void isNfcSupported().then(setNfcSupported)
  }, [])

  const saveAnchors = async (next: RoomAnchor[]) => {
    await roomsRepo.update(room.id, { anchors: next })
  }

  const removeAnchor = async (anchor: RoomAnchor) => {
    await saveAnchors(anchors.filter((a) => a.id !== anchor.id))
  }

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between px-1">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
          ⚓ Origin points
        </h2>
        <span className="text-[10px] text-slate-400">guided find</span>
      </div>

      <Card className="flex flex-col gap-3 p-4">
        {anchors.length === 0 && !placingName && (
          <p className="text-sm text-slate-500">
            Stick a QR marker at a fixed spot (door frame, shelf corner). When
            you scan it, the app knows exactly where you stand — and can walk
            you straight to any container in this room.
          </p>
        )}

        {anchors.map((a) => (
          <div
            key={a.id}
            className="flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2"
          >
            <span className="text-lg">⚓</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-slate-900">{a.label}</p>
              <p className="text-[11px] text-slate-400">
                {a.headingDeg != null
                  ? `🧭 direction calibrated (${Math.round(a.headingDeg)}°)`
                  : 'direction not calibrated'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setQrAnchor(a)}
              className="rounded-lg border border-border bg-white px-2 py-1 text-xs font-semibold text-slate-600 active:bg-slate-100"
            >
              QR
            </button>
            <button
              type="button"
              onClick={() => setCalibrating(a)}
              className="rounded-lg border border-border bg-white px-2 py-1 text-xs font-semibold text-slate-600 active:bg-slate-100"
            >
              🧭
            </button>
            <button
              type="button"
              onClick={() => setDeleting(a)}
              className="rounded-lg border border-border bg-white px-2 py-1 text-xs font-semibold text-red-500 active:bg-red-50"
            >
              ✕
            </button>
          </div>
        ))}

        {placingName ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-300 bg-sky-50 px-3 py-2">
            <p className="text-sm font-medium text-sky-800">
              Tap the map where “{placingName}” physically is.
            </p>
            <Button size="sm" variant="secondary" onClick={onCancelPlacing}>
              Cancel
            </Button>
          </div>
        ) : (
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <TextField
                label="New origin point"
                placeholder="e.g. Door, Workbench"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </div>
            <Button
              size="sm"
              disabled={!newName.trim()}
              onClick={() => {
                onStartPlacing(newName.trim())
                setNewName('')
              }}
            >
              Place on map
            </Button>
          </div>
        )}

        {msg && <p className="text-xs text-emerald-600">{msg}</p>}

        {anchors.length > 0 && (
          <Button
            size="sm"
            variant="secondary"
            block
            leftIcon={isPro ? undefined : <LockIcon width={16} height={16} />}
            onClick={() =>
              isPro
                ? navigate(
                    `/print-station/share?anchors=${encodeURIComponent(
                      anchors.map((a) => `${room.id}:${a.id}`).join(','),
                    )}`,
                  )
                : openPaywall('label')
            }
          >
            Send all origin labels to PC print station
          </Button>
        )}
      </Card>

      {qrAnchor && (
        <AnchorQrModal
          room={room}
          anchor={qrAnchor}
          nfcSupported={nfcSupported}
          onClose={() => setQrAnchor(null)}
          onMessage={setMsg}
        />
      )}

      {calibrating && (
        <CalibrateModal
          anchor={calibrating}
          onClose={() => setCalibrating(null)}
          onSave={async (headingDeg) => {
            await saveAnchors(
              anchors.map((a) =>
                a.id === calibrating.id ? { ...a, headingDeg } : a,
              ),
            )
            setCalibrating(null)
            setMsg('Direction saved — guidance will show a live arrow here.')
          }}
        />
      )}

      <ConfirmDialog
        open={deleting != null}
        title="Remove origin point?"
        message={
          deleting
            ? `Remove "${deleting.label}"? Its printed QR label will stop working.`
            : ''
        }
        confirmLabel="Remove"
        onConfirm={() => {
          if (deleting) void removeAnchor(deleting)
          setDeleting(null)
        }}
        onCancel={() => setDeleting(null)}
      />
    </section>
  )
}

/** Build a fresh anchor; used by the parent when the map tap lands. */
export function makeAnchor(label: string, x: number, y: number): RoomAnchor {
  return { id: uuid(), label, x, y }
}

function AnchorQrModal({
  room,
  anchor,
  nfcSupported,
  onClose,
  onMessage,
}: {
  room: Room
  anchor: RoomAnchor
  nfcSupported: boolean
  onClose: () => void
  onMessage: (msg: string) => void
}) {
  const navigate = useNavigate()
  const { isPro, openPaywall } = usePro()
  const [dataUrl, setDataUrl] = useState<string | null>(null)
  const [writing, setWriting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void anchorQrDataUrl(room.id, anchor.id).then(setDataUrl)
  }, [room.id, anchor.id])

  const handleShare = async () => {
    if (!dataUrl) return
    try {
      const blob = await (await fetch(dataUrl)).blob()
      await shareOrDownload(
        blob,
        `origin-${anchor.label.replace(/\s+/g, '-').toLowerCase()}.png`,
        `Origin point: ${anchor.label}`,
      )
    } catch (err) {
      if (err instanceof Error && /cancel/i.test(err.message)) return
      setError('Could not share the QR image.')
    }
  }

  const handleNfcWrite = async () => {
    setWriting(true)
    setError(null)
    try {
      await writeNfcPayload(encodeAnchorPayload(room.id, anchor.id))
      onMessage(`NFC tag programmed for "${anchor.label}".`)
      onClose()
    } catch (err) {
      setError(err instanceof NfcError ? err.message : 'NFC write failed.')
    } finally {
      setWriting(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`⚓ ${anchor.label}`}>
      <div className="flex flex-col items-center gap-3">
        {dataUrl ? (
          <img
            src={dataUrl}
            alt={`QR for ${anchor.label}`}
            className="h-48 w-48 rounded-xl border border-border"
          />
        ) : (
          <div className="h-48 w-48 animate-pulse rounded-xl bg-slate-100" />
        )}
        <p className="text-center text-xs text-slate-500">
          Print or share this label and stick it at{' '}
          <span className="font-semibold">{anchor.label}</span> in {room.name}.
          Scanning it starts guidance from this exact spot.
        </p>
        {error && <p className="text-xs text-red-600">{error}</p>}
        <Button block onClick={handleShare} disabled={!dataUrl}>
          Share / save QR label
        </Button>
        <Button
          block
          variant="secondary"
          leftIcon={isPro ? undefined : <LockIcon width={16} height={16} />}
          onClick={() =>
            isPro
              ? navigate(
                  `/print-station/share?anchors=${encodeURIComponent(`${room.id}:${anchor.id}`)}`,
                )
              : openPaywall('label')
          }
        >
          Send to PC print station
        </Button>
        {nfcSupported && (
          <Button block variant="secondary" disabled={writing} onClick={handleNfcWrite}>
            {writing ? 'Hold a blank NFC tag to the phone…' : 'Program an NFC tag instead'}
          </Button>
        )}
      </div>
    </Modal>
  )
}

function CalibrateModal({
  anchor,
  onClose,
  onSave,
}: {
  anchor: RoomAnchor
  onClose: () => void
  onSave: (headingDeg: number) => void | Promise<void>
}) {
  const heading = useCompass()

  return (
    <Modal open onClose={onClose} title="Calibrate direction">
      <div className="flex flex-col gap-3">
        <p className="text-sm text-slate-600">
          Stand exactly at <span className="font-semibold">⚓ {anchor.label}</span>,
          hold your phone flat, and face the direction that matches the{' '}
          <span className="font-semibold">top edge of the map</span> as drawn.
        </p>
        <div className="flex items-center justify-center rounded-2xl bg-slate-50 py-6">
          {heading != null ? (
            <p className="text-4xl font-black tabular-nums text-brand-600">
              {Math.round(heading)}°
            </p>
          ) : (
            <p className="text-sm text-slate-400">
              Waiting for the compass… move the phone in a figure-8 if this
              doesn't appear.
            </p>
          )}
        </div>
        <Button
          block
          size="lg"
          disabled={heading == null}
          onClick={() => heading != null && onSave(heading)}
        >
          Set direction
        </Button>
        <p className="text-center text-[11px] text-slate-400">
          This unlocks the live arrow during guidance. You can redo it anytime.
        </p>
      </div>
    </Modal>
  )
}
