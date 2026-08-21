/**
 * Manticore Accounts — Cloudflare Worker.
 *
 * Google Sign-In, per-user cloud sync (R2), and server-authoritative 💎 wallets.
 * PC + phone share one account: inventory zip sync + diamond balance.
 *
 *   GET  /sign-in                             -> hosted Google button (native browser tab)
 *   POST /api/auth/google     { credential }  -> { token, user, wallet, sync }
 *   POST /api/auth/google/pending { credential } -> { redirect: manticore://auth?pending=… }
 *   POST /api/auth/google/claim { pending }   -> { token, user, wallet, sync }
 *   GET  /api/auth/me                         -> { user, wallet, sync }
 *   POST /api/auth/logout
 *   GET  /api/sync                            -> snapshot zip (or 404)
 *   PUT  /api/sync                            -> upload snapshot zip
 *   GET  /api/wallet                          -> { wallet }
 *   POST /api/wallet/spend      { amount }    -> { wallet }
 *   POST /api/wallet/grant      { amount, reason, idempotencyKey }  [IAP/monthly]
 *
 * Secrets: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, SESSION_SECRET (wrangler secret put …)
 * Bindings: DB (D1), SYNC (R2)
 */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, If-Match, X-Device-Label, X-MAE-Body',
}

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000
const PENDING_AUTH_TTL_MS = 15 * 60 * 1000
const MAX_SYNC_BYTES = 80 * 1024 * 1024

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  })
}

function uid() {
  const b = crypto.getRandomValues(new Uint8Array(16))
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
}

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Verify a Google ID token (GIS credential JWT). */
async function verifyGoogleCredential(credential, clientId) {
  const res = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`,
  )
  if (!res.ok) throw new Error('invalid_google_token')
  const data = await res.json()
  if (clientId && data.aud !== clientId) throw new Error('wrong_audience')
  if (Number(data.exp) * 1000 < Date.now()) throw new Error('token_expired')
  if (!data.sub || !data.email) throw new Error('incomplete_profile')
  return {
    sub: String(data.sub),
    email: String(data.email),
    name: data.name ? String(data.name) : null,
    picture: data.picture ? String(data.picture) : null,
  }
}

async function parseBearer(request) {
  const h = request.headers.get('Authorization') ?? ''
  const m = /^Bearer\s+(.+)$/i.exec(h)
  return m ? m[1].trim() : null
}

async function resolveSession(env, request) {
  const token = await parseBearer(request)
  if (!token) return null
  const hash = await sha256(token + env.SESSION_SECRET)
  const row = await env.DB.prepare(
    `SELECT s.user_id, s.expires_at, u.email, u.name, u.picture, u.google_sub
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?`,
  )
    .bind(hash)
    .first()
  if (!row || row.expires_at < Date.now()) return null
  return {
    userId: row.user_id,
    email: row.email,
    name: row.name,
    picture: row.picture,
    googleSub: row.google_sub,
  }
}

async function createSession(env, userId) {
  const token = uid() + uid()
  const hash = await sha256(token + env.SESSION_SECRET)
  const now = Date.now()
  await env.DB.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
  )
    .bind(hash, userId, now + SESSION_TTL_MS, now)
    .run()
  return token
}

async function deleteSession(env, request) {
  const token = await parseBearer(request)
  if (!token) return
  const hash = await sha256(token + env.SESSION_SECRET)
  await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(hash).run()
}

async function upsertUser(env, profile) {
  const existing = await env.DB.prepare('SELECT id FROM users WHERE google_sub = ?')
    .bind(profile.sub)
    .first()
  const now = Date.now()
  if (existing) {
    await env.DB.prepare(
      'UPDATE users SET email = ?, name = ?, picture = ?, updated_at = ? WHERE id = ?',
    )
      .bind(profile.email, profile.name, profile.picture, now, existing.id)
      .run()
    return existing.id
  }
  const id = uid()
  await env.DB.prepare(
    'INSERT INTO users (id, google_sub, email, name, picture, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(id, profile.sub, profile.email, profile.name, profile.picture, now, now)
    .run()
  // New accounts: zero diamonds — no free starter grant.
  await env.DB.prepare(
    'INSERT INTO wallets (user_id, diamonds, spent_diamonds, last_monthly_grant, updated_at) VALUES (?, 0, 0, ?, ?)',
  )
    .bind(id, '', now)
    .run()
  return id
}

async function getWallet(env, userId) {
  const row = await env.DB.prepare(
    'SELECT diamonds, spent_diamonds, last_monthly_grant, updated_at FROM wallets WHERE user_id = ?',
  )
    .bind(userId)
    .first()
  if (!row) {
    const now = Date.now()
    await env.DB.prepare(
      'INSERT INTO wallets (user_id, diamonds, spent_diamonds, last_monthly_grant, updated_at) VALUES (?, 0, 0, ?, ?)',
    )
      .bind(userId, '', now)
      .run()
    return { diamonds: 0, spentDiamonds: 0, lastMonthlyGrant: '', updatedAt: now }
  }
  return {
    diamonds: row.diamonds,
    spentDiamonds: row.spent_diamonds,
    lastMonthlyGrant: row.last_monthly_grant,
    updatedAt: row.updated_at,
  }
}

async function getSyncMeta(env, userId) {
  const row = await env.DB.prepare(
    'SELECT version, size_bytes, updated_at, device_label FROM sync_meta WHERE user_id = ?',
  )
    .bind(userId)
    .first()
  if (!row) return { version: 0, sizeBytes: 0, updatedAt: 0, deviceLabel: null }
  return {
    version: row.version,
    sizeBytes: row.size_bytes,
    updatedAt: row.updated_at,
    deviceLabel: row.device_label,
  }
}

function syncKey(userId) {
  return `users/${userId}/snapshot.zip`
}

function worldAssetKey(userId, assetId) {
  return `world-assets/${userId}/${assetId}.glb`
}

function worldAssetMetaKey(userId, assetId) {
  return `world-assets/${userId}/${assetId}.json`
}

/** Decode optional base64 zip bodies from Capacitor Android uploads. */
async function readSyncUploadBody(request) {
  let body = await request.arrayBuffer()
  if (request.headers.get('X-MAE-Body') === 'base64') {
    const text = new TextDecoder().decode(body).replace(/\s/g, '')
    body = Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer
  }
  return body
}

async function completeGoogleAuth(env, credential) {
  const clientId = env.GOOGLE_CLIENT_ID
  if (!clientId) throw new Error('google_not_configured')
  if (!env.SESSION_SECRET) throw new Error('session_not_configured')

  const profile = await verifyGoogleCredential(credential, clientId)
  const userId = await upsertUser(env, profile)
  const token = await createSession(env, userId)
  const wallet = await getWallet(env, userId)
  const sync = await getSyncMeta(env, userId)

  return {
    token,
    user: {
      id: userId,
      email: profile.email,
      name: profile.name,
      picture: profile.picture,
    },
    wallet,
    sync,
  }
}

async function storePendingAuth(env, payload) {
  const id = crypto.randomUUID()
  const expires = Date.now() + PENDING_AUTH_TTL_MS
  await env.DB.prepare('INSERT INTO pending_auth (id, payload, expires_at) VALUES (?, ?, ?)')
    .bind(id, JSON.stringify(payload), expires)
    .run()
  return id
}

async function claimPendingAuth(env, id) {
  const row = await env.DB.prepare('SELECT payload, expires_at FROM pending_auth WHERE id = ?')
    .bind(id)
    .first()
  if (!row || row.expires_at < Date.now()) {
    if (row) await env.DB.prepare('DELETE FROM pending_auth WHERE id = ?').bind(id).run()
    return null
  }
  // Keep until expiry so Android double-firing the deep link can reclaim safely.
  return JSON.parse(row.payload)
}

function googleRedirectUri(request) {
  const url = new URL(request.url)
  return `${url.origin}/api/auth/google/callback`
}

function encodeOAuthState(returnTo) {
  if (!returnTo) return ''
  return btoa(JSON.stringify({ returnTo }))
}

function decodeOAuthState(state) {
  if (!state) return null
  try {
    const parsed = JSON.parse(atob(state))
    return typeof parsed?.returnTo === 'string' ? parsed.returnTo : null
  } catch {
    return null
  }
}

/** Only allow http(s) returns to localhost or known app hosts. */
function isAllowedWebReturn(urlStr) {
  try {
    const u = new URL(urlStr)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false
    const host = u.hostname
    if (host === 'localhost' || host === '127.0.0.1') return true
    if (host.endsWith('.pages.dev') || host.endsWith('.workers.dev')) return true
    if (host.includes('manticore')) return true
    return false
  } catch {
    return false
  }
}

function redirectAfterAuth(pending, returnTo) {
  if (returnTo && isAllowedWebReturn(returnTo)) {
    const u = new URL(returnTo)
    u.searchParams.set('pending', pending)
    return Response.redirect(u.toString(), 302)
  }
  return Response.redirect(`manticore://auth?pending=${pending}`, 302)
}

async function exchangeGoogleCode(env, code, redirectUri) {
  if (!env.GOOGLE_CLIENT_SECRET) throw new Error('google_secret_not_configured')
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error_description || data.error || 'token_exchange_failed')
  if (!data.id_token) throw new Error('missing_id_token')
  return String(data.id_token)
}

function signInPageHtml(oauthReady, setupHint, returnTo) {
  const startQs = returnTo ? `?return_to=${encodeURIComponent(returnTo)}` : ''
  const body = oauthReady
    ? `<a class="btn" href="/api/auth/google/start${startQs}">Continue with Google</a>
       <p class="hint">Pick the Google account you want for cloud backup.</p>`
    : `<p class="warn">${setupHint}</p>`
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Sign in — Manticore Asset Engine</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 0; min-height: 100vh; display: flex;
      align-items: center; justify-content: center; background: #f8fafc; color: #0f172a; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 28px 24px;
      max-width: 360px; width: 100%; text-align: center; box-shadow: 0 8px 24px rgba(15,23,42,.06); }
    h1 { font-size: 1.125rem; margin: 0 0 8px; }
    p { font-size: 0.875rem; color: #64748b; margin: 0 0 20px; line-height: 1.45; }
    .hint { margin-top: 16px; margin-bottom: 0; font-size: 0.8125rem; }
    .warn { color: #b45309; margin-bottom: 0; }
    .btn { display: inline-flex; align-items: center; justify-content: center; min-height: 44px;
      padding: 0 20px; border-radius: 999px; border: 1px solid #cbd5e1; background: #fff;
      color: #0f172a; font-size: 0.9375rem; font-weight: 600; text-decoration: none; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Cloud backup sign-in</h1>
    <p>You will return to the Manticore app automatically after choosing an account.</p>
    ${body}
  </div>
</body>
</html>`
}

function signInErrorHtml(message) {
  const msg = JSON.stringify(message)
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sign-in failed</title></head>
<body style="font-family:system-ui,sans-serif;padding:24px;text-align:center">
  <h1>Sign-in failed</h1>
  <p id="m"></p>
  <p><a href="/sign-in">Try again</a></p>
  <script>document.getElementById('m').textContent=${msg}</script>
</body></html>`
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS })

    const url = new URL(request.url)

    try {
      if (request.method === 'GET' && url.pathname === '/sign-in') {
        const clientId = env.GOOGLE_CLIENT_ID
        if (!clientId) return json({ error: 'google_not_configured' }, 503)
        const oauthReady = Boolean(env.GOOGLE_CLIENT_SECRET)
        const setupHint = oauthReady
          ? 'Sign-in is temporarily unavailable.'
          : 'Operator: set GOOGLE_CLIENT_SECRET on the worker and add the OAuth redirect URI in Google Cloud Console (see OPERATOR-TODO §2c).'
        return new Response(signInPageHtml(oauthReady, setupHint, url.searchParams.get('return_to')), {
          headers: { 'Content-Type': 'text/html; charset=utf-8', ...CORS },
        })
      }

      if (request.method === 'GET' && url.pathname === '/api/auth/google/start') {
        const clientId = env.GOOGLE_CLIENT_ID
        if (!clientId || !env.GOOGLE_CLIENT_SECRET) {
          return json({ error: 'google_oauth_not_configured' }, 503)
        }
        const redirectUri = googleRedirectUri(request)
        const returnTo = url.searchParams.get('return_to')
        const state = encodeOAuthState(returnTo)
        const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth')
        authUrl.searchParams.set('client_id', clientId)
        authUrl.searchParams.set('redirect_uri', redirectUri)
        authUrl.searchParams.set('response_type', 'code')
        authUrl.searchParams.set('scope', 'openid email profile')
        authUrl.searchParams.set('access_type', 'online')
        authUrl.searchParams.set('prompt', 'select_account')
        if (state) authUrl.searchParams.set('state', state)
        return Response.redirect(authUrl.toString(), 302)
      }

      if (request.method === 'GET' && url.pathname === '/api/auth/google/callback') {
        const oauthErr = url.searchParams.get('error')
        if (oauthErr) {
          const desc = url.searchParams.get('error_description') || oauthErr
          return new Response(signInErrorHtml(desc), {
            status: 400,
            headers: { 'Content-Type': 'text/html; charset=utf-8', ...CORS },
          })
        }
        const code = url.searchParams.get('code')
        if (!code) {
          return new Response(signInErrorHtml('Missing authorization code.'), {
            status: 400,
            headers: { 'Content-Type': 'text/html; charset=utf-8', ...CORS },
          })
        }
        try {
          const redirectUri = googleRedirectUri(request)
          const idToken = await exchangeGoogleCode(env, code, redirectUri)
          const auth = await completeGoogleAuth(env, idToken)
          const pending = await storePendingAuth(env, auth)
          const returnTo = decodeOAuthState(url.searchParams.get('state'))
          return redirectAfterAuth(pending, returnTo)
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Sign-in failed'
          return new Response(signInErrorHtml(msg), {
            status: 400,
            headers: { 'Content-Type': 'text/html; charset=utf-8', ...CORS },
          })
        }
      }

      if (request.method === 'POST' && url.pathname === '/api/auth/google/pending') {
        if (!env.GOOGLE_CLIENT_ID) return json({ error: 'google_not_configured' }, 503)
        if (!env.SESSION_SECRET) return json({ error: 'session_not_configured' }, 503)
        let body
        try {
          body = await request.json()
        } catch {
          return json({ error: 'invalid_json' }, 400)
        }
        const credential = String(body?.credential ?? '').trim()
        if (!credential) return json({ error: 'missing_credential' }, 400)
        const auth = await completeGoogleAuth(env, credential)
        const pending = await storePendingAuth(env, auth)
        return json({ redirect: `manticore://auth?pending=${pending}` })
      }

      if (request.method === 'POST' && url.pathname === '/api/auth/google/claim') {
        let body
        try {
          body = await request.json()
        } catch {
          return json({ error: 'invalid_json' }, 400)
        }
        const pending = String(body?.pending ?? '').trim()
        if (!pending) return json({ error: 'missing_pending' }, 400)
        const auth = await claimPendingAuth(env, pending)
        if (!auth) return json({ error: 'pending_expired' }, 410)
        return json(auth)
      }

      if (request.method === 'POST' && url.pathname === '/api/auth/google') {
        let body
        try {
          body = await request.json()
        } catch {
          return json({ error: 'invalid_json' }, 400)
        }
        const credential = String(body?.credential ?? '').trim()
        if (!credential) return json({ error: 'missing_credential' }, 400)
        try {
          return json(await completeGoogleAuth(env, credential))
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'error'
          if (msg === 'google_not_configured') return json({ error: msg }, 503)
          if (msg === 'session_not_configured') return json({ error: msg }, 503)
          throw err
        }
      }

      if (request.method === 'GET' && url.pathname === '/api/auth/me') {
        const session = await resolveSession(env, request)
        if (!session) return json({ error: 'unauthorized' }, 401)
        const wallet = await getWallet(env, session.userId)
        const sync = await getSyncMeta(env, session.userId)
        return json({
          user: {
            id: session.userId,
            email: session.email,
            name: session.name,
            picture: session.picture,
          },
          wallet,
          sync,
        })
      }

      if (request.method === 'POST' && url.pathname === '/api/auth/logout') {
        await deleteSession(env, request)
        return json({ ok: true })
      }

      const session = await resolveSession(env, request)
      if (!session) return json({ error: 'unauthorized' }, 401)

      if (request.method === 'GET' && url.pathname === '/api/wallet') {
        return json({ wallet: await getWallet(env, session.userId) })
      }

      if (request.method === 'POST' && url.pathname === '/api/wallet/spend') {
        let body
        try {
          body = await request.json()
        } catch {
          return json({ error: 'invalid_json' }, 400)
        }
        const amount = Math.floor(Number(body?.amount))
        if (!Number.isFinite(amount) || amount <= 0) return json({ error: 'bad_amount' }, 400)

        const w = await getWallet(env, session.userId)
        const balance = w.diamonds - w.spentDiamonds
        if (balance < amount) return json({ error: 'insufficient', wallet: w }, 402)

        const now = Date.now()
        await env.DB.prepare(
          'UPDATE wallets SET spent_diamonds = spent_diamonds + ?, updated_at = ? WHERE user_id = ?',
        )
          .bind(amount, now, session.userId)
          .run()
        return json({ ok: true, wallet: await getWallet(env, session.userId) })
      }

      if (request.method === 'POST' && url.pathname === '/api/wallet/grant') {
        let body
        try {
          body = await request.json()
        } catch {
          return json({ error: 'invalid_json' }, 400)
        }
        const amount = Math.floor(Number(body?.amount))
        const reason = String(body?.reason ?? '')
        const idempotencyKey = String(body?.idempotencyKey ?? '').slice(0, 128)
        if (!Number.isFinite(amount) || amount <= 0) return json({ error: 'bad_amount' }, 400)
        if (!idempotencyKey) return json({ error: 'missing_idempotency' }, 400)

        const grantKey = `${session.userId}:${idempotencyKey}`
        const seen = await env.DB.prepare('SELECT 1 FROM grant_ledger WHERE idempotency_key = ?')
          .bind(grantKey)
          .first()
        if (seen) {
          return json({ ok: true, wallet: await getWallet(env, session.userId), duplicate: true })
        }

        const now = Date.now()
        if (reason === 'pro_monthly') {
          const month = new Date().toISOString().slice(0, 7)
          const w = await getWallet(env, session.userId)
          if (w.lastMonthlyGrant === month) {
            return json({ ok: true, wallet: w, duplicate: true })
          }
          await env.DB.prepare(
            'UPDATE wallets SET diamonds = diamonds + ?, last_monthly_grant = ?, updated_at = ? WHERE user_id = ?',
          )
            .bind(amount, month, now, session.userId)
            .run()
        } else {
          await env.DB.prepare(
            'UPDATE wallets SET diamonds = diamonds + ?, updated_at = ? WHERE user_id = ?',
          )
            .bind(amount, now, session.userId)
            .run()
        }

        await env.DB.prepare(
          'INSERT INTO grant_ledger (idempotency_key, user_id, amount, reason, created_at) VALUES (?, ?, ?, ?, ?)',
        )
          .bind(grantKey, session.userId, amount, reason, now)
          .run()

        return json({ ok: true, wallet: await getWallet(env, session.userId) })
      }

      if (request.method === 'GET' && url.pathname === '/api/sync') {
        const obj = await env.SYNC.get(syncKey(session.userId))
        if (!obj) return json({ error: 'no_snapshot' }, 404)
        const meta = await getSyncMeta(env, session.userId)
        return new Response(obj.body, {
          headers: {
            ...CORS,
            'Content-Type': 'application/zip',
            'X-Sync-Version': String(meta.version),
            'X-Sync-Updated': String(meta.updatedAt),
          },
        })
      }

      if (request.method === 'PUT' && url.pathname === '/api/sync') {
        const encoded = request.headers.get('X-MAE-Body') === 'base64'
        const len = Number(request.headers.get('Content-Length') ?? 0)
        if (!encoded && len > MAX_SYNC_BYTES) return json({ error: 'too_large' }, 413)

        const body = await readSyncUploadBody(request)
        if (body.byteLength > MAX_SYNC_BYTES) return json({ error: 'too_large' }, 413)
        if (body.byteLength < 10) return json({ error: 'empty' }, 400)

        const meta = await getSyncMeta(env, session.userId)
        const ifMatch = request.headers.get('If-Match')
        if (ifMatch != null && Number(ifMatch) !== meta.version) {
          return json({ error: 'conflict', sync: meta }, 409)
        }

        const nextVersion = meta.version + 1
        const now = Date.now()
        const deviceLabel = String(request.headers.get('X-Device-Label') ?? '').slice(0, 120)

        await env.SYNC.put(syncKey(session.userId), body, {
          httpMetadata: { contentType: 'application/zip' },
        })
        await env.DB.prepare(
          `INSERT INTO sync_meta (user_id, version, size_bytes, updated_at, device_label)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             version = excluded.version,
             size_bytes = excluded.size_bytes,
             updated_at = excluded.updated_at,
             device_label = excluded.device_label`,
        )
          .bind(session.userId, nextVersion, body.byteLength, now, deviceLabel || null)
          .run()

        return json({ ok: true, sync: await getSyncMeta(env, session.userId) })
      }

      if (request.method === 'GET' && url.pathname === '/api/world-assets') {
        const buildingId = url.searchParams.get('buildingId') ?? ''
        const prefix = `world-assets/${session.userId}/`
        const listed = await env.SYNC.list({ prefix })
        const assets = []
        for (const obj of listed.objects ?? []) {
          if (!obj.key.endsWith('.json')) continue
          const metaObj = await env.SYNC.get(obj.key)
          if (!metaObj) continue
          const meta = JSON.parse(await metaObj.text())
          if (buildingId && meta.buildingId !== buildingId) continue
          assets.push(meta)
        }
        return json({ assets })
      }

      if (request.method === 'GET' && url.pathname.startsWith('/api/world-assets/')) {
        const assetId = url.pathname.slice('/api/world-assets/'.length)
        if (!assetId || assetId.includes('/')) return json({ error: 'not_found' }, 404)
        const glb = await env.SYNC.get(worldAssetKey(session.userId, assetId))
        if (!glb) return json({ error: 'not_found' }, 404)
        return new Response(glb.body, {
          headers: {
            ...CORS,
            'Content-Type': 'model/gltf-binary',
          },
        })
      }

      if (request.method === 'POST' && url.pathname === '/api/world-assets') {
        const ct = request.headers.get('Content-Type') ?? ''
        if (!ct.includes('multipart/form-data')) {
          return json({ error: 'expected_multipart' }, 400)
        }
        const form = await request.formData()
        const buildingId = String(form.get('buildingId') ?? '')
        const kind = String(form.get('kind') ?? '')
        const prompt = String(form.get('prompt') ?? '')
        const file = form.get('file')
        if (!buildingId || !kind || !file || typeof file === 'string') {
          return json({ error: 'missing_fields' }, 400)
        }
        const assetId = String(form.get('id') ?? uid())
        const now = new Date().toISOString()
        const bytes = await file.arrayBuffer()
        if (bytes.byteLength > 25 * 1024 * 1024) return json({ error: 'too_large' }, 413)
        await env.SYNC.put(worldAssetKey(session.userId, assetId), bytes, {
          httpMetadata: { contentType: 'model/gltf-binary' },
        })
        const meta = {
          id: assetId,
          buildingId,
          kind,
          prompt,
          createdAt: now,
          updatedAt: now,
        }
        await env.SYNC.put(worldAssetMetaKey(session.userId, assetId), JSON.stringify(meta), {
          httpMetadata: { contentType: 'application/json' },
        })
        return json(meta)
      }

      return json({ error: 'not_found' }, 404)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'error'
      if (msg.startsWith('invalid_') || msg.startsWith('wrong_') || msg.startsWith('token_')) {
        return json({ error: msg }, 401)
      }
      return json({ error: 'server_error', detail: msg }, 500)
    }
  },
}
