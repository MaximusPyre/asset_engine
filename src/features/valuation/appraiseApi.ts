/**
 * Shared OpenAI Responses + web_search appraiser request shape.
 * Used by BYO mode on-device; mirrored in server/manticore-3d-proxy/worker.js.
 */

export const APPRAISE_RESPONSES_URL = 'https://api.openai.com/v1/responses'
/** Fast model with Responses API + hosted web_search support. */
export const APPRAISE_MODEL = 'gpt-4o-mini'
/** Smaller batches — each item may trigger web lookups. */
export const APPRAISE_BATCH_SIZE = 8

export type ItemPayload = {
  id: string
  name: string
  notes?: string
  quantity?: number
  kind?: string
}
export type FixturePayload = { id: string; name: string; kind: string; notes?: string }
export type Valued = { id?: string; value?: number; weightLb?: number }

export const APPRAISE_INSTRUCTIONS =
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

export const FIXTURE_APPRAISE_INSTRUCTIONS =
  'You are a used-market appraiser for HOME FURNITURE, APPLIANCES, VEHICLES, and ' +
  'STRUCTURES (fixtures in a home inventory map). Search the web: eBay sold, Facebook ' +
  'Marketplace, KBB/Edmunds for vehicles (kind=car). Estimate fair used replacement ' +
  'value in USD per fixture. Appraise EVERY entry individually with distinct prices.'

export function formatFixtureListing(fixtures: FixturePayload[]): string {
  return fixtures
    .map(
      (f) =>
        `- id: ${f.id} | kind: ${f.kind} | name: ${f.name}${
          f.notes ? ` | notes: ${f.notes.slice(0, 120)}` : ''
        }`,
    )
    .join('\n')
}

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
} as const

export function formatItemListing(items: ItemPayload[]): string {
  return items
    .map(
      (i) =>
        `- id: ${i.id} | name: ${i.name}${i.notes ? ` | notes: ${i.notes.slice(0, 120)}` : ''}${
          (i.quantity ?? 1) > 1 ? ` | qty: ${i.quantity} (value PER UNIT)` : ''
        }`,
    )
    .join('\n')
}

/** Extract assistant text from a Responses API payload. */
export function responsesOutputText(data: Record<string, unknown>): string {
  if (typeof data.output_text === 'string' && data.output_text.trim()) {
    return data.output_text
  }
  const output = data.output
  if (!Array.isArray(output)) return ''
  for (const item of output) {
    const row = item as {
      type?: string
      role?: string
      content?: { type?: string; text?: string }[]
    }
    if (row.type !== 'message' || row.role !== 'assistant') continue
    for (const part of row.content ?? []) {
      if (part.type === 'output_text' && part.text) return part.text
    }
  }
  return ''
}

export function parseAppraisalResponse(data: Record<string, unknown>): Valued[] {
  const text = responsesOutputText(data)
  if (!text) return []
  try {
    const parsed = JSON.parse(text) as { values?: Valued[] }
    return Array.isArray(parsed.values) ? parsed.values : []
  } catch {
    return []
  }
}

/** Build a Responses API body with hosted web_search. */
export function buildAppraiseRequest(items: ItemPayload[]): Record<string, unknown> {
  const listing = formatItemListing(items)
  return {
    model: APPRAISE_MODEL,
    instructions: APPRAISE_INSTRUCTIONS,
    input:
      'Search the web for current used-market prices, then return JSON appraising ' +
      `each item PER UNIT in USD and outbound shipping weightLb in pounds:\n\n${listing}`,
    tools: [{ type: 'web_search', search_context_size: 'low' }],
    text: {
      format: {
        type: 'json_schema',
        name: 'appraisal',
        strict: true,
        schema: APPRAISE_ITEM_JSON_SCHEMA,
      },
    },
  }
}
