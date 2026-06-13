/**
 * Manticore AI proxy — Cloudflare Worker.
 *
 * Fronts paid AI services with OUR keys so app users never need accounts.
 * The app charges diamonds per request; this worker just relays:
 *
 *   POST /api/3d/submit      { front, back, left, engine? }  (data URIs)
 *                            engine: 'fal' (default) | 'meshy'
 *   GET  /api/3d/status/:id  -> { status, url?, error? }
 *                            (ids returned by submit are prefixed: m- = Meshy)
 *   POST /api/decor/submit   { prompt }   -> { task_id }   [Meshy text-to-3D preview]
 *   POST /api/decor/refine   { task_id }  -> { task_id }   [Meshy texture refine]
 *   GET  /api/decor/status/:id -> { status, url?, error? }
 *   POST /api/appraise       { items: [{ id, name, notes?, quantity? }] }
 *                            -> { values: [{ id, value }] }
 *   POST /api/receipt-parse  { text }  (OCR text from the device)
 *                            -> { merchant?, date?, total?, items: [{ name, quantity, price }] }
 *
 * Secrets (wrangler secret put …):
 *   FAL_KEY    — your fal.ai key ("id:secret")           [3D builds]
 *   MESHY_KEY  — your Meshy API key ("msy_…")            [3D builds + decor packs]
 *   OPENAI_KEY — your OpenAI API key ("sk-…")            [appraisals]
 *   APP_SECRET — shared secret the app sends as X-MAE-App
 *
 * NOTE: the shared secret is an obfuscation gate, not real auth — anyone who
 * extracts it from the APK could burn credits. Two cost ceilings:
 *   1. Per-IP daily caps below (enabled by binding a KV namespace as RATE —
 *      see wrangler.toml). Without the binding the caps are skipped.
 *   2. Hard spend limits you set in the fal.ai / OpenAI dashboards.
 * Before scaling further, add Play Integrity verification or per-user tokens.
 */

/** Per-IP requests per UTC day. Submit is the expensive one (~$0.05+/call). */
const DAILY_LIMITS = { submit: 12, appraise: 30, receipt: 40, decor: 12 }

/**
 * Count + enforce a per-IP daily cap via KV. Fails OPEN (allows) when the
 * RATE binding is absent or KV errors — availability over strictness; the
 * provider dashboard spend limit is the final backstop.
 */
async function overLimit(env, request, bucket) {
  if (!env.RATE) return false
  try {
    const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown'
    const day = new Date().toISOString().slice(0, 10)
    const key = `${bucket}:${day}:${ip}`
    const used = Number((await env.RATE.get(key)) ?? 0)
    if (used >= DAILY_LIMITS[bucket]) return true
    await env.RATE.put(key, String(used + 1), { expirationTtl: 90_000 })
    return false
  } catch {
    return false
  }
}

const FAL_SUBMIT = 'https://queue.fal.run/fal-ai/hunyuan3d/v2/multi-view'
const FAL_REQUESTS = 'https://queue.fal.run/fal-ai/hunyuan3d/requests'
const MESHY_MULTI = 'https://api.meshy.ai/openapi/v1/multi-image-to-3d'
const MESHY_TEXT = 'https://api.meshy.ai/openapi/v2/text-to-3d'
const OPENAI_CHAT = 'https://api.openai.com/v1/chat/completions'
const APPRAISE_MODEL = 'gpt-4o-mini'
const APPRAISE_MAX_ITEMS = 60

const RECEIPT_MAX_CHARS = 8000

const RECEIPT_SYSTEM =
  'You extract structured data from retail receipt OCR text. The OCR is noisy: ' +
  'lines may be out of order, prices may detach from their items. Extract only ' +
  'PURCHASABLE PRODUCT line items — skip subtotals, tax, tips, change, loyalty ' +
  'points, card numbers and store addresses. Expand cryptic abbreviations into ' +
  'readable names when obvious (e.g. "GV WHL MLK" -> "Great Value Whole Milk"). ' +
  'Respond ONLY with JSON: {"merchant": "<store name or null>", "date": ' +
  '"<YYYY-MM-DD or null>", "total": <number or null>, "items": [{"name": ' +
  '"<readable name>", "quantity": <int >= 1>, "price": <unit price number or null>}]}. ' +
  'If the text is not a receipt, return {"items": []}.'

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

    const meshyAuth = { Authorization: `Bearer ${env.MESHY_KEY}` }

    if (request.method === 'POST' && url.pathname === '/api/3d/submit') {
      if (await overLimit(env, request, 'submit')) {
        return json({ error: 'daily limit reached — try again tomorrow' }, 429)
      }
      const { front, back, left, engine } = await request.json().catch(() => ({}))
      if (!front || !back || !left) {
        return json({ error: 'front, back and left images are required' }, 400)
      }

      if (engine === 'meshy') {
        if (!env.MESHY_KEY) return json({ error: 'Meshy engine not configured' }, 503)
        const res = await fetch(MESHY_MULTI, {
          method: 'POST',
          headers: { ...meshyAuth, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            image_urls: [front, back, left],
            should_texture: true,
            target_formats: ['glb'],
          }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          return json({ error: data.message ?? 'submit failed' }, res.status)
        }
        // Prefix so the status route knows which provider to poll.
        return json({ request_id: `m-${data.result}` })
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

    // Decor packs: Meshy text-to-3D (preview → refine, client-driven).
    if (request.method === 'POST' && url.pathname === '/api/decor/submit') {
      if (!env.MESHY_KEY) return json({ error: 'decor packs not configured' }, 503)
      if (await overLimit(env, request, 'decor')) {
        return json({ error: 'daily limit reached — try again tomorrow' }, 429)
      }
      const { prompt } = await request.json().catch(() => ({}))
      if (typeof prompt !== 'string' || prompt.trim().length < 3) {
        return json({ error: 'prompt is required' }, 400)
      }
      const res = await fetch(MESHY_TEXT, {
        method: 'POST',
        headers: { ...meshyAuth, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'preview',
          prompt: prompt.slice(0, 400),
          art_style: 'realistic',
          should_remesh: true,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return json({ error: data.message ?? 'submit failed' }, res.status)
      return json({ task_id: data.result })
    }

    if (request.method === 'POST' && url.pathname === '/api/decor/refine') {
      if (!env.MESHY_KEY) return json({ error: 'decor packs not configured' }, 503)
      const { task_id } = await request.json().catch(() => ({}))
      if (!task_id) return json({ error: 'task_id is required' }, 400)
      const res = await fetch(MESHY_TEXT, {
        method: 'POST',
        headers: { ...meshyAuth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'refine', preview_task_id: task_id }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return json({ error: data.message ?? 'refine failed' }, res.status)
      return json({ task_id: data.result })
    }

    const decorStatus = url.pathname.match(/^\/api\/decor\/status\/([\w-]+)$/)
    if (request.method === 'GET' && decorStatus) {
      if (!env.MESHY_KEY) return json({ error: 'decor packs not configured' }, 503)
      const res = await fetch(`${MESHY_TEXT}/${decorStatus[1]}`, { headers: meshyAuth })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return json({ error: data.message ?? 'status failed' }, res.status)
      if (data.status === 'SUCCEEDED') {
        return json({ status: 'COMPLETED', url: data.model_urls?.glb ?? null })
      }
      if (data.status === 'FAILED' || data.status === 'CANCELED') {
        return json({ status: 'FAILED', error: data.task_error?.message ?? 'generation failed' })
      }
      return json({ status: data.status === 'PENDING' ? 'IN_QUEUE' : 'IN_PROGRESS' })
    }

    if (request.method === 'POST' && url.pathname === '/api/receipt-parse') {
      if (await overLimit(env, request, 'receipt')) {
        return json({ error: 'daily limit reached — try again tomorrow' }, 429)
      }
      const { text } = await request.json().catch(() => ({}))
      if (typeof text !== 'string' || text.trim().length < 10) {
        return json({ error: 'text is required' }, 400)
      }

      const res = await fetch(OPENAI_CHAT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.OPENAI_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: APPRAISE_MODEL,
          response_format: { type: 'json_object' },
          temperature: 0,
          messages: [
            { role: 'system', content: RECEIPT_SYSTEM },
            { role: 'user', content: text.slice(0, RECEIPT_MAX_CHARS) },
          ],
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        return json({ error: data.error?.message ?? 'receipt parse failed' }, res.status)
      }
      try {
        const parsed = JSON.parse(data.choices?.[0]?.message?.content ?? '{}')
        return json({
          merchant: typeof parsed.merchant === 'string' ? parsed.merchant : null,
          date: typeof parsed.date === 'string' ? parsed.date : null,
          total: typeof parsed.total === 'number' ? parsed.total : null,
          items: Array.isArray(parsed.items) ? parsed.items : [],
        })
      } catch {
        return json({ error: 'model returned malformed JSON' }, 502)
      }
    }

    if (request.method === 'POST' && url.pathname === '/api/appraise') {
      if (await overLimit(env, request, 'appraise')) {
        return json({ error: 'daily limit reached — try again tomorrow' }, 429)
      }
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

      // Meshy-built models carry an "m-" prefix from submit.
      if (id.startsWith('m-')) {
        const res = await fetch(`${MESHY_MULTI}/${id.slice(2)}`, { headers: meshyAuth })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) return json({ error: data.message ?? 'status failed' }, res.status)
        if (data.status === 'SUCCEEDED') {
          const glbUrl = data.model_urls?.glb
          if (!glbUrl) return json({ status: 'FAILED', error: 'generation produced no model' })
          return json({ status: 'COMPLETED', url: glbUrl })
        }
        if (data.status === 'FAILED' || data.status === 'CANCELED') {
          return json({
            status: 'FAILED',
            error: data.task_error?.message ?? 'generation failed',
          })
        }
        return json({ status: data.status === 'PENDING' ? 'IN_QUEUE' : 'IN_PROGRESS' })
      }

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
