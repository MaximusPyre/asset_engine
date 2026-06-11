/** Identifier helpers: stable UUIDs plus short human-readable box codes. */

/** Generate an RFC-4122 UUID, falling back when `crypto.randomUUID` is absent. */
export function uuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  // Fallback for older webviews.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

// Excludes ambiguous characters (0/O, 1/I) for easier manual entry.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function randomCode(length: number): string {
  let suffix = ''
  const bytes = new Uint32Array(length)
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes)
    for (let i = 0; i < length; i++) {
      suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length]
    }
  } else {
    for (let i = 0; i < length; i++) {
      suffix += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]
    }
  }
  return suffix
}

/** Generate a short box code such as `BX-7Q3K`. */
export function generateBoxCode(length = 4): string {
  return `BX-${randomCode(length)}`
}

/**
 * Generate a physical-tag code such as `MT-7Q3K9P`. In production these are
 * pre-printed by the manufacturer; this is used to simulate an unclaimed tag
 * during testing (debug tools).
 */
export function generateTagCode(length = 6): string {
  return `MT-${randomCode(length)}`
}
