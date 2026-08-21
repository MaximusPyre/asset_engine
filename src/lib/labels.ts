export type Unit = 'mm' | 'in'

export interface LabelSize {
  id: string
  name: string
  /** Common product/reference (e.g. Dymo part number). */
  ref?: string
  group: string
  /** Physical dimensions in millimetres (width x height as printed). */
  widthMm: number
  heightMm: number
  /** CUPS PPD PageSize token (e.g. w162h90 for Dymo 30334). Overrides auto id. */
  cupsMediaId?: string
  /** IPP / Mopria media keyword (e.g. custom_2.25x1.25in_2.25x1.25in). */
  ippMediaKeyword?: string
}

const MM_PER_INCH = 25.4

export const mmToIn = (mm: number) => mm / MM_PER_INCH
export const inToMm = (inch: number) => inch * MM_PER_INCH

/** Catalogue of common thermal / direct-thermal label sizes. */
export const LABEL_SIZES: LabelSize[] = [
  // Popular
  {
    id: 'dymo-30334',
    name: '2.25 × 1.25 in',
    ref: 'Dymo 30334',
    group: 'Popular',
    widthMm: 57,
    heightMm: 32,
    cupsMediaId: 'w162h90',
    ippMediaKeyword: 'custom_2.25x1.25in_2.25x1.25in',
  },
  {
    id: '2x1',
    name: '2 × 1 in',
    group: 'Popular',
    widthMm: 51,
    heightMm: 25,
    cupsMediaId: 'w144h72',
    ippMediaKeyword: 'custom_2x1in_2x1in',
  },
  {
    id: 'shipping-4x6',
    name: '4 × 6 in',
    ref: 'Shipping',
    group: 'Popular',
    widthMm: 102,
    heightMm: 152,
    cupsMediaId: 'w288h432',
  },
  {
    id: '4x2',
    name: '4 × 2 in',
    group: 'Popular',
    widthMm: 102,
    heightMm: 51,
    cupsMediaId: 'w288h144',
    ippMediaKeyword: 'custom_4x2in_4x2in',
  },
  {
    id: 'dymo-30252',
    name: '1.12 × 3.5 in',
    ref: 'Dymo 30252 address',
    group: 'Popular',
    widthMm: 29,
    heightMm: 89,
    cupsMediaId: 'w81h252',
    ippMediaKeyword: 'custom_28.58x88.9mm_28.58x88.9mm',
  },

  // Small
  { id: '1x0_5', name: '1 × 0.5 in', group: 'Small', widthMm: 25, heightMm: 13 },
  { id: '1_5x1', name: '1.5 × 1 in', group: 'Small', widthMm: 38, heightMm: 25 },
  { id: '40x30', name: '40 × 30 mm', group: 'Small', widthMm: 40, heightMm: 30 },
  { id: '50x30', name: '50 × 30 mm', group: 'Small', widthMm: 50, heightMm: 30 },

  // Standard
  { id: '60x40', name: '60 × 40 mm', group: 'Standard', widthMm: 60, heightMm: 40 },
  { id: '3x2', name: '3 × 2 in', group: 'Standard', widthMm: 76, heightMm: 51 },
  { id: '4x3', name: '4 × 3 in', group: 'Standard', widthMm: 102, heightMm: 76 },
  { id: '2_6x1', name: '2.6 × 1 in', group: 'Standard', widthMm: 67, heightMm: 25 },
]

export const LABEL_GROUPS = ['Popular', 'Small', 'Standard'] as const

/**
 * CUPS / DroidPrint media token from physical size (PostScript points).
 * Presets can override via {@link resolveCupsMediaId}.
 */
export function cupsMediaIdFromMm(widthMm: number, heightMm: number): string {
  const wPt = Math.round((widthMm / 25.4) * 72)
  const hPt = Math.round((heightMm / 25.4) * 72)
  return `w${wPt}h${hPt}`
}

/** Resolve the CUPS PageSize name for a label preset or custom dimensions. */
export function resolveCupsMediaId(
  widthMm: number,
  heightMm: number,
  presetId?: string,
): string {
  if (presetId && presetId !== 'custom') {
    const preset = LABEL_SIZES.find((s) => s.id === presetId)
    if (preset?.cupsMediaId) return preset.cupsMediaId
  }
  return cupsMediaIdFromMm(widthMm, heightMm)
}

/** IPP media keyword for Mopria/DroidPrint (must match CUPS media-supported). */
export function ippMediaKeywordFromMm(widthMm: number, heightMm: number): string {
  const wIn = round(widthMm / MM_PER_INCH, 2)
  const hIn = round(heightMm / MM_PER_INCH, 2)
  const wInRaw = widthMm / MM_PER_INCH
  const hInRaw = heightMm / MM_PER_INCH
  if (
    Math.abs(wInRaw - wIn) < 0.03 &&
    Math.abs(hInRaw - hIn) < 0.03 &&
    wIn >= 0.5 &&
    hIn >= 0.5
  ) {
    return `custom_${wIn}x${hIn}in_${wIn}x${hIn}in`
  }
  const wMm = round(widthMm, 2)
  const hMm = round(heightMm, 2)
  return `custom_${wMm}x${hMm}mm_${wMm}x${hMm}mm`
}

/** Resolve IPP media keyword for a preset or custom dimensions. */
export function resolveIppMediaKeyword(
  widthMm: number,
  heightMm: number,
  presetId?: string,
): string {
  if (presetId && presetId !== 'custom') {
    const preset = LABEL_SIZES.find((s) => s.id === presetId)
    if (preset?.ippMediaKeyword) return preset.ippMediaKeyword
  }
  return ippMediaKeywordFromMm(widthMm, heightMm)
}

/** Format a size for display, e.g. "57 × 32 mm (2.25 × 1.25 in)". */
export function formatDims(widthMm: number, heightMm: number): string {
  const inW = mmToIn(widthMm)
  const inH = mmToIn(heightMm)
  return `${round(widthMm)} × ${round(heightMm)} mm · ${round(inW, 2)} × ${round(inH, 2)} in`
}

function round(n: number, dp = 0): number {
  const f = 10 ** dp
  return Math.round(n * f) / f
}
