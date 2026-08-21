/**
 * Manticore Print Station — Cloudflare Worker
 *
 * Pro users publish label manifests from the app; open this site on a PC,
 * enter the code, and print to a wired thermal printer via the browser.
 *
 *   POST /api/print-packs     body = PrintPack JSON  -> { code }  (X-MAE-App)
 *   GET  /api/print-packs/:code                      -> { pack }
 *   GET  /                         static print UI (public/)
 *
 * Bindings: PACKS (KV), APP_SECRET, ASSETS (static site)
 */

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const CODE_LENGTH = 6
const MAX_BYTES = 512 * 1024
const TTL_SECONDS = 24 * 60 * 60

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

function validPack(body) {
  return (
    body?.app === 'manticore-print-pack' &&
    Array.isArray(body.labels) &&
    body.labels.length > 0 &&
    body.labels.length <= 500 &&
    body.labels.every((l) => l?.code && l?.label)
  )
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS })

    const url = new URL(request.url)

    if (request.method === 'POST' && url.pathname === '/api/print-packs') {
      if (request.headers.get('X-MAE-App') !== env.APP_SECRET) {
        return json({ error: 'unauthorized' }, 401)
      }
      const raw = await request.text()
      if (raw.length > MAX_BYTES) return json({ error: 'pack too large' }, 413)
      let pack
      try {
        pack = JSON.parse(raw)
      } catch {
        return json({ error: 'invalid json' }, 400)
      }
      if (!validPack(pack)) return json({ error: 'invalid print pack' }, 400)

      for (let attempt = 0; attempt < 5; attempt++) {
        const code = newCode()
        if (await env.PACKS.get(code)) continue
        try {
          await env.PACKS.put(code, raw, { expirationTtl: TTL_SECONDS })
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          if (/limit exceeded/i.test(msg)) {
            return json({ error: 'print station busy — KV daily limit reached, try again tomorrow' }, 503)
          }
          throw err
        }
        return json({ code })
      }
      return json({ error: 'could not allocate a code, try again' }, 503)
    }

    const match = url.pathname.match(/^\/api\/print-packs\/([A-Z2-9]{4,8})$/i)
    if (request.method === 'GET' && match) {
      const stored = await env.PACKS.get(match[1].toUpperCase())
      if (!stored) return json({ error: 'not found' }, 404)
      return new Response(`{"pack":${stored}}`, {
        headers: { 'Content-Type': 'application/json', ...CORS },
      })
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request)
    }

    return json({ error: 'not found' }, 404)
  },
}
