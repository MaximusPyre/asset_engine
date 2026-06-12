/**
 * Manticore 3D proxy — Cloudflare Worker.
 *
 * Fronts fal.ai's Hunyuan3D multi-view queue with OUR fal key so app users
 * never need their own account. The app charges diamonds per build; this
 * worker just relays:
 *
 *   POST /api/3d/submit      { front, back, left }  (data URIs)
 *   GET  /api/3d/status/:id  -> { status, url?, error? }
 *
 * Secrets (wrangler secret put …):
 *   FAL_KEY    — your fal.ai key ("id:secret")
 *   APP_SECRET — shared secret the app sends as X-MAE-App
 *
 * NOTE: the shared secret is an obfuscation gate, not real auth — anyone who
 * extracts it from the APK could burn credits. Before scaling, add Play
 * Integrity verification or per-user tokens, plus a Workers rate limiter.
 */

const FAL_SUBMIT = 'https://queue.fal.run/fal-ai/hunyuan3d/v2/multi-view'
const FAL_REQUESTS = 'https://queue.fal.run/fal-ai/hunyuan3d/requests'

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

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS })

    if (request.headers.get('X-MAE-App') !== env.APP_SECRET) {
      return json({ error: 'unauthorized' }, 401)
    }

    const url = new URL(request.url)
    const auth = { Authorization: `Key ${env.FAL_KEY}` }

    if (request.method === 'POST' && url.pathname === '/api/3d/submit') {
      const { front, back, left } = await request.json().catch(() => ({}))
      if (!front || !back || !left) {
        return json({ error: 'front, back and left images are required' }, 400)
      }
      const res = await fetch(FAL_SUBMIT, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          front_image_url: front,
          back_image_url: back,
          left_image_url: left,
          textured_mesh: true,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return json({ error: data.detail ?? 'submit failed' }, res.status)
      return json({ request_id: data.request_id })
    }

    const statusMatch = url.pathname.match(/^\/api\/3d\/status\/([\w-]+)$/)
    if (request.method === 'GET' && statusMatch) {
      const id = statusMatch[1]
      const res = await fetch(`${FAL_REQUESTS}/${id}/status`, { headers: auth })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return json({ error: data.detail ?? 'status failed' }, res.status)

      if (data.status !== 'COMPLETED') return json({ status: data.status })

      const resultRes = await fetch(`${FAL_REQUESTS}/${id}`, { headers: auth })
      const result = await resultRes.json().catch(() => ({}))
      const glbUrl = result?.model_mesh?.url
      if (!resultRes.ok || !glbUrl) {
        return json({ status: 'FAILED', error: 'generation produced no model' })
      }
      return json({ status: 'COMPLETED', url: glbUrl })
    }

    return json({ error: 'not found' }, 404)
  },
}
