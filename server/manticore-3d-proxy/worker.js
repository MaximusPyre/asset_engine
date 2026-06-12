/**
 * Manticore AI proxy — Cloudflare Worker.
 *
 * Fronts paid AI services with OUR keys so app users never need accounts.
 * The app charges diamonds per request; this worker just relays:
 *
 *   POST /api/3d/submit      { front, back, left }  (data URIs)
 *   GET  /api/3d/status/:id  -> { status, url?, error? }
 *   POST /api/appraise       { items: [{ id, name, notes?, quantity? }] }
 *                            -> { values: [{ id, value }] }
 *
 * Secrets (wrangler secret put …):
 *   FAL_KEY    — your fal.ai key ("id:secret")           [3D builds]
 *   OPENAI_KEY — your OpenAI API key ("sk-…")            [appraisals]
 *   APP_SECRET — shared secret the app sends as X-MAE-App
 *
 * NOTE: the shared secret is an obfuscation gate, not real auth — anyone who
 * extracts it from the APK could burn credits. Before scaling, add Play
 * Integrity verification or per-user tokens, plus a Workers rate limiter.
 */

const FAL_SUBMIT = 'https://queue.fal.run/fal-ai/hunyuan3d/v2/multi-view'
const FAL_REQUESTS = 'https://queue.fal.run/fal-ai/hunyuan3d/requests'
const OPENAI_CHAT = 'https://api.openai.com/v1/chat/completions'
const APPRAISE_MODEL = 'gpt-4o-mini'
const APPRAISE_MAX_ITEMS = 60

const APPRAISE_SYSTEM =
  'You are a secondhand-market appraiser. Estimate fair used resale value in USD ' +
  'for household items based on their names and notes. Be realistic: generic used ' +
  'goods are cheap; only known brands/models carry premiums. Respond ONLY with ' +
  'JSON: {"values": [{"id": "<item id>", "value": <number>}]}. Use 0 if an item ' +
  'is unidentifiable.'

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

    if (request.method === 'POST' && url.pathname === '/api/appraise') {
      const { items } = await request.json().catch(() => ({}))
      if (!Array.isArray(items) || items.length === 0) {
        return json({ error: 'items array is required' }, 400)
      }
      if (items.length > APPRAISE_MAX_ITEMS) {
        return json({ error: `max ${APPRAISE_MAX_ITEMS} items per request` }, 400)
      }

      const listing = items
        .map(
          (i) =>
            `- id: ${String(i.id).slice(0, 64)} | name: ${String(i.name ?? '').slice(0, 120)}` +
            (i.notes ? ` | notes: ${String(i.notes).slice(0, 120)}` : '') +
            (Number(i.quantity) > 1 ? ` | qty: ${Number(i.quantity)} (value PER UNIT)` : ''),
        )
        .join('\n')

      const res = await fetch(OPENAI_CHAT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.OPENAI_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: APPRAISE_MODEL,
          response_format: { type: 'json_object' },
          temperature: 0.2,
          messages: [
            { role: 'system', content: APPRAISE_SYSTEM },
            { role: 'user', content: `Appraise these items:\n${listing}` },
          ],
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        return json({ error: data.error?.message ?? 'appraisal failed' }, res.status)
      }
      try {
        const parsed = JSON.parse(data.choices?.[0]?.message?.content ?? '{}')
        return json({ values: Array.isArray(parsed.values) ? parsed.values : [] })
      } catch {
        return json({ error: 'model returned malformed JSON' }, 502)
      }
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
