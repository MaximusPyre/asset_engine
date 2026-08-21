import { Capacitor } from '@capacitor/core'
import { CapacitorUpdater } from '@capgo/capacitor-updater'

const OTA_ENDPOINT = 'https://manticore-ota.manticoreassetengine.workers.dev'

/**
 * Capgo OTA: mark current bundle healthy so auto-update can swap.
 * With autoUpdate: 'always', newer channel builds apply as soon as downloaded.
 */
export async function initOta(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return
  try {
    await CapacitorUpdater.notifyAppReady()
  } catch {
    // Plugin missing on older APKs — ignore.
  }
}

/** Current Capgo bundle version (or null on web / error). */
export async function getOtaBundleVersion(): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) return null
  try {
    const cur = await CapacitorUpdater.current()
    return cur.bundle?.version ?? null
  } catch {
    return null
  }
}

/** Channel version published on the OTA server. */
export async function fetchOtaChannelVersion(): Promise<string | null> {
  try {
    const res = await fetch(`${OTA_ENDPOINT}/api/channel`)
    if (!res.ok) return null
    const data = (await res.json()) as { channel?: { version?: string } | null }
    return data.channel?.version ?? null
  } catch {
    return null
  }
}

/**
 * Force a channel check: if newer, download + set + reload (best-effort).
 * Returns a short status string for UI.
 */
export async function checkAndApplyOta(): Promise<string> {
  if (!Capacitor.isNativePlatform()) {
    return 'OTA only runs in the Android app.'
  }
  try {
    const channel = await fetchOtaChannelVersion()
    if (!channel) return 'No OTA channel published yet.'

    const cur = await CapacitorUpdater.current()
    const current = cur.bundle?.version ?? 'builtin'
    if (current === channel) return `Already on ${channel}.`

    const latest = await CapacitorUpdater.getLatest()
    if (!latest?.url) {
      // Fallback: ask plugin to re-check via configured updateUrl path
      return `Channel is ${channel}; auto-update will apply shortly (current ${current}).`
    }
    const bundle = await CapacitorUpdater.download({
      url: latest.url,
      version: latest.version,
      checksum: latest.checksum,
    })
    await CapacitorUpdater.set({ id: bundle.id })
    await CapacitorUpdater.reload()
    return `Updated to ${latest.version}.`
  } catch (e) {
    return e instanceof Error ? e.message : 'Update check failed.'
  }
}
