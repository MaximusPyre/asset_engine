import { db } from '@/db/database'
import { createBackup } from '@/features/backup/backup'
import { buildBuildingTour } from '@/features/tours/tour'
import { saveToDevice, shareOrDownload } from '@/lib/labelRender'
import { buildInsurancePackage } from './insurancePackage'

export interface InsuranceExportResult {
  /** Human-readable locations of every file written to the device. */
  savedFiles: string[]
  items: number
  documented: number
  receipts: number
  totalValue: number
}

/**
 * Export the full Insurance Package:
 *  1. The HTML dossier (human-readable, printable, photos + receipts inline)
 *  2. A machine-readable full backup (every record, every blob)
 *  3. A digital-twin tour file per building (the 3D house snapshot)
 *
 * Everything is written to Documents/Manticore, then the dossier is offered
 * via the share sheet so it can go straight to an email or claims portal.
 */
export async function exportInsurancePackage(): Promise<InsuranceExportResult> {
  const date = new Date().toISOString().slice(0, 10)
  const savedFiles: string[] = []

  const pkg = await buildInsurancePackage()

  // 2) Machine-readable evidence: the full backup.
  try {
    const backup = await createBackup()
    const loc = await saveToDevice(backup, `Insurance_Evidence_${date}.json`)
    if (loc) savedFiles.push(loc)
  } catch (err) {
    console.warn('[insurance] backup export failed', err)
  }

  // 3) Every 3D scan as a standalone GLB — the actual digital objects.
  try {
    const [boxes, fixtures] = await Promise.all([
      db.boxes.toArray(),
      db.fixtures.toArray(),
    ])
    const safe = (s: string) => s.replace(/[^a-z0-9]+/gi, '_').slice(0, 40) || 'model'
    for (const b of boxes) {
      if (!b.model3d) continue
      const loc = await saveToDevice(b.model3d, `3D_${safe(b.label)}_${b.code}.glb`)
      if (loc) savedFiles.push(loc)
    }
    for (const f of fixtures) {
      if (!f.model3d) continue
      const loc = await saveToDevice(f.model3d, `3D_${safe(f.name)}_${f.id.slice(0, 6)}.glb`)
      if (loc) savedFiles.push(loc)
    }
  } catch (err) {
    console.warn('[insurance] 3D model export failed', err)
  }

  // 4) Digital twin: one tour file per building that has rooms.
  try {
    const buildings = await db.buildings.toArray()
    for (const b of buildings) {
      try {
        const tour = await buildBuildingTour(b.id)
        const blob = new Blob([JSON.stringify(tour)], { type: 'application/json' })
        const safe = b.name.replace(/[^a-z0-9]+/gi, '_').slice(0, 40) || 'building'
        const loc = await saveToDevice(blob, `Digital_Twin_${safe}_${date}.maetour.json`)
        if (loc) savedFiles.push(loc)
      } catch {
        // Buildings without rooms simply have no twin yet.
      }
    }
  } catch (err) {
    console.warn('[insurance] tour export failed', err)
  }

  // 1) The dossier last — shareOrDownload also saves it, then opens the sheet.
  await shareOrDownload(pkg.html, pkg.filename, 'Insurance Package')
  savedFiles.unshift(`Documents/Manticore/${pkg.filename}`)

  return {
    savedFiles,
    items: pkg.items,
    documented: pkg.documented,
    receipts: pkg.receipts,
    totalValue: pkg.totalValue,
  }
}
