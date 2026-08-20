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
 *   GET  /api/ebay/config    -> { configured, sandbox, clientId? }
 *   POST /api/ebay/oauth/start { state } -> { authUrl }
 *   GET  /api/ebay/oauth/callback?code=…  -> redirects manticore://ebay/oauth?pending=
 *   POST /api/ebay/oauth/claim { pending } -> tokens
 *   POST /api/ebay/policies  { refreshToken } -> policy lists
 *   POST /api/ebay/list      { refreshToken, sku, title, … } -> { listingUrl }
 *   POST /api/ebay/update-price { refreshToken, sku, listingUrl?, price } -> { price }
 *   POST /api/ebay/sync-images { refreshToken, sku, images } -> { imageCount }
 *   POST /api/ebay/delist    { refreshToken, sku?, listingUrl? } -> { withdrawn }
 *   GET  /api/resell/media/:id  -> staged listing photo (public)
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
const DAILY_LIMITS = { submit: 12, appraise: 30, receipt: 40, identify: 40, decor: 12 }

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
const OPENAI_RESPONSES = 'https://api.openai.com/v1/responses'
const APPRAISE_MODEL = 'gpt-4o-mini'
const APPRAISE_MAX_ITEMS = 60

const RECEIPT_MAX_CHARS = 8000

const IDENTIFY_SYSTEM =
  'You identify physical items in photos for a home inventory and resale app. ' +
  'Name the specific product (brand + model when visible). Notes should capture ' +
  'color, size, visible condition, or model numbers — never invent serial numbers. ' +
  'Value is fair used resale per unit in USD when you can estimate confidently; ' +
  'otherwise null. Use itemKind "food" only for groceries or packaged food. ' +
  'Respond ONLY with JSON: {"name": "<string>", "notes": "<string or null>", ' +
  '"value": <number or null>, "itemKind": "general" | "food"}. ' +
  'If the photo is unreadable or not a physical item, return {"name": ""}.'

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
  'You are a secondhand-market appraiser. For each item, use web search to find ' +
  'recent used/resale prices (eBay sold listings, Mercari, Facebook Marketplace, ' +
  'Reverb for gear, etc.). Estimate fair used resale value PER UNIT in USD based ' +
  'on what you find — not list/MSRP. Be realistic: generic used goods are cheap; ' +
  'only known brands/models carry premiums. Appraise EVERY item individually. ' +
  'Use believable price points ($3, $8, $12, $25, $140…), never the same round ' +
  'default for multiple items. Use 0 ONLY if unidentifiable after searching. ' +
  'Also estimate typical outbound shipping weight in pounds (weightLb) for each ' +
  'physical item — realistic packed weight for eBay (jewelry ~0.5 lb, books ~2 lb, ' +
  'small electronics ~1–3 lb, large gear higher). Round to one decimal.'

const FIXTURE_APPRAISE_SYSTEM =
  'You are a used-market appraiser for HOME FURNITURE, APPLIANCES, VEHICLES, and ' +
  'STRUCTURES (fixtures in a home inventory map). Search the web: eBay sold, Facebook ' +
  'Marketplace, KBB/Edmunds for vehicles (kind=car). Estimate fair used replacement ' +
  'value in USD per fixture. Appraise EVERY entry individually with distinct prices.'

const APPRAISE_ITEM_JSON_SCHEMA = {
  type: 'object',
  properties: {
    values: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          value: { type: 'number' },
          weightLb: { type: 'number' },
        },
        required: ['id', 'value', 'weightLb'],
        additionalProperties: false,
      },
    },
  },
  required: ['values'],
  additionalProperties: false,
}

const APPRAISE_FIXTURE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    values: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          value: { type: 'number' },
        },
        required: ['id', 'value'],
        additionalProperties: false,
      },
    },
  },
  required: ['values'],
  additionalProperties: false,
}

/** Pull assistant JSON text from an OpenAI Responses payload. */
function responsesOutputText(data) {
  if (typeof data.output_text === 'string' && data.output_text.trim()) {
    return data.output_text
  }
  for (const item of data.output ?? []) {
    if (item.type === 'message' && item.role === 'assistant') {
      for (const part of item.content ?? []) {
        if (part.type === 'output_text' && part.text) return part.text
      }
    }
  }
  return ''
}

const EBAY_SCOPES =
  'https://api.ebay.com/oauth/api_scope/sell.inventory https://api.ebay.com/oauth/api_scope/sell.account'

/** Normalize secrets and pick sandbox vs production (must match App ID environment). */
function ebayEnv(env) {
  const clientId = String(env.EBAY_CLIENT_ID || '').trim()
  const clientSecret = String(env.EBAY_CLIENT_SECRET || '').trim()
  const runame = String(env.EBAY_RUNAME || '').trim()
  const explicit = env.EBAY_SANDBOX
  const idLooksSandbox = /-SBX-/i.test(clientId)
  const sandbox =
    explicit === 'true' ? true : explicit === 'false' ? false : idLooksSandbox
  return { clientId, clientSecret, runame, sandbox, idLooksSandbox }
}

function ebayApiBase(ebay) {
  return ebay.sandbox ? 'https://api.sandbox.ebay.com' : 'https://api.ebay.com'
}

function ebayAuthBase(ebay) {
  return ebay.sandbox ? 'https://auth.sandbox.ebay.com' : 'https://auth.ebay.com'
}

async function ebayTokenRequest(env, params) {
  const ebay = ebayEnv(env)
  if (!ebay.clientId || !ebay.clientSecret) {
    return { error: 'not_configured', error_description: 'eBay credentials missing on worker' }
  }
  const creds = btoa(`${ebay.clientId}:${ebay.clientSecret}`)
  const res = await fetch(`${ebayApiBase(ebay)}/identity/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${creds}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(params).toString(),
  })
  return res.json().catch(() => ({}))
}

async function ebayRefreshAccess(env, refreshToken) {
  const data = await ebayTokenRequest(env, {
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    scope: EBAY_SCOPES,
  })
  if (data.error) throw new Error(data.error_description || data.error)
  return data
}

async function stageResellImage(env, origin, mime, base64) {
  if (!env.RATE) throw new Error('image staging not configured')
  if (!base64 || base64.length > 6_000_000) throw new Error('image too large (max ~4 MB)')
  const id = crypto.randomUUID()
  const contentType = typeof mime === 'string' && mime.startsWith('image/') ? mime : 'image/jpeg'
  await env.RATE.put(
    `mimg:${id}`,
    JSON.stringify({ mime: contentType, b64: base64 }),
    { expirationTtl: 86_400 },
  )
  return `${origin}/api/resell/media/${id}`
}

async function stageResellImages(env, origin, images) {
  const urls = []
  for (const img of (images || []).slice(0, 12)) {
    if (!img?.base64) continue
    urls.push(await stageResellImage(env, origin, img.mime, img.base64))
  }
  if (urls.length === 0) throw new Error('at least one image required')
  return urls
}

async function updateInventoryImages(env, accessToken, safeSku, imageUrls) {
  let existing = {}
  try {
    existing = await ebayJson(
      env,
      accessToken,
      `/sell/inventory/v1/inventory_item/${encodeURIComponent(safeSku)}`,
    )
  } catch {
    throw new Error('No eBay inventory item found for this SKU')
  }
  await ebayJson(
    env,
    accessToken,
    `/sell/inventory/v1/inventory_item/${encodeURIComponent(safeSku)}`,
    {
      method: 'PUT',
      body: JSON.stringify({
        ...existing,
        product: {
          ...(existing.product || {}),
          imageUrls,
        },
      }),
    },
  )
  return { imageCount: imageUrls.length }
}

async function ebayJson(env, accessToken, path, opts = {}) {
  const ebay = ebayEnv(env)
  const res = await fetch(`${ebayApiBase(ebay)}${path}`, {
    ...opts,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      'Content-Language': 'en-US',
      ...(opts.headers || {}),
    },
  })
  if (res.status === 204) return {}
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const detail = data.errors?.map((e) => e.message).filter(Boolean).join(' · ')
    const ids = data.errors?.map((e) => e.errorId).filter(Boolean).join(',')
    const msg =
      detail ||
      data.error_description ||
      data.message ||
      `eBay API error (${res.status})`
    throw new Error(ids ? `${msg} [${ids}]` : msg)
  }
  return data
}

async function ebayDelete(env, accessToken, path) {
  const ebay = ebayEnv(env)
  const res = await fetch(`${ebayApiBase(ebay)}${path}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Language': 'en-US',
    },
  })
  if (res.status === 204 || res.status === 404) return
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const msg = data.errors?.map((e) => e.message).join(' · ') || `eBay DELETE failed (${res.status})`
    throw new Error(msg)
  }
}

function ebayListingUrl(env, listingId) {
  return ebayEnv(env).sandbox
    ? `https://www.sandbox.ebay.com/itm/${listingId}`
    : `https://www.ebay.com/itm/${listingId}`
}

function offerUnavailable(err) {
  const m = String(err?.message || err).toLowerCase()
  return m.includes('not available') || m.includes('25713') || m.includes('already exists')
}

async function getOffersForSku(env, accessToken, safeSku) {
  return ebayJson(
    env,
    accessToken,
    `/sell/inventory/v1/offer?sku=${encodeURIComponent(safeSku)}&marketplace_id=EBAY_US`,
  )
}

/** GET offers — 25713 means ended/stale listing glue; treat as empty and recreate. */
async function safeGetOffersForSku(env, accessToken, safeSku) {
  try {
    return await getOffersForSku(env, accessToken, safeSku)
  } catch (e) {
    if (offerUnavailable(e)) return { offers: [] }
    throw e
  }
}

async function deleteInventoryItem(env, accessToken, safeSku) {
  try {
    await ebayDelete(
      env,
      accessToken,
      `/sell/inventory/v1/inventory_item/${encodeURIComponent(safeSku)}`,
    )
  } catch {
    // may fail if eBay still has ended-listing glue on this SKU
  }
}

function freshListingSku(baseSku) {
  const suffix = Date.now().toString(36).slice(-6)
  return `${baseSku.slice(0, 42)}-${suffix}`.slice(0, 50)
}

async function deleteOfferId(env, accessToken, offerId) {
  if (!offerId) return
  try {
    await ebayDelete(env, accessToken, `/sell/inventory/v1/offer/${encodeURIComponent(offerId)}`)
  } catch {
    try {
      await ebayJson(
        env,
        accessToken,
        `/sell/inventory/v1/offer/${encodeURIComponent(offerId)}/withdraw`,
        { method: 'POST' },
      )
    } catch {
      // not published or already withdrawn
    }
    await ebayDelete(env, accessToken, `/sell/inventory/v1/offer/${encodeURIComponent(offerId)}`)
  }
}

/** Drop stale/unpublished offers for a SKU (25713 = offer stuck in bad state). */
async function clearOffersForSku(env, accessToken, safeSku) {
  const data = await safeGetOffersForSku(env, accessToken, safeSku)
  for (const off of data.offers || []) {
    await deleteOfferId(env, accessToken, off.offerId)
  }
}

async function hardResetSku(env, accessToken, safeSku) {
  await clearOffersForSku(env, accessToken, safeSku)
  await deleteInventoryItem(env, accessToken, safeSku)
}

async function withdrawAndDeleteOffer(env, accessToken, offerId) {
  if (!offerId) return
  try {
    await ebayJson(
      env,
      accessToken,
      `/sell/inventory/v1/offer/${encodeURIComponent(offerId)}/withdraw`,
      { method: 'POST' },
    )
  } catch {
    // already ended or never published
  }
  await deleteOfferId(env, accessToken, offerId)
}

function parseEbayListingId(listingUrlOrId) {
  const s = String(listingUrlOrId || '').trim()
  const fromUrl = s.match(/\/itm\/(?:.*\/)?(\d{8,})/i)
  if (fromUrl) return fromUrl[1]
  if (/^\d{8,}$/.test(s)) return s
  return null
}

function offerListingId(off) {
  return off.listing?.listingId || off.listingDetails?.listingId || null
}

/** End a live listing: withdraw published offer(s) and delete inventory offer rows. */
async function delistListing(env, accessToken, { hintSku, listingUrl, listingId }) {
  const targetId = listingId || parseEbayListingId(listingUrl)
  const safeSku = hintSku ? String(hintSku).replace(/[^\w-]/g, '_').slice(0, 50) : null
  const matched = new Map()

  if (safeSku) {
    const data = await safeGetOffersForSku(env, accessToken, safeSku)
    for (const off of data.offers || []) {
      if (!targetId || String(offerListingId(off)) === String(targetId)) {
        matched.set(off.offerId, off)
      }
    }
  }

  if (matched.size === 0 && targetId) {
    for (let offset = 0; offset < 500; offset += 100) {
      const page = await ebayJson(
        env,
        accessToken,
        `/sell/inventory/v1/offer?marketplace_id=EBAY_US&limit=100&offset=${offset}`,
      )
      for (const off of page.offers || []) {
        if (String(offerListingId(off)) === String(targetId)) {
          matched.set(off.offerId, off)
        }
      }
      if ((page.offers || []).length < 100) break
    }
  }

  if (matched.size === 0) {
    throw new Error('No active eBay listing found — it may already be ended.')
  }

  for (const off of matched.values()) {
    await withdrawAndDeleteOffer(env, accessToken, off.offerId)
    const offSku = off.sku || safeSku
    if (offSku) await hardResetSku(env, accessToken, String(offSku).replace(/[^\w-]/g, '_').slice(0, 50))
  }

  return { withdrawn: true, offerCount: matched.size, listingId: targetId || undefined }
}

/** Revise live listing price via bulkUpdatePriceQuantity (published offers). */
async function updateListingPrice(env, accessToken, { safeSku, listingUrl, price }) {
  const data = await safeGetOffersForSku(env, accessToken, safeSku)
  const targetId = parseEbayListingId(listingUrl)
  const offers = data.offers || []
  let target = offers.find((o) => o.status === 'PUBLISHED')
  if (targetId) {
    target =
      offers.find((o) => String(offerListingId(o)) === String(targetId)) || target
  }
  if (!target?.offerId) {
    throw new Error('No active eBay listing found for this item')
  }
  const priceStr = Number(price).toFixed(2)
  if (target.status === 'PUBLISHED') {
    await ebayJson(env, accessToken, '/sell/inventory/v1/bulk_update_price_quantity', {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            sku: safeSku,
            offers: [
              {
                offerId: target.offerId,
                price: { currency: 'USD', value: priceStr },
              },
            ],
          },
        ],
      }),
    })
  } else {
    await ebayJson(
      env,
      accessToken,
      `/sell/inventory/v1/offer/${encodeURIComponent(target.offerId)}`,
      {
        method: 'PUT',
        body: JSON.stringify({
          ...target,
          pricingSummary: { price: { currency: 'USD', value: priceStr } },
        }),
      },
    )
  }
  return { offerId: target.offerId, price: priceStr }
}

async function createAndPublishOffer(env, accessToken, safeSku, offerBody) {
  const created = await ebayJson(env, accessToken, '/sell/inventory/v1/offer', {
    method: 'POST',
    body: JSON.stringify({ ...offerBody, sku: safeSku }),
  })
  const offerId = created.offerId
  if (!offerId) throw new Error('eBay did not return an offer id')
  const published = await ebayJson(
    env,
    accessToken,
    `/sell/inventory/v1/offer/${encodeURIComponent(offerId)}/publish`,
    { method: 'POST' },
  )
  return { offerId, published }
}

/**
 * Publish listing: refresh inventory, replace any stale offers, create + publish.
 * On 25713 (ended/stale offer), hard-reset and retry with a fresh SKU suffix.
 */
async function publishListingForSku(env, accessToken, baseSku, inventoryBody, offerBody) {
  const attempt = async (safeSku) => {
    await ebayJson(
      env,
      accessToken,
      `/sell/inventory/v1/inventory_item/${encodeURIComponent(safeSku)}`,
      { method: 'PUT', body: JSON.stringify(inventoryBody) },
    )

    const existing = await safeGetOffersForSku(env, accessToken, safeSku)
    for (const off of existing.offers || []) {
      const listingId = off.listing?.listingId || off.listingDetails?.listingId
      if (off.status === 'PUBLISHED' && listingId) {
        return { listingId, listingUrl: ebayListingUrl(env, listingId), reused: true, sku: safeSku }
      }
    }

    await clearOffersForSku(env, accessToken, safeSku)

    const { published } = await createAndPublishOffer(env, accessToken, safeSku, offerBody)
    const listingId = published.listingId
    if (!listingId) throw new Error('Publish succeeded but no listing id returned')
    return { listingId, listingUrl: ebayListingUrl(env, listingId), sku: safeSku }
  }

  try {
    return await attempt(baseSku)
  } catch (e) {
    if (!offerUnavailable(e)) throw e
    await hardResetSku(env, accessToken, baseSku)
    const freshSku = freshListingSku(baseSku)
    try {
      return await attempt(freshSku)
    } catch (e2) {
      if (offerUnavailable(e2)) {
        throw new Error(
          'eBay still reports this item as unavailable (25713). Disconnect eBay in Settings, reconnect, then try again — or pick a different category in Settings → eBay.',
        )
      }
      throw e2
    }
  }
}

const DEFAULT_EBAY_CATEGORY = '88433'

/** eBay error 25020 — package weight required on inventory items before publish. */
function buildPackageWeightAndSize(input = {}) {
  const weightLb = Number(input.weightLb ?? input.weight ?? 2)
  const safeWeight = Number.isFinite(weightLb) ? Math.min(Math.max(weightLb, 0.1), 150) : 2
  const length = Number(input.length ?? 10)
  const width = Number(input.width ?? 8)
  const height = Number(input.height ?? 6)
  return {
    weight: { value: safeWeight, unit: 'POUND' },
    dimensions: {
      length: Number.isFinite(length) ? Math.max(length, 1) : 10,
      width: Number.isFinite(width) ? Math.max(width, 1) : 8,
      height: Number.isFinite(height) ? Math.max(height, 1) : 6,
      unit: 'INCH',
    },
  }
}

function mapFulfillmentList(data) {
  return (data.fulfillmentPolicies || []).map((p) => ({
    id: p.fulfillmentPolicyId,
    name: p.name,
  }))
}

function mapPaymentList(data) {
  return (data.paymentPolicies || []).map((p) => ({ id: p.paymentPolicyId, name: p.name }))
}

function mapReturnList(data) {
  return (data.returnPolicies || []).map((p) => ({ id: p.returnPolicyId, name: p.name }))
}

async function fetchPolicyLists(env, accessToken) {
  const [fulfillment, payment, returns] = await Promise.all([
    ebayJson(env, accessToken, '/sell/account/v1/fulfillment_policy?marketplace_id=EBAY_US'),
    ebayJson(env, accessToken, '/sell/account/v1/payment_policy?marketplace_id=EBAY_US'),
    ebayJson(env, accessToken, '/sell/account/v1/return_policy?marketplace_id=EBAY_US'),
  ])
  return {
    fulfillment: mapFulfillmentList(fulfillment),
    payment: mapPaymentList(payment),
    returns: mapReturnList(returns),
  }
}

async function optInBusinessPolicies(env, accessToken) {
  try {
    await ebayJson(env, accessToken, '/sell/account/v1/program/opt_in', {
      method: 'POST',
      body: JSON.stringify({ programType: 'SELLING_POLICY_MANAGEMENT' }),
    })
  } catch {
    // already opted in or unavailable
  }
}

/** Fetch seller policies; create safe Manticore defaults if the account has none. */
async function ensureDefaultPolicies(env, accessToken) {
  let lists = await fetchPolicyLists(env, accessToken)
  if (lists.fulfillment.length && lists.payment.length && lists.returns.length) {
    return lists
  }

  await optInBusinessPolicies(env, accessToken)

  if (lists.fulfillment.length === 0) {
    const created = await ebayJson(env, accessToken, '/sell/account/v1/fulfillment_policy', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Manticore Standard Shipping',
        marketplaceId: 'EBAY_US',
        categoryTypes: [{ name: 'ALL_EXCLUDING_MOTORS_VEHICLES', default: true }],
        handlingTime: { value: 1, unit: 'DAY' },
        shippingOptions: [
          {
            optionType: 'DOMESTIC',
            costType: 'FLAT_RATE',
            shippingServices: [
              {
                sortOrder: 1,
                shippingCarrierCode: 'USPS',
                shippingServiceCode: 'USPSGroundAdvantage',
                shippingCost: { value: '9.99', currency: 'USD' },
              },
            ],
          },
        ],
      }),
    })
    lists.fulfillment.push({
      id: created.fulfillmentPolicyId,
      name: created.name || 'Manticore Standard Shipping',
    })
  }

  if (lists.payment.length === 0) {
    const created = await ebayJson(env, accessToken, '/sell/account/v1/payment_policy', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Manticore Standard Payment',
        marketplaceId: 'EBAY_US',
        categoryTypes: [{ name: 'ALL_EXCLUDING_MOTORS_VEHICLES', default: true }],
        immediatePay: true,
      }),
    })
    lists.payment.push({
      id: created.paymentPolicyId,
      name: created.name || 'Manticore Standard Payment',
    })
  }

  if (lists.returns.length === 0) {
    const created = await ebayJson(env, accessToken, '/sell/account/v1/return_policy', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Manticore 30-Day Returns',
        marketplaceId: 'EBAY_US',
        returnsAccepted: true,
        returnPeriod: { value: 30, unit: 'DAY' },
        refundMethod: 'MONEY_BACK',
        returnShippingCostPayer: 'BUYER',
      }),
    })
    lists.returns.push({
      id: created.returnPolicyId,
      name: created.name || 'Manticore 30-Day Returns',
    })
  }

  return lists
}

const DEFAULT_MERCHANT_LOCATION_KEY = 'manticore-default'

/** eBay requires merchantLocationKey (with country) on offers before publish. */
async function ensureMerchantLocation(env, accessToken) {
  try {
    const list = await ebayJson(env, accessToken, '/sell/inventory/v1/location?limit=20')
    for (const loc of list.locations || []) {
      const key = loc.merchantLocationKey
      const country = loc.location?.address?.country
      if (key && country) return key
    }
  } catch {
    // no locations yet
  }

  const key = DEFAULT_MERCHANT_LOCATION_KEY
  try {
    await ebayJson(env, accessToken, `/sell/inventory/v1/location/${encodeURIComponent(key)}`, {
      method: 'POST',
      body: JSON.stringify({
        name: 'Manticore Default Warehouse',
        location: {
          address: {
            country: 'US',
            postalCode: '95125',
            city: 'San Jose',
            stateOrProvince: 'CA',
          },
        },
        locationTypes: ['WAREHOUSE'],
      }),
    })
  } catch (e) {
    if (!String(e.message).includes('409') && !String(e.message).toLowerCase().includes('exists')) {
      throw e
    }
  }

  try {
    await ebayJson(
      env,
      accessToken,
      `/sell/inventory/v1/location/${encodeURIComponent(key)}/enable`,
      { method: 'POST' },
    )
  } catch {
    // may already be enabled
  }

  return key
}

/** Run one appraisal batch via Responses API + hosted web_search. */
async function appraiseWithWebSearch(
  openaiKey,
  listing,
  instructions = APPRAISE_SYSTEM,
  includeWeight = false,
) {
  const schema = includeWeight ? APPRAISE_ITEM_JSON_SCHEMA : APPRAISE_FIXTURE_JSON_SCHEMA
  const res = await fetch(OPENAI_RESPONSES, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${openaiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: APPRAISE_MODEL,
      instructions,
      input:
        (includeWeight
          ? 'Search the web for current used-market prices, then return JSON appraising ' +
            'each item PER UNIT in USD and outbound shipping weightLb in pounds:\n\n'
          : 'Search the web for current used-market prices, then return JSON appraising ' +
            'each item PER UNIT in USD:\n\n') + listing,
      tools: [{ type: 'web_search', search_context_size: 'low' }],
      text: {
        format: {
          type: 'json_schema',
          name: 'appraisal',
          strict: true,
          schema,
        },
      },
    }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    return { error: data.error?.message ?? 'appraisal failed', status: res.status }
  }
  try {
    const parsed = JSON.parse(responsesOutputText(data) || '{}')
    return { values: Array.isArray(parsed.values) ? parsed.values : [] }
  } catch {
    return { error: 'model returned malformed JSON', status: 502 }
  }
}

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

    const url = new URL(request.url)

    if (request.headers.get('X-MAE-App') !== env.APP_SECRET) {
      // OAuth callback is opened by eBay's redirect — no app secret.
      const oauthCb = url.pathname === '/api/ebay/oauth/callback'
      const mediaGet = /^\/api\/resell\/media\/[\w-]+$/.test(url.pathname)
      if (!oauthCb && !(request.method === 'GET' && mediaGet)) {
        return json({ error: 'unauthorized' }, 401)
      }
    }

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

    if (request.method === 'POST' && url.pathname === '/api/identify-item') {
      if (await overLimit(env, request, 'identify')) {
        return json({ error: 'daily limit reached — try again tomorrow' }, 429)
      }
      const body = await request.json().catch(() => ({}))
      const { imageBase64, mime } = body
      if (typeof imageBase64 !== 'string' || imageBase64.length < 100) {
        return json({ error: 'imageBase64 is required' }, 400)
      }
      if (imageBase64.length > 6_000_000) {
        return json({ error: 'image too large (max ~4 MB)' }, 400)
      }
      const contentType =
        typeof mime === 'string' && mime.startsWith('image/') ? mime : 'image/jpeg'
      const dataUrl = `data:${contentType};base64,${imageBase64}`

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
            { role: 'system', content: IDENTIFY_SYSTEM },
            {
              role: 'user',
              content: [
                { type: 'text', text: 'Identify this item for my inventory.' },
                { type: 'image_url', image_url: { url: dataUrl, detail: 'low' } },
              ],
            },
          ],
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        return json({ error: data.error?.message ?? 'identify failed' }, res.status)
      }
      try {
        const parsed = JSON.parse(data.choices?.[0]?.message?.content ?? '{}')
        const name = typeof parsed.name === 'string' ? parsed.name.trim().slice(0, 120) : ''
        const notes =
          typeof parsed.notes === 'string' ? parsed.notes.trim().slice(0, 500) : null
        const value = typeof parsed.value === 'number' ? parsed.value : null
        const itemKind = parsed.itemKind === 'food' ? 'food' : 'general'
        return json({ name, notes, value, itemKind })
      } catch {
        return json({ error: 'model returned malformed JSON' }, 502)
      }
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
      const body = await request.json().catch(() => ({}))
      const { items, fixtures } = body

      if (Array.isArray(fixtures) && fixtures.length > 0) {
        if (fixtures.length > APPRAISE_MAX_ITEMS) {
          return json({ error: `max ${APPRAISE_MAX_ITEMS} fixtures per request` }, 400)
        }
        const listing = fixtures
          .map(
            (f) =>
              `- id: ${String(f.id).slice(0, 64)} | kind: ${String(f.kind ?? '').slice(0, 32)}` +
              ` | name: ${String(f.name ?? '').slice(0, 120)}` +
              (f.notes ? ` | notes: ${String(f.notes).slice(0, 120)}` : ''),
          )
          .join('\n')
        const result = await appraiseWithWebSearch(
          env.OPENAI_KEY,
          listing,
          FIXTURE_APPRAISE_SYSTEM,
        )
        if (result.error) {
          return json({ error: result.error }, result.status ?? 502)
        }
        return json({ values: result.values })
      }

      if (!Array.isArray(items) || items.length === 0) {
        return json({ error: 'items or fixtures array is required' }, 400)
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

      const result = await appraiseWithWebSearch(
        env.OPENAI_KEY,
        listing,
        APPRAISE_SYSTEM,
        true,
      )
      if (result.error) {
        return json({ error: result.error }, result.status ?? 502)
      }
      return json({ values: result.values })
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

    /** eBay OAuth + Sell API (replaces Mercari — official US resale API). */
    if (request.method === 'GET' && url.pathname === '/api/ebay/config') {
      const ebay = ebayEnv(env)
      return json({
        configured: Boolean(ebay.clientId && ebay.clientSecret && ebay.runame),
        sandbox: ebay.sandbox,
        clientId: ebay.clientId || undefined,
        authHost: ebayAuthBase(ebay),
        hint: ebay.clientId
          ? ebay.idLooksSandbox && !ebay.sandbox
            ? 'App ID looks like Sandbox (-SBX-) but sandbox mode is off — set EBAY_SANDBOX=true'
            : !ebay.idLooksSandbox && ebay.sandbox
              ? 'Sandbox mode is on but App ID looks like Production — check EBAY_SANDBOX'
              : undefined
          : 'Set EBAY_CLIENT_ID, EBAY_CLIENT_SECRET, EBAY_RUNAME on the worker',
      })
    }

    if (request.method === 'POST' && url.pathname === '/api/ebay/oauth/start') {
      const ebay = ebayEnv(env)
      if (!ebay.clientId || !ebay.runame) {
        return json({ error: 'eBay not configured on worker' }, 503)
      }
      const { state } = await request.json().catch(() => ({}))
      const scope = encodeURIComponent(EBAY_SCOPES)
      const authUrl =
        `${ebayAuthBase(ebay)}/oauth2/authorize?client_id=${encodeURIComponent(ebay.clientId)}` +
        `&response_type=code&redirect_uri=${encodeURIComponent(ebay.runame)}` +
        `&scope=${scope}&state=${encodeURIComponent(String(state || ''))}&prompt=login`
      return json({ authUrl, sandbox: ebay.sandbox, authHost: ebayAuthBase(ebay) })
    }

    if (request.method === 'GET' && url.pathname === '/api/ebay/oauth/callback') {
      const ebay = ebayEnv(env)
      const code = url.searchParams.get('code')
      if (!code) return new Response('Missing authorization code', { status: 400 })
      if (!env.RATE) return new Response('OAuth storage not configured', { status: 503 })
      try {
        const tokenData = await ebayTokenRequest(env, {
          grant_type: 'authorization_code',
          code: decodeURIComponent(code),
          redirect_uri: ebay.runame,
        })
        if (tokenData.error) {
          return new Response(tokenData.error_description || tokenData.error, { status: 400 })
        }
        const pending = crypto.randomUUID()
        await env.RATE.put(
          `ebay-oauth:${pending}`,
          JSON.stringify({
            accessToken: tokenData.access_token,
            refreshToken: tokenData.refresh_token,
            expiresIn: tokenData.expires_in,
          }),
          { expirationTtl: 600 },
        )
        return Response.redirect(`manticore://ebay/oauth?pending=${pending}`, 302)
      } catch (e) {
        return new Response(String(e.message || e), { status: 500 })
      }
    }

    if (request.method === 'POST' && url.pathname === '/api/ebay/oauth/claim') {
      if (!env.RATE) return json({ error: 'OAuth storage not configured' }, 503)
      const { pending } = await request.json().catch(() => ({}))
      if (!pending) return json({ error: 'pending id required' }, 400)
      const raw = await env.RATE.get(`ebay-oauth:${pending}`)
      if (!raw) return json({ error: 'OAuth session expired — connect again.' }, 410)
      await env.RATE.delete(`ebay-oauth:${pending}`)
      return json(JSON.parse(raw))
    }

    if (request.method === 'POST' && url.pathname === '/api/ebay/policies') {
      const { refreshToken } = await request.json().catch(() => ({}))
      if (!refreshToken) return json({ error: 'refreshToken required' }, 400)
      try {
        const tokens = await ebayRefreshAccess(env, refreshToken)
        const accessToken = tokens.access_token
        const lists = await ensureDefaultPolicies(env, accessToken)
        return json({
          ...lists,
          accessToken: tokens.access_token,
          expiresIn: tokens.expires_in,
        })
      } catch (e) {
        return json({ error: e.message || 'policy fetch failed' }, 502)
      }
    }

    if (request.method === 'POST' && url.pathname === '/api/ebay/list') {
      const body = await request.json().catch(() => ({}))
      const {
        refreshToken,
        sku,
        title,
        description,
        price,
        mime,
        base64,
        images,
        categoryId,
        condition,
        policies,
        packageWeight,
      } = body
      if (!refreshToken || !sku || !title || !price) {
        return json({ error: 'refreshToken, sku, title and price required' }, 400)
      }
      const imagePayload = Array.isArray(images)
        ? images.filter((i) => i?.base64)
        : base64
          ? [{ mime, base64 }]
          : []
      if (imagePayload.length === 0) {
        return json({ error: 'at least one image required' }, 400)
      }
      try {
        const tokens = await ebayRefreshAccess(env, refreshToken)
        const accessToken = tokens.access_token
        const lists = await ensureDefaultPolicies(env, accessToken)
        const resolvedPolicies = {
          fulfillmentPolicyId:
            policies?.fulfillmentPolicyId || lists.fulfillment[0]?.id || '',
          paymentPolicyId: policies?.paymentPolicyId || lists.payment[0]?.id || '',
          returnPolicyId: policies?.returnPolicyId || lists.returns[0]?.id || '',
        }
        if (
          !resolvedPolicies.fulfillmentPolicyId ||
          !resolvedPolicies.paymentPolicyId ||
          !resolvedPolicies.returnPolicyId
        ) {
          return json({ error: 'Could not resolve eBay business policies for this account' }, 502)
        }
        const imageUrls = await stageResellImages(env, url.origin, imagePayload)
        const safeSku = String(sku).replace(/[^\w-]/g, '_').slice(0, 50)
        const cat = categoryId || DEFAULT_EBAY_CATEGORY
        const merchantLocationKey = await ensureMerchantLocation(env, accessToken)

        const inventoryBody = {
          availability: { shipToLocationAvailability: { quantity: 1 } },
          condition: condition || 'USED_EXCELLENT',
          packageWeightAndSize: buildPackageWeightAndSize(packageWeight),
          product: {
            title: String(title).slice(0, 80),
            description: String(description).slice(0, 4000),
            imageUrls,
          },
        }

        const offerBody = {
          marketplaceId: 'EBAY_US',
          format: 'FIXED_PRICE',
          categoryId: String(cat),
          listingDescription: String(description).slice(0, 4000),
          listingPolicies: {
            fulfillmentPolicyId: resolvedPolicies.fulfillmentPolicyId,
            paymentPolicyId: resolvedPolicies.paymentPolicyId,
            returnPolicyId: resolvedPolicies.returnPolicyId,
          },
          pricingSummary: { price: { currency: 'USD', value: String(price) } },
          availableQuantity: 1,
          merchantLocationKey,
          listingDuration: 'GTC',
        }

        const result = await publishListingForSku(
          env,
          accessToken,
          safeSku,
          inventoryBody,
          offerBody,
        )

        return json({
          listingId: result.listingId,
          listingUrl: result.listingUrl,
          sku: result.sku,
          accessToken: tokens.access_token,
          expiresIn: tokens.expires_in,
        })
      } catch (e) {
        return json({ error: e.message || 'listing failed' }, 502)
      }
    }

    if (request.method === 'POST' && url.pathname === '/api/ebay/update-price') {
      const body = await request.json().catch(() => ({}))
      const { refreshToken, sku, listingUrl, price } = body
      if (!refreshToken || !sku || !price) {
        return json({ error: 'refreshToken, sku and price required' }, 400)
      }
      try {
        const tokens = await ebayRefreshAccess(env, refreshToken)
        const safeSku = String(sku).replace(/[^\w-]/g, '_').slice(0, 50)
        const result = await updateListingPrice(env, tokens.access_token, {
          safeSku,
          listingUrl,
          price,
        })
        return json({
          ...result,
          accessToken: tokens.access_token,
          expiresIn: tokens.expires_in,
        })
      } catch (e) {
        return json({ error: e.message || 'price update failed' }, 502)
      }
    }

    if (request.method === 'POST' && url.pathname === '/api/ebay/sync-images') {
      const body = await request.json().catch(() => ({}))
      const { refreshToken, sku, images } = body
      if (!refreshToken || !sku) {
        return json({ error: 'refreshToken and sku required' }, 400)
      }
      const imagePayload = Array.isArray(images) ? images.filter((i) => i?.base64) : []
      if (imagePayload.length === 0) {
        return json({ error: 'images array required' }, 400)
      }
      try {
        const tokens = await ebayRefreshAccess(env, refreshToken)
        const safeSku = String(sku).replace(/[^\w-]/g, '_').slice(0, 50)
        const imageUrls = await stageResellImages(env, url.origin, imagePayload)
        const result = await updateInventoryImages(env, tokens.access_token, safeSku, imageUrls)
        return json({
          ...result,
          accessToken: tokens.access_token,
          expiresIn: tokens.expires_in,
        })
      } catch (e) {
        return json({ error: e.message || 'image sync failed' }, 502)
      }
    }

    if (request.method === 'POST' && url.pathname === '/api/ebay/delist') {
      const body = await request.json().catch(() => ({}))
      const { refreshToken, sku, listingUrl, listingId } = body
      if (!refreshToken) return json({ error: 'refreshToken required' }, 400)
      if (!sku && !listingUrl && !listingId) {
        return json({ error: 'sku or listingUrl required' }, 400)
      }
      try {
        const tokens = await ebayRefreshAccess(env, refreshToken)
        const result = await delistListing(env, tokens.access_token, {
          hintSku: sku,
          listingUrl,
          listingId,
        })
        return json({
          ...result,
          accessToken: tokens.access_token,
          expiresIn: tokens.expires_in,
        })
      } catch (e) {
        return json({ error: e.message || 'delist failed' }, 502)
      }
    }

    const mediaMatch = url.pathname.match(/^\/api\/resell\/media\/([\w-]+)$/)
    if (request.method === 'GET' && mediaMatch) {
      if (!env.RATE) return json({ error: 'not found' }, 404)
      const raw = await env.RATE.get(`mimg:${mediaMatch[1]}`)
      if (!raw) return json({ error: 'expired or not found' }, 404)
      let parsed
      try {
        parsed = JSON.parse(raw)
      } catch {
        return json({ error: 'corrupt image' }, 500)
      }
      const bytes = Uint8Array.from(atob(parsed.b64), (c) => c.charCodeAt(0))
      return new Response(bytes, {
        headers: {
          'Content-Type': parsed.mime || 'image/jpeg',
          'Cache-Control': 'public, max-age=86400',
          ...CORS,
        },
      })
    }

    return json({ error: 'not found' }, 404)
  },
}
