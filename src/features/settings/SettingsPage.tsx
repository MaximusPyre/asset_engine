import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate } from 'react-router-dom'
import { db } from '@/db/database'
import { getPlatform } from '@/lib/platform'
import { TopBar } from '@/components/layout/TopBar'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import {
  CheckIcon,
  CoinsIcon,
  CrownIcon,
  DownloadIcon,
  LockIcon,
  ChevronRightIcon,
  HelpIcon,
  MapPinIcon,
  ReportIcon,
  TagIcon,
  TrashIcon,
  UploadIcon,
} from '@/components/ui/Icon'
import { formatCurrency } from '@/lib/format'
import { useValuation } from '@/features/valuation/useValuation'
import { generateInventoryReport } from '@/features/reports/inventoryReport'
import { exportInsurancePackage } from '@/features/insurance/exportPackage'
import { shareOrDownload } from '@/lib/labelRender'
import { createBackup, exportCsv, restoreBackup } from '@/features/backup/backup'
import { usePro } from '@/features/pro/ProContext'
import { ProCodeRedeem } from '@/features/pro/ProCodeRedeem'
import { ADS_ENABLED } from '@/features/pro/config'
import { useArrival } from '@/features/location/ArrivalDetectionProvider'
import { DebugToolsSection } from '@/features/settings/DebugToolsSection'
import { AiCloudSettings } from '@/features/settings/AiCloudSettings'
import { cn } from '@/lib/cn'

const APP_VERSION = '2.19.0'
const today = () => new Date().toISOString().slice(0, 10)

export function SettingsPage() {
  const navigate = useNavigate()
  const { isPro, price, busy: proBusy, restore, openPaywall, devOverride, setDevOverride } =
    usePro()
  const [confirmClear, setConfirmClear] = useState(false)
  const [includePhotos, setIncludePhotos] = useState(true)
  const [reporting, setReporting] = useState(false)
  const [reportMsg, setReportMsg] = useState<string | null>(null)
  const [insuring, setInsuring] = useState(false)
  const [insuranceMsg, setInsuranceMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState<null | 'backup' | 'csv' | 'restore'>(null)
  const [pendingFile, setPendingFile] = useState<File | null>(null)
  const [restoreMsg, setRestoreMsg] = useState<string>()
  const [showProCode, setShowProCode] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const {
    permissionMode,
    requestPermission,
    requestBackgroundPermission,
    refreshPermission,
    checkNow,
  } = useArrival()
  const valuation = useValuation()
  const isWeb = getPlatform() === 'web'

  const permissionLabel =
    permissionMode === 'full'
      ? 'Always — background arrivals on'
      : permissionMode === 'when_in_use'
        ? 'While using app'
        : permissionMode === 'denied'
          ? 'Denied — manual mode'
          : 'Not granted'

  const stats = useLiveQuery(async () => ({
    rooms: await db.rooms.count(),
    boxes: await db.boxes.count(),
    items: await db.items.count(),
  }))

  const handleBackup = async () => {
    if (!isPro) return openPaywall('backup')
    setBusy('backup')
    try {
      const blob = await createBackup()
      await shareOrDownload(blob, `manticore-backup-${today()}.json`, 'Backup')
    } finally {
      setBusy(null)
    }
  }

  const handleCsv = async () => {
    if (!isPro) return openPaywall('backup')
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
        `Restored ${result.buildings} buildings, ${result.rooms} rooms, ${result.boxes} containers, ${result.items} items.`,
      )
    } catch (err) {
      setRestoreMsg(err instanceof Error ? err.message : 'Restore failed.')
    } finally {
      setBusy(null)
      setPendingFile(null)
    }
  }

  const handleReport = async () => {
    if (!isPro) return openPaywall('report')
    setReporting(true)
    setReportMsg(null)
    try {
      const blob = await generateInventoryReport({ includePhotos })
      await shareOrDownload(
        blob,
        `inventory-report-${new Date().toISOString().slice(0, 10)}.pdf`,
        'Inventory Report',
      )
    } catch (err) {
      // User dismissing the share sheet is not a failure.
      const msg = err instanceof Error ? err.message : String(err)
      if (!/cancel/i.test(msg)) {
        setReportMsg(`Report failed: ${msg}`)
      }
    } finally {
      setReporting(false)
    }
  }

  const handleInsurance = async () => {
    if (!isPro) return openPaywall('insurance')
    setInsuring(true)
    setInsuranceMsg(null)
    try {
      const result = await exportInsurancePackage()
      setInsuranceMsg(
        `✅ Package exported: ${result.items} items, ${result.receipts} receipts, ` +
          `${result.savedFiles.length} files in Documents/Manticore.`,
      )
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (!/cancel/i.test(msg)) setInsuranceMsg(`Export failed: ${msg}`)
      else
        setInsuranceMsg('✅ Package saved to Documents/Manticore (share sheet dismissed).')
    } finally {
      setInsuring(false)
    }
  }

  const handleClear = async () => {
    await db.transaction(
      'rw',
      [db.buildings, db.rooms, db.boxes, db.items, db.arrivalEvents, db.fixtures],
      async () => {
        await Promise.all([
          db.buildings.clear(),
          db.rooms.clear(),
          db.boxes.clear(),
          db.items.clear(),
          db.arrivalEvents.clear(),
          db.fixtures.clear(),
        ])
      },
    )
    setConfirmClear(false)
  }

  return (
    <>
      <TopBar title="Settings" subtitle="Manticore Asset Engine" />
      <div className="flex flex-col gap-5 p-4">
        {isPro ? (
          <Card className="flex items-center gap-4 bg-gradient-to-br from-amber-500 to-amber-600 p-5 text-white">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/15">
              <CrownIcon width={24} height={24} />
            </span>
            <div className="flex-1">
              <p className="text-base font-bold">Manticore Pro</p>
              <p className="text-xs text-amber-50">
                All features unlocked. Thanks for your support!
              </p>
            </div>
            <CheckIcon width={22} height={22} />
          </Card>
        ) : (
          <Card className="flex flex-col gap-3 bg-gradient-to-br from-slate-800 to-slate-900 p-5 text-white">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-400/20 text-amber-300">
                <CrownIcon width={22} height={22} />
              </span>
              <div>
                <p className="text-base font-bold">Upgrade to Manticore Pro</p>
                <p className="text-xs text-slate-300">
                  {ADS_ENABLED ? 'Remove ads, unlock' : 'Unlock'} everything · one-time{' '}
                  {price}
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                className="flex-1 bg-amber-400 text-slate-900 hover:bg-amber-300"
                disabled={proBusy}
                onClick={() => openPaywall()}
              >
                Unlock Pro
              </Button>
              <Button
                variant="ghost"
                className="text-slate-200 hover:bg-white/10"
                disabled={proBusy}
                onClick={() => {
                  setShowProCode(true)
                  void restore()
                }}
              >
                Restore
              </Button>
            </div>
            {showProCode && (
              <div className="rounded-xl bg-white/10 p-3">
                <ProCodeRedeem compact />
              </div>
            )}
          </Card>
        )}

        {isPro ? (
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
        ) : (
          <button
            type="button"
            onClick={() => openPaywall('valuation')}
            className="flex w-full items-center gap-4 rounded-2xl bg-gradient-to-br from-brand-600 to-brand-700 p-5 text-left text-white"
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/15">
              <LockIcon width={24} height={24} />
            </span>
            <div>
              <p className="text-xs text-brand-100">Estimated inventory value</p>
              <p className="text-xl font-bold">Unlock with Pro</p>
              <p className="text-xs text-brand-100">
                See the total value of everything you own.
              </p>
            </div>
          </button>
        )}

        <Card className="divide-y divide-border">
          <button
            type="button"
            onClick={() => navigate('/guide')}
            className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors active:bg-surface-muted"
          >
            <HelpIcon width={20} height={20} className="shrink-0 text-brand-600" />
            <div className="min-w-0 flex-1">
              <p className="font-medium text-slate-900">Quick start guide</p>
              <p className="text-xs text-slate-500">
                How to mark boxes, scan written codes, and find things without tags
              </p>
            </div>
            <ChevronRightIcon className="shrink-0 text-slate-300" />
          </button>
        </Card>

        <Card className="divide-y divide-border">
          <div className="flex items-center gap-3 px-4 py-3.5">
            <MapPinIcon width={20} height={20} className="shrink-0 text-brand-600" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-slate-800">Location & arrival</p>
              <p className="text-xs text-slate-500">
                GPS detects when you enter a saved location ({permissionLabel}).
                Use &ldquo;I arrived&rdquo; on the Containers tab if GPS is off.
              </p>
            </div>
          </div>
          {!isWeb && permissionMode === 'when_in_use' && (
            <div className="px-4 py-3">
              <p className="text-xs text-slate-500">
                Location is set to &ldquo;While using app&rdquo;, so arrivals are only
                detected while the app is open. Choose{' '}
                <span className="font-semibold">&ldquo;Allow all the time&rdquo;</span> to
                get a notification the moment you arrive with bags to unload —
                even when the app is closed.
              </p>
              <Button
                size="sm"
                className="mt-2"
                onClick={() => void requestBackgroundPermission()}
              >
                Enable background arrivals
              </Button>
            </div>
          )}
          {!isWeb && permissionMode === 'full' && (
            <div className="flex items-center gap-2 px-4 py-3">
              <CheckIcon width={16} height={16} className="shrink-0 text-emerald-600" />
              <p className="text-xs text-slate-600">
                Background arrivals are on. You&rsquo;ll get a notification when you
                reach a saved location with bags to unload — even with the app
                closed.
              </p>
            </div>
          )}
          <div className="flex flex-wrap gap-2 px-4 py-3.5">
            {(permissionMode === 'denied' || permissionMode === 'unknown') && (
              <Button size="sm" variant="secondary" onClick={() => void requestPermission()}>
                Enable location
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => void refreshPermission()}>
              Refresh status
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void checkNow()}>
              Check GPS now
            </Button>
          </div>
        </Card>

        <Card className="divide-y divide-border">
          <Row label="Rooms" value={stats?.rooms ?? '-'} />
          <Row label="Containers" value={stats?.boxes ?? '-'} />
          <Row label="Items" value={stats?.items ?? '-'} />
        </Card>

        <button
          type="button"
          onClick={() => navigate('/store')}
          className="flex w-full items-center gap-4 rounded-2xl border border-border bg-gradient-to-br from-brand-600 to-brand-700 p-4 text-left text-white shadow-sm transition active:scale-[0.99]"
        >
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/15">
            <TagIcon width={24} height={24} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-base font-bold">Manticore Tags</p>
            <p className="text-xs text-brand-100">
              Durable QR &amp; NFC tags to make your world scannable.
            </p>
          </div>
          <ChevronRightIcon className="shrink-0 text-brand-100" />
        </button>

        <div className="flex flex-col gap-1.5">
          <h2 className="px-1 text-sm font-semibold tracking-wide text-slate-500 uppercase">
            Reports
          </h2>
          <Card className="flex flex-col gap-3 border-2 border-brand-200 p-4">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-xl text-white">
                🛡️
              </span>
              <div>
                <p className="font-semibold text-slate-900">Insurance Package</p>
                <p className="text-sm text-slate-500">
                  The whole vault in one export: room-by-room dossier with photos
                  &amp; receipts, every item&apos;s provenance log, lending history,
                  your house&apos;s digital twin, and a machine-readable evidence
                  file. House burns down? Send them this.
                </p>
              </div>
            </div>
            <Button
              block
              disabled={insuring}
              leftIcon={!isPro ? <LockIcon width={16} height={16} /> : undefined}
              onClick={handleInsurance}
            >
              {insuring ? 'Assembling package…' : '🛡️ Export Insurance Package'}
            </Button>
            {insuranceMsg && (
              <p
                className={cn(
                  'text-xs font-medium',
                  insuranceMsg.startsWith('✅') ? 'text-emerald-700' : 'text-red-600',
                )}
              >
                {insuranceMsg}
              </p>
            )}
          </Card>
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
                  room, container, item, and photo.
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
              leftIcon={
                isPro ? (
                  <ReportIcon width={18} height={18} />
                ) : (
                  <LockIcon width={16} height={16} />
                )
              }
              onClick={handleReport}
            >
              {reporting ? 'Building report…' : 'Generate inventory report'}
            </Button>
            {reportMsg && (
              <p className="text-xs font-medium text-red-600">{reportMsg}</p>
            )}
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
              leftIcon={
                isPro ? (
                  <DownloadIcon width={18} height={18} />
                ) : (
                  <LockIcon width={16} height={16} />
                )
              }
              onClick={handleBackup}
            >
              {busy === 'backup' ? 'Preparing backup…' : 'Back up everything (with photos)'}
            </Button>
            <Button
              variant="secondary"
              block
              disabled={busy !== null}
              leftIcon={
                isPro ? (
                  <DownloadIcon width={18} height={18} />
                ) : (
                  <LockIcon width={16} height={16} />
                )
              }
              onClick={handleCsv}
            >
              {busy === 'csv' ? 'Exporting…' : 'Export inventory (CSV)'}
            </Button>
            <Button
              variant="secondary"
              block
              disabled={busy !== null}
              leftIcon={
                isPro ? (
                  <UploadIcon width={18} height={18} />
                ) : (
                  <LockIcon width={16} height={16} />
                )
              }
              onClick={() =>
                isPro ? fileInputRef.current?.click() : openPaywall('backup')
              }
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

        <AiCloudSettings />

        <DebugToolsSection />

        <Card className="divide-y divide-border">
          <Row label="Version" value={APP_VERSION} />
          <Row label="Platform" value={getPlatform()} />
          <Row label="Plan" value={isPro ? 'Pro' : 'Free'} />
        </Card>

        {isWeb && (
          <button
            type="button"
            onClick={() => setDevOverride(!devOverride)}
            className="rounded-xl border border-dashed border-slate-300 px-4 py-2.5 text-xs text-slate-400"
          >
            [dev] {devOverride ? 'Disable' : 'Enable'} Pro override
          </button>
        )}
      </div>

      <ConfirmDialog
        open={confirmClear}
        title="Clear all data?"
        message="Every building, room, container, and item will be permanently deleted from this device. This cannot be undone."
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
