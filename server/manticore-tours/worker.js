/**
 * Manticore Tours — Cloudflare Worker (MMO Phase 1 backend).
 *
 * Stores published home tours in Workers KV and hands out 6-char visit
 * codes. Tours are privacy-safe by construction (the app strips items,
 * containers, values, and photos before upload).
 *
 *   POST /api/tours        body = TourFile JSON   -> { code }
 *   GET  /api/tours/:code                          -> { tour }
 *
 * Bindings / secrets:
 *   TOURS      — KV namespace (wrangler.toml)
 *   APP_SECRET — shared secret the app sends as X-MAE-App
 *
 * Tours expire after 180 days (KV TTL). Size-capped at 20 MB — fits the
 * 25 MB KV value limit with headroom; bigger tours travel as files.
 */

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // no 0/O/1/I/L
const CODE_LENGTH = 6
const MAX_BYTES = 20 * 1024 * 1024
const TTL_SECONDS = 180 * 24 * 60 * 60

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-MAE-App',
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  })
}

function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH))
  let code = ''
  for (const b of bytes) code += CODE_ALPHABET[b % CODE_ALPHABET.length]
  return code
}

/**
 * AdMob app-ads.txt, served publicly (BEFORE the app-secret gate — ad
 * exchange crawlers obviously don't send our header). For this to count,
 * the Play Store listing's "Website" field must point at this worker's
 * domain root (https://<worker>.workers.dev) so crawlers find
 * /app-ads.txt there.
 */
const APP_ADS_TXT = 'google.com, pub-3504189886208482, DIRECT, f08c47fec0942fa0\n'

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS })

    const publicUrl = new URL(request.url)
    if (request.method === 'GET' && publicUrl.pathname === '/app-ads.txt') {
      return new Response(APP_ADS_TXT, {
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      })
    }

    if (request.headers.get('X-MAE-App') !== env.APP_SECRET) {
      return json({ error: 'unauthorized' }, 401)
    }

    const url = new URL(request.url)

    if (request.method === 'POST' && url.pathname === '/api/tours') {
      const raw = await request.text()
      if (raw.length > MAX_BYTES) return json({ error: 'tour too large' }, 413)

      let tour
      try {
        tour = JSON.parse(raw)
      } catch {
        return json({ error: 'invalid tour' }, 400)
      }
      if (tour?.app !== 'manticore-tour' || !Array.isArray(tour.rooms) || tour.rooms.length === 0) {
        return json({ error: 'invalid tour' }, 400)
      }

      // Collision-checked code allocation (62^? no — 31^6 ≈ 887M codes).
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = newCode()
        if (await env.TOURS.get(code)) continue
        await env.TOURS.put(code, raw, { expirationTtl: TTL_SECONDS })
        return json({ code })
      }
      return json({ error: 'could not allocate a code, try again' }, 503)
    }

    const match = url.pathname.match(/^\/api\/tours\/([A-Z2-9]{4,8})$/i)
    if (request.method === 'GET' && match) {
      const stored = await env.TOURS.get(match[1].toUpperCase())
      if (!stored) return json({ error: 'not found' }, 404)
      return new Response(`{"tour":${stored}}`, {
        headers: { 'Content-Type': 'application/json', ...CORS },
      })
    }

    return json({ error: 'not found' }, 404)
  },
}
