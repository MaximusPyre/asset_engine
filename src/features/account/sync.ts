import { createBackupBytes, restoreBackup } from '@/features/backup/backup'
import { db } from '@/db/database'
import { downloadSyncSnapshot, uploadSyncSnapshot } from './cloudApi'
import { clearVaultDirty } from './vaultDirty'
import {
  readLocalSyncAt,
  readLocalSyncVersion,
  readSession,
  writeLocalSyncVersion,
  writeSession,
  type AccountSession,
} from './session'

export type SyncStatus = 'idle' | 'pulling' | 'pushing' | 'done' | 'error'

function deviceLabel(): string {
  const ua = navigator.userAgent
  if (/Android/i.test(ua)) return 'Android'
  if (/Windows/i.test(ua)) return 'Windows PC'
  if (/Mac/i.test(ua)) return 'Mac'
  if (/Linux/i.test(ua)) return 'Linux PC'
  return 'Browser'
}

async function isVaultEmpty(): Promise<boolean> {
  const [items, boxes, buildings] = await Promise.all([
    db.items.count(),
    db.boxes.count(),
    db.buildings.count(),
  ])
  return items + boxes + buildings === 0
}

/**
 * After sign-in: pull cloud snapshot if newer, otherwise push local data up.
 */
export async function reconcileSync(session: AccountSession): Promise<'pulled' | 'pushed' | 'noop'> {
  const localVersion = readLocalSyncVersion()
  const localAt = readLocalSyncAt()
  const cloud = session.sync

  if (cloud.version === 0 && localAt === 0) {
    if (await isVaultEmpty()) return 'noop'
    // Brand-new account on a device with local inventory — push up.
    const zip = await createBackupBytes().then(
      (b) => new Blob([b as BlobPart], { type: 'application/zip' }),
    )
    const meta = await uploadSyncSnapshot(zip, 0, deviceLabel(), session.token)
    writeLocalSyncVersion(meta.version, meta.updatedAt)
    writeSession({ ...session, sync: meta })
    clearVaultDirty()
    return 'pushed'
  }

  if (cloud.version > localVersion) {
    const { blob, version, updatedAt } = await downloadSyncSnapshot(session.token)
    await restoreBackup(new File([blob], 'manticore-sync.zip', { type: 'application/zip' }))
    writeLocalSyncVersion(version, updatedAt)
    writeSession({ ...session, sync: { ...session.sync, version, updatedAt } })
    clearVaultDirty()
    return 'pulled'
  }

  if (localAt > cloud.updatedAt || localVersion < cloud.version) {
    const zip = await createBackupBytes().then(
      (b) => new Blob([b as BlobPart], { type: 'application/zip' }),
    )
    const meta = await uploadSyncSnapshot(zip, cloud.version, deviceLabel(), session.token)
    writeLocalSyncVersion(meta.version, meta.updatedAt)
    writeSession({ ...session, sync: meta })
    clearVaultDirty()
    return 'pushed'
  }

  return 'noop'
}

/** Force upload local inventory to the cloud (Settings → Sync now). */
export async function pushSyncNow(): Promise<void> {
  const session = readSession()
  if (!session) throw new Error('not_signed_in')
  if (await isVaultEmpty()) throw new Error('vault_empty')
  const bytes = await createBackupBytes()
  const zip = new Blob([bytes as BlobPart], { type: 'application/zip' })
  const meta = await uploadSyncSnapshot(
    zip,
    session.sync.version,
    deviceLabel(),
    session.token,
  )
  writeLocalSyncVersion(meta.version, meta.updatedAt)
  writeSession({ ...session, sync: meta })
  clearVaultDirty()
}

/** If local vault is empty but cloud has a snapshot, restore it. */
export async function tryRecoverFromCloud(session: AccountSession): Promise<boolean> {
  if (session.sync.version <= 0) return false
  const [items, boxes, buildings] = await Promise.all([
    db.items.count(),
    db.boxes.count(),
    db.buildings.count(),
  ])
  if (items + boxes + buildings > 0) return false
  await pullSyncNow()
  return true
}

/** Force download cloud inventory (replaces local). */
export async function pullSyncNow(): Promise<void> {
  const session = readSession()
  if (!session) throw new Error('not_signed_in')
  const { blob, version, updatedAt } = await downloadSyncSnapshot(session.token)
  await restoreBackup(new File([blob], 'manticore-sync.zip', { type: 'application/zip' }))
  writeLocalSyncVersion(version, updatedAt)
  writeSession({ ...session, sync: { ...session.sync, version, updatedAt } })
  clearVaultDirty()
}

export function syncErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message === 'not_signed_in') {
    return 'Sign in to back up to the cloud.'
  }
  if (err instanceof Error && err.message === 'vault_empty') {
    return 'Nothing to back up yet — your vault is empty.'
  }
  if (err instanceof Error && err.message === 'empty') {
    return 'Backup upload failed — try again.'
  }
  if (err instanceof TypeError && /fetch/i.test(err.message)) {
    return 'Could not reach the cloud — check your connection.'
  }
  if (err instanceof Error && err.message === 'sync_conflict') {
    return 'Another device saved more recently. Pull from cloud or try again.'
  }
  if (err instanceof Error && err.message === 'no_snapshot') {
    return 'Nothing in the cloud yet — use Push to upload this device.'
  }
  const ae = err as { message?: string }
  if (ae?.message) return ae.message
  return 'Sync failed. Check your connection and try again.'
}
