import { Camera, CameraResultType, CameraSource } from '@capacitor/camera'
import { CapacitorPluginMlKitTextRecognition } from '@pantrist/capacitor-plugin-ml-kit-text-recognition'
import { isNativePlatform } from '@/lib/platform'

export class OcrError extends Error {}

/** OCR for handwritten/printed codes only runs on the native build. */
export function isOcrSupported(): boolean {
  return isNativePlatform()
}

export interface OcrMatch {
  /** The code we resolved to, in canonical `BX-XXXX` / `MT-XXXXXX` form. */
  code: string
  /** True when `code` matched a code that actually exists in the app. */
  known: boolean
  /** True when the OCR text matched the code exactly (no correction needed). */
  exact: boolean
  /** The raw text the camera read, for confirmation/messaging. */
  rawText: string
}

/**
 * Capture a photo of a written/printed code and resolve it via on-device text
 * recognition. When `knownCodes` is supplied we fuzzy-match the recognised
 * text against codes that actually exist, which corrects common handwriting
 * misreads (e.g. a hand-drawn `G` read as `E`). Returns `null` if the user
 * cancelled; throws `OcrError` when nothing usable was found.
 */
export async function scanWrittenCode(knownCodes: string[] = []): Promise<OcrMatch | null> {
  if (!isNativePlatform()) {
    throw new OcrError('Camera text scanning is only available in the app.')
  }

  let base64: string | undefined
  try {
    const photo = await Camera.getPhoto({
      quality: 90,
      allowEditing: false,
      resultType: CameraResultType.Base64,
      source: CameraSource.Camera,
      correctOrientation: true,
    })
    base64 = photo.base64String
  } catch {
    // User cancelled the camera.
    return null
  }
  if (!base64) return null

  let text: string
  try {
    const result = await CapacitorPluginMlKitTextRecognition.detectText({
      base64Image: base64,
    })
    text = result.text ?? ''
  } catch {
    throw new OcrError('Could not read the photo. Try again with better lighting.')
  }

  const match = matchWrittenCode(text, knownCodes)
  if (!match) {
    const hint = text.trim().slice(0, 40)
    throw new OcrError(
      hint
        ? `No matching code found. The camera read "${hint}". Make sure the code (like BX-CY3M) is clear and fills the frame.`
        : 'No code found. Make sure the code (like BX-CY3M) is clear and fills the frame.',
    )
  }
  return match
}

const PREFIXES = ['BX', 'MT'] as const

/** Strip everything but A-Z0-9 and uppercase. */
function alnum(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '')
}

/**
 * Build candidate tokens from arbitrary OCR text: every alphanumeric run, plus
 * adjacent runs concatenated (handles a code split across `BX` + `CG3M` or a
 * dash being read as a space).
 */
function candidateTokens(text: string): string[] {
  const runs = (text.toUpperCase().match(/[A-Z0-9]+/g) ?? []).filter((r) => r.length >= 2)
  const tokens = new Set<string>()
  for (let i = 0; i < runs.length; i++) {
    tokens.add(runs[i])
    if (i + 1 < runs.length) tokens.add(runs[i] + runs[i + 1])
  }
  return [...tokens]
}

/** Classic Levenshtein edit distance. */
export function levenshtein(a: string, b: string): number {
  const m = a.length
  const n = b.length
  if (m === 0) return n
  if (n === 0) return m
  let prev = Array.from({ length: n + 1 }, (_, i) => i)
  let curr = new Array<number>(n + 1)
  for (let i = 1; i <= m; i++) {
    curr[0] = i
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost)
    }
    ;[prev, curr] = [curr, prev]
  }
  return prev[n]
}

/** Max edits we'll tolerate for a string of the given length. */
function tolerance(len: number): number {
  if (len <= 4) return 1
  if (len <= 7) return 2
  return 3
}

/**
 * Resolve OCR text to a code. Pure function (no camera) so it is unit-testable.
 *
 * Strategy:
 * 1. If a token exactly equals a known code, return it (exact match).
 * 2. Otherwise fuzzy-match tokens against known codes and return the single
 *    closest one within tolerance.
 * 3. If there are no known codes (or none close), fall back to a plain regex
 *    extraction so a brand-new/unclaimed code still resolves.
 */
export function matchWrittenCode(text: string, knownCodes: string[] = []): OcrMatch | null {
  const rawText = text.replace(/\s+/g, ' ').trim()
  const tokens = candidateTokens(text)
  if (tokens.length === 0 && knownCodes.length === 0) return null

  // Normalised forms of every known code, with a body-only variant so a
  // missing/misread prefix still matches.
  const known = knownCodes.map((code) => {
    const full = alnum(code)
    let body = full
    for (const p of PREFIXES) if (full.startsWith(p)) body = full.slice(p.length)
    return { code, full, body }
  })

  // 1) Exact textual match.
  const tokenSet = new Set(tokens)
  for (const k of known) {
    if (tokenSet.has(k.full)) {
      return { code: k.code, known: true, exact: true, rawText }
    }
  }

  // 2) Fuzzy match: find the closest known code across all tokens.
  let best: { code: string; dist: number; refLen: number } | null = null
  let secondBestDist = Infinity
  for (const k of known) {
    let kDist = Infinity
    let kRefLen = k.full.length
    for (const t of tokens) {
      const dFull = levenshtein(t, k.full)
      if (dFull < kDist) {
        kDist = dFull
        kRefLen = k.full.length
      }
      // Only compare against the body when the token is body-sized; otherwise
      // a short token trivially "matches" many bodies.
      if (Math.abs(t.length - k.body.length) <= 1) {
        const dBody = levenshtein(t, k.body)
        if (dBody < kDist) {
          kDist = dBody
          kRefLen = k.body.length
        }
      }
    }
    if (best == null || kDist < best.dist) {
      secondBestDist = best?.dist ?? secondBestDist
      best = { code: k.code, dist: kDist, refLen: kRefLen }
    } else if (kDist < secondBestDist) {
      secondBestDist = kDist
    }
  }

  if (
    best &&
    best.dist <= tolerance(best.refLen) &&
    // Require the winner to be strictly closer than the runner-up so we don't
    // silently open the wrong container when two codes are equally plausible.
    best.dist < secondBestDist
  ) {
    const exact = best.dist === 0
    return { code: best.code, known: true, exact, rawText }
  }

  // 3) Fallback: plain extraction for codes that don't exist yet (e.g. an
  // unclaimed tag, or a container created on another device).
  const extracted = extractCode(text)
  if (extracted) return { code: extracted, known: false, exact: false, rawText }

  return null
}

// OCR commonly confuses these glyphs; our code alphabet excludes the ambiguous
// originals (no O/0/I/1), so folding look-alikes back is safe.
function foldLookAlikes(s: string): string {
  return s
    .replace(/O/g, '0')
    .replace(/I/g, '1')
    .replace(/L/g, '1')
    .replace(/S/g, '5')
    .replace(/B(?=[0-9])/g, '8')
}

/**
 * Pull a Manticore code out of arbitrary recognised text. Tolerates missing
 * dashes, stray spaces, lowercase and common OCR glyph confusions.
 *
 * Returns `BX-...` or `MT-...`, or `null` if nothing matches.
 */
export function extractCode(raw: string): string | null {
  const upper = raw.toUpperCase()

  for (const prefix of PREFIXES) {
    // Allow an optional separator (dash/space) then 3-8 code characters.
    const re = new RegExp(`${prefix}[\\s-]?([A-Z0-9]{3,8})`, 'g')
    let match: RegExpExecArray | null
    while ((match = re.exec(upper)) !== null) {
      const body = foldLookAlikes(match[1])
      if (/[0-9]/.test(body) || body.length >= 4) {
        return `${prefix}-${body}`
      }
    }
  }
  return null
}
