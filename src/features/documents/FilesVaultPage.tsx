import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { db } from '@/db/database'
import {
  digitalFilesRepo,
  digitalFoldersRepo,
  itemsRepo,
} from '@/db/repositories'
import type { DigitalFile, DigitalFolder, Id, Item } from '@/types'
import { TopBar } from '@/components/layout/TopBar'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Modal } from '@/components/ui/Modal'
import { TextField } from '@/components/ui/Field'
import { PageLoader } from '@/components/ui/Spinner'
import { useObjectUrl } from '@/lib/useObjectUrl'
import {
  fileEmoji,
  formatFileSize,
  isImageMime,
  itemKindLabel,
  scanDocumentPage,
} from './documentScanner'
import { displayNameFromFile, pickLocalFiles, pickedFileToScanResult } from './filePicker'
import { FileBlobThumb } from './FileBlobThumb'
import { isNativePlatform } from '@/lib/platform'
import { shareOrDownload } from '@/lib/labelRender'

type VaultTab = 'digital' | 'physical'

export function FilesVaultPage() {
  const [tab, setTab] = useState<VaultTab>('digital')
  const [folderId, setFolderId] = useState<Id | undefined>(undefined)
  const [newFolderOpen, setNewFolderOpen] = useState(false)
  const [folderName, setFolderName] = useState('')
  const [busy, setBusy] = useState(false)

  const folders = useLiveQuery(() => digitalFoldersRepo.list(), [])
  const files = useLiveQuery(() => digitalFilesRepo.list(), [])
  const items = useLiveQuery(() => db.items.toArray(), [])
  const containers = useLiveQuery(() => db.boxes.toArray(), [])

  const childFolders = useMemo(
    () => (folders ?? []).filter((f) => (folderId ? f.parentId === folderId : !f.parentId)),
    [folders, folderId],
  )
  const folderFiles = useMemo(
    () => (files ?? []).filter((f) => (folderId ? f.folderId === folderId : !f.folderId)),
    [files, folderId],
  )
  const physicalDocs = useMemo(
    () =>
      (items ?? []).filter(
        (it) => it.itemKind === 'document' || it.itemKind === 'digital' || it.fileBlob,
      ),
    [items],
  )

  const breadcrumb = useMemo(() => {
    if (!folderId || !folders) return []
    const trail: DigitalFolder[] = []
    let cur = folders.find((f) => f.id === folderId)
    while (cur) {
      trail.unshift(cur)
      cur = cur.parentId ? folders.find((f) => f.id === cur!.parentId) : undefined
    }
    return trail
  }, [folderId, folders])

  if (folders === undefined || files === undefined || items === undefined) {
    return <PageLoader />
  }

  const handleCreateFolder = async () => {
    if (!folderName.trim()) return
    await digitalFoldersRepo.create({ name: folderName.trim(), parentId: folderId })
    setFolderName('')
    setNewFolderOpen(false)
  }

  const handleScanToCloud = async () => {
    setBusy(true)
    try {
      const scan = await scanDocumentPage((folderFiles.length ?? 0) + 1)
      if (!scan) return
      await digitalFilesRepo.create({
        folderId,
        name: displayNameFromFile(scan),
        mimeType: scan.mimeType,
        size: scan.blob.size,
        blob: scan.blob,
        pageCount: scan.pageCount,
        ocrText: scan.ocrText,
      })
    } finally {
      setBusy(false)
    }
  }

  const handleUploadToCloud = async () => {
    setBusy(true)
    try {
      const picked = await pickLocalFiles({ multiple: true })
      for (const file of picked) {
        const scan = await pickedFileToScanResult(file)
        await digitalFilesRepo.create({
          folderId,
          name: displayNameFromFile(scan),
          mimeType: scan.mimeType,
          size: scan.blob.size,
          blob: scan.blob,
          pageCount: scan.pageCount,
          ocrText: scan.ocrText,
        })
      }
    } finally {
      setBusy(false)
    }
  }

  const resolveFilingBoxId = (): string | undefined => {
    const filing = (containers ?? []).find(
      (c) =>
        c.containerType === 'FILING_CABINET' ||
        c.containerType === 'FILE_BOX' ||
        c.containerType === 'BINDER' ||
        c.containerType === 'HANGING_FOLDER',
    )
    return filing?.id ?? (containers ?? [])[0]?.id
  }

  const addPhysicalFromScan = async (scan: Awaited<ReturnType<typeof scanDocumentPage>>) => {
    if (!scan) return
    const boxId = resolveFilingBoxId()
    if (!boxId) {
      alert('Create a container first (filing cabinet, file box, or binder).')
      return
    }
    await itemsRepo.create({
      boxId,
      name: displayNameFromFile(scan),
      quantity: 1,
      itemKind: scan.mimeType.startsWith('image/') ? 'document' : 'digital',
      assetMedium: scan.mimeType.startsWith('image/') ? 'physical' : 'digital',
      photo: isImageMime(scan.mimeType) ? scan.blob : undefined,
      fileBlob: scan.blob,
      fileName: scan.fileName,
      mimeType: scan.mimeType,
      pageCount: scan.pageCount,
      ocrText: scan.ocrText,
    })
  }

  const handleScanPhysical = async () => {
    setBusy(true)
    try {
      const scan = await scanDocumentPage(1, 'Physical')
      await addPhysicalFromScan(scan)
    } finally {
      setBusy(false)
    }
  }

  const handleUploadPhysical = async () => {
    setBusy(true)
    try {
      const picked = await pickLocalFiles({ multiple: true })
      for (const file of picked) {
        const scan = await pickedFileToScanResult(file)
        await addPhysicalFromScan(scan)
      }
    } finally {
      setBusy(false)
    }
  }

  const totalDigitalBytes = (files ?? []).reduce((s, f) => s + f.size, 0)

  return (
    <>
      <TopBar
        title="Files & documents"
        subtitle={`${files.length} digital · ${physicalDocs.length} physical · ${formatFileSize(totalDigitalBytes)}`}
        back
      />

      <div className="flex flex-col gap-4 p-4">
        <div className="flex gap-2 rounded-2xl bg-surface-muted p-1">
          {(
            [
              ['digital', '☁️ Digital cloud'],
              ['physical', '📄 Physical records'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex-1 rounded-xl px-3 py-2.5 text-xs font-semibold ${
                tab === id ? 'bg-white text-slate-900 shadow' : 'text-slate-500'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'digital' ? (
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <button type="button" onClick={() => setFolderId(undefined)} className="font-semibold text-brand-600">
                ☁️ Vault
              </button>
              {breadcrumb.map((f) => (
                <span key={f.id} className="flex items-center gap-2">
                  <span>/</span>
                  <button type="button" onClick={() => setFolderId(f.id)} className="font-semibold text-brand-600">
                    {f.name}
                  </button>
                </span>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => setNewFolderOpen(true)}>
                📁 New folder
              </Button>
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void handleUploadToCloud()}>
                {busy ? 'Uploading…' : '📤 Upload files'}
              </Button>
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void handleScanToCloud()}>
                {busy ? 'Working…' : isNativePlatform() ? '📷 Scan to cloud' : '📷 Add photo'}
              </Button>
            </div>

            <p className="text-xs text-slate-500">
              Upload PDFs, photos, and office files from your phone or computer — everything stays in
              your local vault and syncs with account backup.
            </p>

            {childFolders.length === 0 && folderFiles.length === 0 ? (
              <Card className="p-6 text-center text-sm text-slate-500">
                Your digital vault is empty. Create folders, upload files from this device, or scan a
                page — all platforms sync through your account backup.
              </Card>
            ) : (
              <div className="grid gap-2">
                {childFolders.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFolderId(f.id)}
                    className="flex items-center gap-3 rounded-2xl border border-border bg-white p-4 text-left active:bg-slate-50"
                  >
                    <span className="text-2xl">📁</span>
                    <div>
                      <p className="font-semibold text-slate-900">{f.name}</p>
                      <p className="text-xs text-slate-400">
                        {(files ?? []).filter((x) => x.folderId === f.id).length} files
                      </p>
                    </div>
                  </button>
                ))}
                {folderFiles.map((f) => (
                  <DigitalFileRow key={f.id} file={f} items={items ?? []} />
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            <p className="text-sm text-slate-600">
              Physical documents live in containers — filing cabinets, binders, file boxes — just
              like any other asset. Upload existing files or scan a page; works on phone and web.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy} onClick={() => void handleUploadPhysical()}>
                {busy ? 'Uploading…' : '📤 Upload files'}
              </Button>
              <Button variant="secondary" disabled={busy} onClick={() => void handleScanPhysical()}>
                {busy ? 'Working…' : isNativePlatform() ? '📷 Scan document' : '📷 Add photo'}
              </Button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Card className="p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Filing containers
                </p>
                <p className="mt-1 text-2xl font-bold text-slate-900">
                  {(containers ?? []).filter((c) =>
                    ['FILING_CABINET', 'FILE_BOX', 'BINDER', 'HANGING_FOLDER', 'DRAWER'].includes(
                      c.containerType,
                    ),
                  ).length}
                </p>
                <Link to="/containers/new" className="mt-2 inline-block text-xs font-semibold text-brand-600">
                  + Add filing cabinet
                </Link>
              </Card>
              <Card className="p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Document items
                </p>
                <p className="mt-1 text-2xl font-bold text-slate-900">{physicalDocs.length}</p>
              </Card>
            </div>
            {physicalDocs.length === 0 ? (
              <Card className="p-6 text-center text-sm text-slate-500">
                No physical documents yet. Scan a paper file or set an item&apos;s type to Document.
              </Card>
            ) : (
              <div className="grid gap-2">
                {physicalDocs.map((it) => (
                  <PhysicalDocRow key={it.id} item={it} containers={containers ?? []} />
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <Modal open={newFolderOpen} onClose={() => setNewFolderOpen(false)} title="New folder">
        <div className="flex flex-col gap-3 p-4">
          <TextField label="Folder name" value={folderName} onChange={(e) => setFolderName(e.target.value)} />
          <Button onClick={() => void handleCreateFolder()}>Create</Button>
        </div>
      </Modal>
    </>
  )
}

function DigitalFileRow({ file, items }: { file: DigitalFile; items: Item[] }) {
  const previewBlob = isImageMime(file.mimeType) ? file.blob : undefined
  const url = useObjectUrl(previewBlob)
  const linked = items.find((i) => i.linkedDigitalFileId === file.id || i.id === file.linkedItemId)
  return (
    <Card className="flex items-start gap-3 p-3">
      {url ? (
        <img src={url} alt="" className="h-14 w-14 rounded-lg object-cover" />
      ) : (
        <div className="flex h-14 w-14 items-center justify-center rounded-lg bg-slate-100 text-2xl">
          {fileEmoji(file.mimeType)}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold text-slate-900">{file.name}</p>
        <p className="text-xs text-slate-400">
          {formatFileSize(file.size)}
          {file.pageCount ? ` · ${file.pageCount} pg` : ''}
        </p>
        {file.ocrText && (
          <p className="mt-1 line-clamp-2 text-xs text-slate-500">{file.ocrText.slice(0, 120)}…</p>
        )}
        <div className="mt-1 flex flex-wrap gap-3">
          <button
            type="button"
            className="text-xs font-semibold text-brand-600"
            onClick={() =>
              void shareOrDownload(
                file.blob,
                file.name.includes('.') ? file.name : `${file.name}.bin`,
                file.name,
              )
            }
          >
            Open / download
          </button>
          {linked && (
            <Link to={`/items/${linked.id}`} className="text-xs font-semibold text-brand-600">
              Linked physical copy →
            </Link>
          )}
        </div>
      </div>
    </Card>
  )
}

function PhysicalDocRow({
  item,
  containers,
}: {
  item: Item
  containers: { id: string; label: string; code: string }[]
}) {
  const previewBlob =
    isImageMime(item.mimeType ?? item.fileBlob?.type) ? item.photo ?? item.fileBlob : undefined
  const url = useObjectUrl(previewBlob)
  const box = containers.find((c) => c.id === item.boxId)
  return (
    <Link
      to={`/items/${item.id}`}
      className="flex items-start gap-3 rounded-2xl border border-border bg-white p-3 text-left active:bg-slate-50"
    >
      {url ? (
        <img src={url} alt="" className="h-14 w-14 rounded-lg object-cover" />
      ) : (
        <FileBlobThumb blob={item.fileBlob} mimeType={item.mimeType} className="h-14 w-14 rounded-lg" />
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold text-slate-900">{item.name}</p>
        <p className="text-xs text-slate-400">
          {itemKindLabel(item.itemKind)}
          {box ? ` · ${box.label}` : ''}
        </p>
      </div>
    </Link>
  )
}
