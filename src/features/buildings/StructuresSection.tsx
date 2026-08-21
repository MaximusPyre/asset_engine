import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { structuresRepo } from '@/db/repositories'
import { refineScanShape } from '@/features/mapping/refineScanShape'
import { ManticoreARScan, arAvailable, isArCancel } from '@/features/ar/arScanPlugin'
import { usePro } from '@/features/pro/ProContext'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { autoTileRect } from './layout'
import type { Building, Structure } from '@/types'

interface StructuresSectionProps {
  building: Building
}

/** Manage multiple AR-scanned footprints at one location. */
export function StructuresSection({ building }: StructuresSectionProps) {
  const { isPro, openPaywall } = usePro()
  const structures = useLiveQuery(
    () => structuresRepo.listByBuilding(building.id),
    [building.id],
  )
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [scanning, setScanning] = useState(false)
  const [scanMsg, setScanMsg] = useState<string | null>(null)

  if (!structures) return null

  const selected =
    structures.find((s) => s.id === selectedId) ??
    structures.find((s) => s.isMain) ??
    structures[0]

  const addStructure = async () => {
    const idx = structures.length
    await structuresRepo.create({
      buildingId: building.id,
      name: idx === 0 ? 'Main structure' : `Structure ${idx + 1}`,
      isMain: structures.length === 0,
      rect: autoTileRect(idx),
      mapWidth: building.mapWidth,
      mapHeight: building.mapHeight,
    })
  }

  const scanSelected = async () => {
    if (!selected) return
    if (!isPro) return openPaywall('ar-scan')
    setScanning(true)
    setScanMsg(null)
    try {
      const res = await ManticoreARScan.scanStructure()
      const refined = refineScanShape(res.points)
      const PAD = 0.04
      const SCALE = 100
      const points = refined.map((p) => ({
        x: PAD + p.x * (1 - 2 * PAD),
        y: PAD + p.y * (1 - 2 * PAD),
      }))
      await structuresRepo.update(selected.id, {
        mapWidth: Math.max(200, Math.round((res.widthMeters / (1 - 2 * PAD)) * SCALE)),
        mapHeight: Math.max(200, Math.round((res.depthMeters / (1 - 2 * PAD)) * SCALE)),
        shape: { kind: 'poly', points },
      })
      setScanMsg(
        `${selected.name} scanned ✓ ${res.widthMeters.toFixed(1)} m × ${res.depthMeters.toFixed(1)} m`,
      )
    } catch (err) {
      if (!isArCancel(err)) {
        setScanMsg(err instanceof Error ? err.message : 'Structure scan failed.')
      }
    } finally {
      setScanning(false)
    }
  }

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Structures
        </p>
        <Button size="sm" variant="secondary" onClick={() => void addStructure()}>
          + Add
        </Button>
      </div>
      <p className="text-xs leading-relaxed text-slate-500">
        Each structure is an AR-scanned footprint (house, garage, barn…). One is marked{' '}
        <strong>main</strong> for Manticore World walls and publishing.
      </p>

      <div className="flex flex-col gap-2">
        {structures.map((s) => (
          <StructureRow
            key={s.id}
            structure={s}
            selected={selected?.id === s.id}
            onSelect={() => setSelectedId(s.id)}
            onSetMain={() => void structuresRepo.setMain(s.id)}
            onRename={(name) => void structuresRepo.update(s.id, { name })}
          />
        ))}
      </div>

      {arAvailable() && selected && (
        <Button variant="secondary" block disabled={scanning} onClick={() => void scanSelected()}>
          {scanning
            ? 'Scanning…'
            : `📐 Scan ${selected.name}${isPro ? '' : ' · PRO'}`}
        </Button>
      )}
      {scanMsg && (
        <p
          className={`text-center text-xs font-medium ${
            scanMsg.includes('failed') ? 'text-red-700' : 'text-emerald-700'
          }`}
        >
          {scanMsg}
        </p>
      )}
    </Card>
  )
}

function StructureRow({
  structure,
  selected,
  onSelect,
  onSetMain,
  onRename,
}: {
  structure: Structure
  selected: boolean
  onSelect: () => void
  onSetMain: () => void
  onRename: (name: string) => void
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors ${
        selected ? 'border-brand-400 bg-brand-50' : 'border-border bg-white active:bg-surface-muted'
      }`}
    >
      <span className="text-xl">{structure.isMain ? '🏠' : '🏗️'}</span>
      <span className="min-w-0 flex-1">
        <input
          value={structure.name}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => onRename(e.target.value)}
          className="w-full truncate bg-transparent text-sm font-semibold text-slate-800 outline-none"
        />
        <span className="block text-[10px] text-slate-400">
          {structure.shape?.kind === 'poly' ? 'Scanned footprint' : 'Default rect — scan in AR'}
        </span>
      </span>
      {structure.isMain ? (
        <Badge>Main</Badge>
      ) : (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onSetMain()
          }}
          className="shrink-0 rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-600"
        >
          Set main
        </button>
      )}
    </button>
  )
}
