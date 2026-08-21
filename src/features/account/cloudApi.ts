import { CapacitorHttp } from '@capacitor/core'
import { isNativePlatform, isWebPlatform } from '@/lib/platform'
import { openExternal } from '@/lib/openExternal'
import { ACCOUNTS_ENDPOINT } from './config'
import { readSession, type AccountSession, type ServerWallet, type SyncMeta } from './session'

export class AccountError extends Error {}

interface AuthResponse {
  token: string
  user: AccountSession['user']
  wallet: ServerWallet
  sync: SyncMeta
}

async function parseJson(res: { status: number; data: unknown }): Promise<unknown> {
  if (typeof res.data === 'string') {
    try {
      return JSON.parse(res.data)
    } catch {
      return { error: res.data }
    }
  }
  return res.data
}

function bytesToBase64(bytes: ArrayBuffer): string {
  const u8 = new Uint8Array(bytes)
  let binary = ''
  const step = 0x8000
  for (let i = 0; i < u8.length; i += step) {
    binary += String.fromCharCode(...u8.subarray(i, i + step))
  }
  return btoa(binary)
}

function decodeNativeBinary(data: unknown): ArrayBuffer {
  if (data instanceof ArrayBuffer) return data
  if (typeof data === 'string') {
    return Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer
  }
  return new Uint8Array(data as number[]).buffer
}

export async function accountFetch(
  path: string,
  init: {
    method?: string
    body?: unknown
    headers?: Record<string, string>
    token?: string | null
    binary?: boolean
  } = {},
): Promise<Response> {
  const token = 'token' in init ? init.token : readSession()?.token ?? null
  const url = `${ACCOUNTS_ENDPOINT.replace(/\/$/, '')}${path}`
  const headers: Record<string, string> = { ...(init.headers ?? {}) }

  if (token) headers.Authorization = `Bearer ${token}`

  const method = init.method ?? 'GET'
  const binaryBody = init.body instanceof ArrayBuffer || init.body instanceof Blob

  if (init.body != null && !binaryBody) {
    headers['Content-Type'] = 'application/json'
  }

  if (isNativePlatform()) {
    let data: unknown
    if (binaryBody) {
      const raw =
        init.body instanceof Blob ? await init.body.arrayBuffer() : (init.body as ArrayBuffer)
      headers['X-MAE-Body'] = 'base64'
      if (!headers['Content-Type']) headers['Content-Type'] = 'application/zip'
      data = bytesToBase64(raw)
    } else if (init.body != null) {
      data = init.body
    }

    const res = await CapacitorHttp.request({
      url,
      method,
      headers,
      ...(data !== undefined ? { data } : {}),
      responseType: init.binary ? 'arraybuffer' : 'json',
    })

    if (init.binary) {
      const bytes = res.data ? decodeNativeBinary(res.data) : new ArrayBuffer(0)
      const syncVersion = (res.headers?.['X-Sync-Version'] ??
        res.headers?.['x-sync-version'] ??
        '0') as string
      const syncUpdated = (res.headers?.['X-Sync-Updated'] ??
        res.headers?.['x-sync-updated'] ??
        '0') as string
      return new Response(bytes, {
        status: res.status,
        headers: {
          'Content-Type': 'application/zip',
          'X-Sync-Version': String(syncVersion),
          'X-Sync-Updated': String(syncUpdated),
        },
      })
    }

    const parsed = await parseJson(res)
    return new Response(JSON.stringify(parsed), {
      status: res.status,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const res = await fetch(url, {
    method,
    headers,
    body:
      init.body instanceof ArrayBuffer || init.body instanceof Blob
        ? init.body
        : init.body != null
          ? JSON.stringify(init.body)
          : undefined,
  })
  return res
}

export async function signInWithCredential(credential: string): Promise<AccountSession> {
  const res = await accountFetch('/api/auth/google', {
    method: 'POST',
    body: { credential },
    token: null,
  })
  const data = (await res.json()) as AuthResponse & { error?: string }
  if (!res.ok) {
    throw new AccountError(data.error ?? 'Sign-in failed')
  }
  return {
    token: data.token,
    user: data.user,
    wallet: data.wallet,
    sync: data.sync,
  }
}

/** Open hosted sign-in in Chrome/Safari — shows the phone's Google account picker. */
export function getGoogleSignInUrl(returnTo?: string): string {
  const base = `${ACCOUNTS_ENDPOINT.replace(/\/$/, '')}/sign-in`
  if (!returnTo) return base
  return `${base}?return_to=${encodeURIComponent(returnTo)}`
}

export async function startGoogleSignInBrowser(): Promise<void> {
  const returnTo =
    isWebPlatform() && typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : undefined
  await openExternal(getGoogleSignInUrl(returnTo))
}

/** Finish sign-in after deep link `manticore://auth?pending=…`. */
export async function claimGoogleAuth(pending: string): Promise<AccountSession> {
  const res = await accountFetch('/api/auth/google/claim', {
    method: 'POST',
    body: { pending },
    token: null,
  })
  const data = (await res.json()) as AuthResponse & { error?: string }
  if (!res.ok) {
    throw new AccountError(data.error ?? 'Sign-in failed')
  }
  return {
    token: data.token,
    user: data.user,
    wallet: data.wallet,
    sync: data.sync,
  }
}

export async function fetchMe(token: string): Promise<AccountSession> {
  const res = await accountFetch('/api/auth/me', { token })
  const data = (await res.json()) as Omit<AuthResponse, 'token'> & { error?: string }
  if (!res.ok) throw new AccountError(data.error ?? 'Session expired')
  return { token, user: data.user, wallet: data.wallet, sync: data.sync }
}

export async function signOutRemote(token: string): Promise<void> {
  await accountFetch('/api/auth/logout', { method: 'POST', token })
}

export async function spendServerDiamonds(
  amount: number,
  token?: string,
): Promise<ServerWallet> {
  const res = await accountFetch('/api/wallet/spend', {
    method: 'POST',
    body: { amount },
    token,
  })
  const data = (await res.json()) as { wallet?: ServerWallet; error?: string }
  if (res.status === 402 || data.error === 'insufficient') {
    throw new AccountError('insufficient')
  }
  if (!res.ok) throw new AccountError(data.error ?? 'Spend failed')
  return data.wallet!
}

export async function grantServerDiamonds(
  amount: number,
  reason: string,
  idempotencyKey: string,
  token?: string,
): Promise<ServerWallet> {
  const res = await accountFetch('/api/wallet/grant', {
    method: 'POST',
    body: { amount, reason, idempotencyKey },
    token,
  })
  const data = (await res.json()) as { wallet?: ServerWallet; error?: string }
  if (!res.ok) throw new AccountError(data.error ?? 'Grant failed')
  return data.wallet!
}

export async function downloadSyncSnapshot(token?: string): Promise<{
  blob: Blob
  version: number
  updatedAt: number
}> {
  const res = await accountFetch('/api/sync', { token, binary: true })
  if (res.status === 404) throw new AccountError('no_snapshot')
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string }
    throw new AccountError(err.error ?? 'Download failed')
  }
  const version = Number(res.headers.get('X-Sync-Version') ?? 0)
  const updatedAt = Number(res.headers.get('X-Sync-Updated') ?? 0)
  const blob = await res.blob()
  return { blob, version, updatedAt }
}

export async function uploadSyncSnapshot(
  zip: Blob,
  localVersion: number,
  deviceLabel: string,
  token?: string,
): Promise<SyncMeta> {
  const buf = await zip.arrayBuffer()
  const res = await accountFetch('/api/sync', {
    method: 'PUT',
    token,
    body: buf,
    headers: {
      'Content-Type': 'application/zip',
      'If-Match': String(localVersion),
      'X-Device-Label': deviceLabel,
    },
  })
  const data = (await res.json()) as { sync?: SyncMeta; error?: string }
  if (res.status === 409) throw new AccountError('sync_conflict')
  if (!res.ok) throw new AccountError(data.error ?? 'Upload failed')
  return data.sync!
}
