import { Camera, CameraResultType, CameraSource } from '@capacitor/camera'
import { CapacitorPluginMlKitTextRecognition } from '@pantrist/capacitor-plugin-ml-kit-text-recognition'
import { isNativePlatform } from '@/lib/platform'

export class OcrError extends Error {}

/** OCR for handwritten/printed codes only runs on the native build. */
export function isOcrSupported(): boolean {
  return isNativePlatform()
}

/**
 * Capture a photo of a written/printed Manticore code and extract it via
 * on-device text recognition. Returns a normalised code (e.g. `BX-CY3M`) or
 * `null` if the user cancelled. Throws `OcrError` when no code was found.
 */
export async function scanWrittenCode(): Promise<string | null> {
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

  const code = extractCode(text)
  if (!code) {
    throw new OcrError(
      "No code found. Make sure the code (like BX-CY3M) is clear and in frame.",
    )
  }
  return code
}

// OCR commonly confuses these glyphs; our codes use the unambiguous set the
// id generator already prefers, so we can safely fold look-alikes back.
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

  for (const prefix of ['BX', 'MT'] as const) {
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
