/**
 * Manticore OTA — Capgo self-hosted update check + R2 web bundles.
 *
 * Capgo (@capgo/capacitor-updater) POSTs to /api/updates on launch.
 * Publish with: npm run ota:publish  (zips dist, uploads R2, sets channel)
 *
 *   POST /api/updates              Capgo auto-update probe
 *   GET  /bundles/:version.zip     public download
 *   GET  /api/channel              current production channel meta
 *   PUT  /api/channel              publish meta (Bearer PUBLISH_SECRET)
 *   PUT  /api/bundles/:version     upload zip body (Bearer PUBLISH_SECRET)
 *
 * Secrets: PUBLISH_SECRET
 * Binding: BUNDLES (R2)
 */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
}

const CHANNEL_KEY = 'channel/production.json'

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  })
}

function publishAuthed(request, env) {
  const h = request.headers.get('Authorization') ?? ''
  const m = /^Bearer\s+(.+)$/i.exec(h)
  return Boolean(env.PUBLISH_SECRET) && m && m[1].trim() === env.PUBLISH_SECRET
}

/** Compare semver-ish strings. Returns >0 if a>b. */
function cmpSemver(a, b) {
  const pa = String(a).replace(/^v/, '').split(/[.+-]/).map((x) => parseInt(x, 10) || 0)
  const pb = String(b).replace(/^v/, '').split(/[.+-]/).map((x) => parseInt(x, 10) || 0)
  const n = Math.max(pa.length, pb.length)
  for (let i = 0; i < n; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d) return d
  }
  return 0
}

async function readChannel(env) {
  const obj = await env.BUNDLES.get(CHANNEL_KEY)
  if (!obj) return null
  try {
    return await obj.json()
  } catch {
    return null
  }
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS })
    }

    const url = new URL(request.url)
    const path = url.pathname.replace(/\/+$/, '') || '/'

    try {
      if (path === '/' && request.method === 'GET') {
        return json({ service: 'manticore-ota', ok: true, channel: env.CHANNEL || 'production' })
      }

      if (path === '/api/channel' && request.method === 'GET') {
        const ch = await readChannel(env)
        return json({ channel: ch })
      }

      if (path === '/api/channel' && request.method === 'PUT') {
        if (!publishAuthed(request, env)) return json({ error: 'unauthorized' }, 401)
        const body = await request.json().catch(() => ({}))
        const version = String(body.version ?? '').trim()
        const checksum = String(body.checksum ?? '').trim()
        if (!version || !checksum) return json({ error: 'version_and_checksum_required' }, 400)
        const meta = {
          version,
          checksum,
          filename: `bundles/${version}.zip`,
          publishedAt: new Date().toISOString(),
          notes: body.notes ? String(body.notes).slice(0, 500) : null,
        }
        await env.BUNDLES.put(CHANNEL_KEY, JSON.stringify(meta), {
          httpMetadata: { contentType: 'application/json' },
        })
        return json({ ok: true, channel: meta })
      }

      const bundlePut = /^\/api\/bundles\/([0-9A-Za-z._+-]+)$/.exec(path)
      if (bundlePut && request.method === 'PUT') {
        if (!publishAuthed(request, env)) return json({ error: 'unauthorized' }, 401)
        const version = bundlePut[1]
        const bytes = await request.arrayBuffer()
        if (!bytes.byteLength) return json({ error: 'empty_body' }, 400)
        if (bytes.byteLength > 80 * 1024 * 1024) return json({ error: 'too_large' }, 413)
        const key = `bundles/${version}.zip`
        await env.BUNDLES.put(key, bytes, {
          httpMetadata: { contentType: 'application/zip' },
        })
        return json({ ok: true, key, bytes: bytes.byteLength })
      }

      const bundleGet = /^\/bundles\/([0-9A-Za-z._+-]+)\.zip$/.exec(path)
      if (bundleGet && request.method === 'GET') {
        const version = bundleGet[1]
        const obj = await env.BUNDLES.get(`bundles/${version}.zip`)
        if (!obj) return json({ error: 'not_found' }, 404)
        const headers = new Headers(CORS)
        headers.set('Content-Type', 'application/zip')
        headers.set('Cache-Control', 'public, max-age=300')
        headers.set('Content-Disposition', `attachment; filename="${version}.zip"`)
        return new Response(obj.body, { status: 200, headers })
      }

      // Capgo auto-update probe
      if (path === '/api/updates' && request.method === 'POST') {
        const info = await request.json().catch(() => ({}))
        const current =
          String(info.version_name || info.versionName || 'builtin').trim() || 'builtin'
        const ch = await readChannel(env)
        if (!ch?.version || !ch?.checksum) {
          return json({ message: 'No OTA channel published yet' })
        }
        if (current !== 'builtin' && cmpSemver(ch.version, current) <= 0) {
          // Already on channel version (or newer) — Capgo expects no url
          return json({ message: 'No update needed' })
        }
        const downloadUrl = `${url.origin}/bundles/${ch.version}.zip`
        return json({
          version: ch.version,
          url: downloadUrl,
          checksum: ch.checksum,
        })
      }

      return json({ error: 'not_found' }, 404)
    } catch (err) {
      return json(
        { error: 'server_error', detail: err instanceof Error ? err.message : String(err) },
        500,
      )
    }
  },
}
