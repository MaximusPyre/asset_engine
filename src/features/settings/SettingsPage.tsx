import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/db/database'
import { getPlatform } from '@/lib/platform'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import {
  CoinsIcon,
  DownloadIcon,
  ReportIcon,
  TrashIcon,
  UploadIcon,
} from '@/components/ui/Icon'
import { formatCurrency } from '@/lib/format'
import { useValuation } from '@/features/valuation/useValuation'
import { generateInventoryReport } from '@/features/reports/inventoryReport'
import { shareOrDownload } from '@/lib/labelRender'
import { createBackup, exportCsv, restoreBackup } from '@/features/backup/backup'
import { cn } from '@/lib/cn'

const APP_VERSION = '1.0.0'
const today = () => new Date().toISOString().slice(0, 10)

export function SettingsPage() {
  const [confirmClear, setConfirmClear] = useState(false)
  const [includePhotos, setIncludePhotos] = useState(true)
  const [reporting, setReporting] = useState(false)
  const [busy, setBusy] = useState<null | 'backup' | 'csv' | 'restore'>(null)
  const [pendingFile, setPendingFile] = useState<File | null>(null)
  const [restoreMsg, setRestoreMsg] = useState<string>()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const valuation = useValuation()

  const stats = useLiveQuery(async () => ({
    rooms: await db.rooms.count(),
    boxes: await db.boxes.count(),
    items: await db.items.count(),
  }))

  const handleBackup = async () => {
    setBusy('backup')
    try {
      const blob = await createBackup()
      await shareOrDownload(blob, `manticore-backup-${today()}.json`, 'Backup')
    } finally {
      setBusy(null)
    }
  }

  const handleCsv = async () => {
    setBusy('csv')
    try {
      const blob = await exportCsv()
      await shareOrDownload(blob, `manticore-inventory-${today()}.csv`, 'Inventory CSV')
    } finally {
      setBusy(null)
    }
  }

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) {
      setRestoreMsg(undefined)
      setPendingFile(file)
    }
  }

  const handleRestore = async () => {
    if (!pendingFile) return
    setBusy('restore')
    try {
      const result = await restoreBackup(pendingFile)
      setRestoreMsg(
        `Restored ${result.buildings} buildings, ${result.rooms} rooms, ${result.boxes} boxes, ${result.items} items.`,
      )
    } catch (err) {
      setRestoreMsg(err instanceof Error ? err.message : 'Restore failed.')
    } finally {
      setBusy(null)
      setPendingFile(null)
    }
  }

  const handleReport = async () => {
    setReporting(true)
    try {
      const blob = await generateInventoryReport({ includePhotos })
      await shareOrDownload(
        blob,
        `inventory-report-${new Date().toISOString().slice(0, 10)}.pdf`,
        'Inventory Report',
      )
    } finally {
      setReporting(false)
    }
  }

  const handleClear = async () => {
    await db.transaction('rw', db.rooms, db.boxes, db.items, async () => {
      await Promise.all([db.rooms.clear(), db.boxes.clear(), db.items.clear()])
    })
    setConfirmClear(false)
  }

  return (
    <>
      <TopBar title="Settings" subtitle="Manticore Asset Engine" />
      <div className="flex flex-col gap-5 p-4">
        <Card className="flex items-center gap-4 bg-gradient-to-br from-brand-600 to-brand-700 p-5 text-white">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/15">
            <CoinsIcon width={24} height={24} />
          </span>
          <div>
            <p className="text-xs text-brand-100">Estimated inventory value</p>
            <p className="text-3xl font-bold">
              {formatCurrency(valuation?.total ?? 0)}
            </p>
            <p className="text-xs text-brand-100">
              across {valuation?.pricedItems ?? 0} priced item
              {(valuation?.pricedItems ?? 0) === 1 ? '' : 's'}
            </p>
          </div>
        </Card>

        <Card className="divide-y divide-border">
          <Row label="Rooms" value={stats?.rooms ?? '-'} />
          <Row label="Boxes" value={stats?.boxes ?? '-'} />
          <Row label="Items" value={stats?.items ?? '-'} />
        </Card>

        <div className="flex flex-col gap-1.5">
          <h2 className="px-1 text-sm font-semibold tracking-wide text-slate-500 uppercase">
            Reports
          </h2>
          <Card className="flex flex-col gap-4 p-4">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                <ReportIcon width={22} height={22} />
              </span>
              <div>
                <p className="font-semibold text-slate-900">
                  Inventory report (PDF)
                </p>
                <p className="text-sm text-slate-500">
                  An insurance-ready document with your total valuation and every
                  room, box, item, and photo.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIncludePhotos((v) => !v)}
              className="flex items-center justify-between rounded-xl bg-surface-muted px-4 py-3 text-left"
            >
              <span className="text-sm font-medium text-slate-700">
                Include item photos
              </span>
              <span
                className={cn(
                  'relative h-6 w-11 rounded-full transition-colors duration-200',
                  includePhotos ? 'bg-brand-600' : 'bg-slate-300',
                )}
              >
                <span
                  className={cn(
                    'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-200',
                    includePhotos ? 'translate-x-[1.375rem]' : 'translate-x-0.5',
                  )}
                />
              </span>
            </button>
            <Button
              block
              disabled={reporting}
              leftIcon={<ReportIcon width={18} height={18} />}
              onClick={handleReport}
            >
              {reporting ? 'Building report…' : 'Generate inventory report'}
            </Button>
          </Card>
        </div>

        <div className="flex flex-col gap-1.5">
          <h2 className="px-1 text-sm font-semibold tracking-wide text-slate-500 uppercase">
            Backup &amp; restore
          </h2>
          <Card className="flex flex-col gap-3 p-4">
            <p className="text-sm text-slate-500">
              Everything is stored only on this device. Save a full backup
              (including photos) somewhere safe so you can recover if your phone
              is lost or replaced.
            </p>
            <Button
              block
              disabled={busy !== null}
              leftIcon={<DownloadIcon width={18} height={18} />}
              onClick={handleBackup}
            >
              {busy === 'backup' ? 'Preparing backup…' : 'Back up everything (with photos)'}
            </Button>
            <Button
              variant="secondary"
              block
              disabled={busy !== null}
              leftIcon={<DownloadIcon width={18} height={18} />}
              onClick={handleCsv}
            >
              {busy === 'csv' ? 'Exporting…' : 'Export inventory (CSV)'}
            </Button>
            <Button
              variant="secondary"
              block
              disabled={busy !== null}
              leftIcon={<UploadIcon width={18} height={18} />}
              onClick={() => fileInputRef.current?.click()}
            >
              Restore from backup
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={handleFilePicked}
            />
            {restoreMsg && (
              <p className="rounded-lg bg-surface-muted px-3 py-2 text-sm text-slate-600">
                {restoreMsg}
              </p>
            )}
          </Card>
        </div>

        <div className="flex flex-col gap-1.5">
          <h2 className="px-1 text-sm font-semibold tracking-wide text-slate-500 uppercase">
            Danger zone
          </h2>
          <Card className="flex flex-col gap-3 p-4">
            <Button
              variant="ghost"
              block
              className="text-red-600"
              leftIcon={<TrashIcon width={18} height={18} />}
              onClick={() => setConfirmClear(true)}
            >
              Clear all data
            </Button>
          </Card>
        </div>

        <Card className="divide-y divide-border">
          <Row label="Version" value={APP_VERSION} />
          <Row label="Platform" value={getPlatform()} />
        </Card>
      </div>

      <ConfirmDialog
        open={confirmClear}
        title="Clear all data?"
        message="Every building, room, box, and item will be permanently deleted from this device. This cannot be undone."
        confirmLabel="Delete everything"
        destructive
        onConfirm={handleClear}
        onCancel={() => setConfirmClear(false)}
      />

      <ConfirmDialog
        open={pendingFile !== null}
        title="Restore this backup?"
        message="This replaces ALL current data on this device with the contents of the backup file. Anything not in the backup will be lost."
        confirmLabel="Replace & restore"
        destructive
        onConfirm={handleRestore}
        onCancel={() => setPendingFile(null)}
      />
    </>
  )
}

function Row({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex items-center justify-between px-4 py-3.5">
      <span className="text-sm text-slate-600">{label}</span>
      <span className="font-medium text-slate-900">{value}</span>
    </div>
  )
}
