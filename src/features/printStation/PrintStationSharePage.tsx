import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Spinner } from '@/components/ui/Spinner'
import { containersRepo, roomsRepo } from '@/db/repositories'
import { usePro } from '@/features/pro/ProContext'
import type { Container, Room, RoomAnchor } from '@/types'
import { buildMixedPrintPack } from './buildPack'
import {
  printStationCloudEnabled,
  printStationUrl,
  publishPrintPack,
  PrintStationCloudError,
} from './cloud'

type AnchorEntry = { room: Room; anchor: RoomAnchor }

function parseAnchorPick(raw: string): { roomId: string; anchorId: string } | null {
  const sep = raw.indexOf(':')
  if (sep <= 0) return null
  return { roomId: raw.slice(0, sep), anchorId: raw.slice(sep + 1) }
}

/** Pro: pick containers and/or origin points on phone, publish code, print on PC. */
export function PrintStationSharePage() {
  const { isPro, openPaywall } = usePro()
  const [params] = useSearchParams()
  const preselectContainers = params.get('pick')?.split(',').filter(Boolean) ?? []
  const preselectAnchors = params.get('anchors')?.split(',').filter(Boolean) ?? []

  const [containers, setContainers] = useState<Container[]>([])
  const [rooms, setRooms] = useState<Room[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedContainers, setSelectedContainers] = useState<Set<string>>(new Set())
  const [selectedAnchors, setSelectedAnchors] = useState<Set<string>>(new Set())
  const [title, setTitle] = useState('Manticore labels')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [code, setCode] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [containerFilter, setContainerFilter] = useState('')
  const [anchorFilter, setAnchorFilter] = useState('')

  useEffect(() => {
    Promise.all([containersRepo.list(), roomsRepo.list()])
      .then(([list, roomList]) => {
        setContainers(list)
        setRooms(roomList)
        if (preselectContainers.length) {
          setSelectedContainers(
            new Set(preselectContainers.filter((id) => list.some((c) => c.id === id))),
          )
        }
        if (preselectAnchors.length) {
          const keys = new Set<string>()
          for (const raw of preselectAnchors) {
            const parsed = parseAnchorPick(raw)
            if (!parsed) continue
            const room = roomList.find((r) => r.id === parsed.roomId)
            if (room?.anchors?.some((a) => a.id === parsed.anchorId)) {
              keys.add(`${parsed.roomId}:${parsed.anchorId}`)
            }
          }
          if (keys.size) setSelectedAnchors(keys)
        }
      })
      .finally(() => setLoading(false))
  }, [preselectContainers.join(','), preselectAnchors.join(',')])

  const anchorEntries = useMemo(() => {
    const out: AnchorEntry[] = []
    for (const room of rooms) {
      for (const anchor of room.anchors ?? []) {
        out.push({ room, anchor })
      }
    }
    return out.sort((a, b) =>
      `${a.room.name}:${a.anchor.label}`.localeCompare(`${b.room.name}:${b.anchor.label}`),
    )
  }, [rooms])

  const filteredContainers = useMemo(() => {
    const q = containerFilter.trim().toLowerCase()
    if (!q) return containers
    return containers.filter(
      (c) => c.label.toLowerCase().includes(q) || c.code.toLowerCase().includes(q),
    )
  }, [containers, containerFilter])

  const filteredAnchors = useMemo(() => {
    const q = anchorFilter.trim().toLowerCase()
    if (!q) return anchorEntries
    return anchorEntries.filter(
      ({ room, anchor }) =>
        anchor.label.toLowerCase().includes(q) ||
        room.name.toLowerCase().includes(q),
    )
  }, [anchorEntries, anchorFilter])

  const toggleContainer = (id: string) => {
    setSelectedContainers((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleAnchor = (key: string) => {
    setSelectedAnchors((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const totalSelected = selectedContainers.size + selectedAnchors.size

  const publish = async () => {
    if (!isPro) {
      openPaywall('label')
      return
    }
    const pickedContainers = containers.filter((c) => selectedContainers.has(c.id))
    const pickedAnchors = anchorEntries.filter(({ room, anchor }) =>
      selectedAnchors.has(`${room.id}:${anchor.id}`),
    )
    if (!pickedContainers.length && !pickedAnchors.length) {
      setError('Select at least one container or origin point.')
      return
    }
    setBusy(true)
    setError(null)
    setMsg(null)
    try {
      const pack = await buildMixedPrintPack({
        containers: pickedContainers,
        anchors: pickedAnchors,
        title,
      })
      const newCode = await publishPrintPack(pack)
      setCode(newCode)
      setMsg('Code is live for 24 hours. Open the print station on your PC.')
    } catch (e) {
      setError(e instanceof PrintStationCloudError ? e.message : 'Could not publish.')
    } finally {
      setBusy(false)
    }
  }

  const copyCode = async () => {
    if (!code) return
    try {
      await navigator.clipboard.writeText(code)
      setMsg('Code copied!')
    } catch {
      setError('Copy the code manually.')
    }
  }

  const copyUrl = async () => {
    if (!code) return
    const url = printStationUrl(code)
    try {
      await navigator.clipboard.writeText(url)
      setMsg('Print station link copied — open on your PC.')
    } catch {
      setError('Copy the link manually.')
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <Spinner className="h-8 w-8" />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4 pb-8">
      <div>
        <h1 className="text-lg font-bold text-slate-900">Send labels to PC</h1>
        <p className="mt-1 text-sm leading-relaxed text-slate-600">
          Pick container labels and/or ⚓ origin-point QR codes here, get a code, then open the
          print station on your computer.
        </p>
      </div>

      {!isPro && (
        <Card className="border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
          Pro feature —{' '}
          <button type="button" className="font-semibold underline" onClick={() => openPaywall('label')}>
            upgrade to publish print codes
          </button>
        </Card>
      )}

      {code ? (
        <Card className="flex flex-col items-center gap-3 border-indigo-200 bg-gradient-to-br from-indigo-50 to-violet-50 p-5">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-indigo-600">
            Print code
          </p>
          <p className="font-mono text-3xl font-extrabold tracking-[0.35em] text-indigo-700">
            {code}
          </p>
          <p className="text-center text-xs text-slate-600">
            On your PC, open{' '}
            <a
              href={printStationUrl(code)}
              target="_blank"
              rel="noreferrer"
              className="break-all font-medium text-indigo-700 underline"
            >
              {printStationUrl(code)}
            </a>
          </p>
          <div className="flex w-full gap-2">
            <Button block variant="secondary" size="sm" onClick={() => void copyCode()}>
              📋 Copy code
            </Button>
            <Button block size="sm" onClick={() => void copyUrl()}>
              🔗 Copy PC link
            </Button>
          </div>
          <Button block variant="secondary" size="sm" disabled={busy} onClick={() => void publish()}>
            {busy ? '…' : '🔄 New code (same selection)'}
          </Button>
        </Card>
      ) : (
        <>
          <Card className="flex flex-col gap-3 p-4">
            <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Pack title
            </label>
            <input
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />

            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              📦 Container labels
            </p>
            <input
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              placeholder="Search containers…"
              value={containerFilter}
              onChange={(e) => setContainerFilter(e.target.value)}
            />
            <div className="flex justify-between text-xs text-slate-500">
              <span>{selectedContainers.size} selected</span>
              <button
                type="button"
                className="font-semibold text-indigo-600"
                onClick={() =>
                  setSelectedContainers(
                    selectedContainers.size === filteredContainers.length
                      ? new Set()
                      : new Set(filteredContainers.map((c) => c.id)),
                  )
                }
              >
                {selectedContainers.size === filteredContainers.length ? 'Clear' : 'Select all shown'}
              </button>
            </div>
            <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200">
              {filteredContainers.map((c) => (
                <label
                  key={c.id}
                  className="flex cursor-pointer items-center gap-3 border-b border-slate-100 px-3 py-2.5 last:border-0"
                >
                  <input
                    type="checkbox"
                    checked={selectedContainers.has(c.id)}
                    onChange={() => toggleContainer(c.id)}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{c.label}</p>
                    <p className="font-mono text-xs text-indigo-600">{c.code}</p>
                  </div>
                </label>
              ))}
              {!filteredContainers.length && (
                <p className="p-4 text-center text-sm text-slate-500">No containers match.</p>
              )}
            </div>

            <p className="pt-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
              ⚓ Origin point QR labels
            </p>
            <input
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              placeholder="Search origin points…"
              value={anchorFilter}
              onChange={(e) => setAnchorFilter(e.target.value)}
            />
            <div className="flex justify-between text-xs text-slate-500">
              <span>{selectedAnchors.size} selected</span>
              <button
                type="button"
                className="font-semibold text-indigo-600"
                onClick={() =>
                  setSelectedAnchors(
                    selectedAnchors.size === filteredAnchors.length
                      ? new Set()
                      : new Set(
                          filteredAnchors.map(({ room, anchor }) => `${room.id}:${anchor.id}`),
                        ),
                  )
                }
              >
                {selectedAnchors.size === filteredAnchors.length ? 'Clear' : 'Select all shown'}
              </button>
            </div>
            <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200">
              {filteredAnchors.map(({ room, anchor }) => {
                const key = `${room.id}:${anchor.id}`
                return (
                  <label
                    key={key}
                    className="flex cursor-pointer items-center gap-3 border-b border-slate-100 px-3 py-2.5 last:border-0"
                  >
                    <input
                      type="checkbox"
                      checked={selectedAnchors.has(key)}
                      onChange={() => toggleAnchor(key)}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">⚓ {anchor.label}</p>
                      <p className="truncate text-xs text-slate-500">{room.name}</p>
                    </div>
                  </label>
                )
              })}
              {!filteredAnchors.length && (
                <p className="p-4 text-center text-sm text-slate-500">
                  {anchorEntries.length === 0
                    ? 'No origin points yet — add them on a room map first.'
                    : 'No origin points match.'}
                </p>
              )}
            </div>

            <Button
              block
              disabled={busy || !printStationCloudEnabled() || !totalSelected}
              onClick={() => void publish()}
            >
              {busy ? 'Publishing…' : `🚀 Get print code (${totalSelected})`}
            </Button>
            {!printStationCloudEnabled() && (
              <p className="text-xs text-slate-500">Print station server not configured yet.</p>
            )}
          </Card>
        </>
      )}

      {error && <p className="text-xs text-red-700">{error}</p>}
      {msg && <p className="text-xs font-medium text-emerald-700">{msg}</p>}

      <p className="text-center text-xs text-slate-500">
        <Link to="/print-station" className="text-indigo-600 underline">
          Open print station (on PC) →
        </Link>
      </p>
    </div>
  )
}
