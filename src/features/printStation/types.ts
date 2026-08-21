/** One label row in a print pack (privacy-safe — no items/values/photos). */
export interface PrintPackLabel {
  code: string
  label: string
  roomName?: string
  /** Full QR payload. Defaults to `mae:box:<code>` when omitted. */
  qrPayload?: string
  /** Origin-point labels use anchor payloads and hide the code line. */
  kind?: 'box' | 'anchor'
}

/** Payload stored in KV and fetched by the PC print station. */
export interface PrintPack {
  app: 'manticore-print-pack'
  v: 1
  title: string
  createdAt: string
  labels: PrintPackLabel[]
}

export function parsePrintPack(raw: unknown): PrintPack {
  const p = raw as PrintPack
  if (p?.app !== 'manticore-print-pack' || !Array.isArray(p.labels) || p.labels.length === 0) {
    throw new Error('Invalid print pack')
  }
  return p
}
