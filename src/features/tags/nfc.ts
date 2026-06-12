import { CapacitorNfc, type NdefRecord, type NfcEvent } from '@capgo/capacitor-nfc'
import { isNativePlatform } from '@/lib/platform'
import { encodeTagPayload } from '@/lib/qr'

export class NfcError extends Error {}

/** URI prefixes per the NFC Forum URI Record Type Definition. */
const URI_PREFIXES = [
  '',
  'http://www.',
  'https://www.',
  'http://',
  'https://',
  'tel:',
  'mailto:',
  'ftp://anonymous:anonymous@',
  'ftp://ftp.',
  'ftps://',
  'sftp://',
  'smb://',
  'nfs://',
  'ftp://',
  'dav://',
  'news:',
  'telnet://',
  'imap:',
  'rtsp://',
  'urn:',
  'pop:',
  'sip:',
  'sips:',
  'tftp:',
  'btspp://',
  'btl2cap://',
  'btgoep://',
  'tcpobex://',
  'irdaobex://',
  'file://',
  'urn:epc:id:',
  'urn:epc:tag:',
  'urn:epc:pat:',
  'urn:epc:raw:',
  'urn:epc:',
  'urn:nfc:',
]

const decoder = new TextDecoder()
const encoder = new TextEncoder()

function bytesEqual(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i])
}

/** Decode the human-readable string from a single NDEF record, if any. */
function decodeRecord(record: NdefRecord): string | null {
  const type = record.type ?? []
  const payload = record.payload ?? []
  if (payload.length === 0) return null

  // URI record ('U' = 0x55)
  if (bytesEqual(type, [0x55])) {
    const prefix = URI_PREFIXES[payload[0]] ?? ''
    const rest = decoder.decode(new Uint8Array(payload.slice(1)))
    return prefix + rest
  }

  // Text record ('T' = 0x54): status byte + language code + text
  if (bytesEqual(type, [0x54])) {
    const status = payload[0]
    const langLen = status & 0x3f
    return decoder.decode(new Uint8Array(payload.slice(1 + langLen)))
  }

  // Fallback: try to decode the raw payload as UTF-8.
  try {
    return decoder.decode(new Uint8Array(payload))
  } catch {
    return null
  }
}

/** Extract the first decodable string from an NFC event's NDEF message. */
function firstPayload(event: NfcEvent): string | null {
  const records = event.tag?.ndefMessage ?? []
  for (const record of records) {
    const value = decodeRecord(record)
    if (value && value.trim().length > 0) return value.trim()
  }
  return null
}

/** Build a URI NDEF record carrying an arbitrary `mae:...` payload. */
function uriRecord(uri: string): NdefRecord {
  const bytes = Array.from(encoder.encode(uri))
  return {
    tnf: 0x01,
    type: [0x55], // 'U'
    id: [],
    payload: [0x00, ...bytes], // 0x00 = no abbreviation prefix
  }
}

/** Whether this device has NFC hardware (native only). */
export async function isNfcSupported(): Promise<boolean> {
  if (!isNativePlatform()) return false
  try {
    const { supported } = await CapacitorNfc.isSupported()
    return supported
  } catch {
    return false
  }
}

/** Ensure NFC is on; throws a friendly error otherwise. */
async function ensureEnabled(): Promise<void> {
  const { status } = await CapacitorNfc.getStatus()
  if (status === 'NO_NFC') throw new NfcError('This device has no NFC hardware.')
  if (status === 'NFC_DISABLED') {
    throw new NfcError('NFC is turned off. Enable it in system settings, then try again.')
  }
}

/**
 * Read a single NFC tag and return its decoded payload string (e.g.
 * `mae:tag:MT-XXXXXX`). Resolves null if cancelled/timed out.
 */
export async function readNfcTag(timeoutMs = 20000): Promise<string | null> {
  await ensureEnabled()
  return new Promise<string | null>((resolve, reject) => {
    let settled = false
    let handle: { remove: () => Promise<void> } | null = null

    const cleanup = async () => {
      try {
        await handle?.remove()
      } catch {
        // ignore
      }
      try {
        await CapacitorNfc.stopScanning()
      } catch {
        // ignore
      }
    }

    const finish = (value: string | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      void cleanup().then(() => resolve(value))
    }

    const timer = setTimeout(() => finish(null), timeoutMs)

    CapacitorNfc.addListener('nfcEvent', (event) => {
      const value = firstPayload(event)
      if (value) finish(value)
    })
      .then((h) => {
        handle = h
        return CapacitorNfc.startScanning({
          invalidateAfterFirstRead: true,
          alertMessage: 'Hold a Manticore tag near the top of your phone.',
        })
      })
      .catch((err) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        void cleanup().then(() =>
          reject(err instanceof Error ? err : new NfcError('Could not start NFC.')),
        )
      })
  })
}

/**
 * Write a Manticore tag code to a blank/rewritable NFC tag. The user must hold
 * a tag to the phone; resolves once the write completes.
 */
export async function writeNfcTag(code: string, timeoutMs = 25000): Promise<void> {
  return writeNfcPayload(encodeTagPayload(code.toUpperCase()), timeoutMs)
}

/**
 * Write an arbitrary Manticore payload (e.g. an origin-point anchor URI) to a
 * blank/rewritable NFC tag.
 */
export async function writeNfcPayload(uri: string, timeoutMs = 25000): Promise<void> {
  await ensureEnabled()
  const record = uriRecord(uri)

  return new Promise<void>((resolve, reject) => {
    let settled = false
    let handle: { remove: () => Promise<void> } | null = null

    const cleanup = async () => {
      try {
        await handle?.remove()
      } catch {
        // ignore
      }
      try {
        await CapacitorNfc.stopScanning()
      } catch {
        // ignore
      }
    }

    const fail = (err: unknown) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      void cleanup().then(() =>
        reject(err instanceof Error ? err : new NfcError('Could not write the tag.')),
      )
    }

    const succeed = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      void cleanup().then(() => resolve())
    }

    const timer = setTimeout(
      () => fail(new NfcError('Timed out waiting for an NFC tag.')),
      timeoutMs,
    )

    CapacitorNfc.addListener('nfcEvent', () => {
      // A tag is in range — write our payload to it.
      CapacitorNfc.write({ allowFormat: true, records: [record] })
        .then(succeed)
        .catch(fail)
    })
      .then((h) => {
        handle = h
        return CapacitorNfc.startScanning({
          invalidateAfterFirstRead: false,
          alertMessage: 'Hold a blank NFC tag near the top of your phone to program it.',
        })
      })
      .catch(fail)
  })
}

/** Open the system NFC settings page (Android). */
export async function openNfcSettings(): Promise<void> {
  try {
    await CapacitorNfc.showSettings()
  } catch {
    // ignore
  }
}
