import type { DocumentScanResult } from './documentScanner'
import { ocrBlobForFile } from './documentScanner'

export interface PickedFile {
  blob: Blob
  mimeType: string
  fileName: string
  size: number
}

/** Common vault uploads — images, PDFs, office docs, archives, plain text. */
export const VAULT_FILE_ACCEPT =
  'image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.json,.md,.rtf,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain,text/csv,application/zip,application/json'

function extFromName(name: string): string | undefined {
  const m = /\.([^.]+)$/.exec(name)
  return m?.[1]?.toLowerCase()
}

function mimeFromName(name: string): string {
  const ext = extFromName(name)
  switch (ext) {
    case 'pdf':
      return 'application/pdf'
    case 'png':
      return 'image/png'
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'webp':
      return 'image/webp'
    case 'gif':
      return 'image/gif'
    case 'doc':
      return 'application/msword'
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    case 'xls':
      return 'application/vnd.ms-excel'
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    case 'ppt':
      return 'application/vnd.ms-powerpoint'
    case 'pptx':
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    case 'txt':
    case 'md':
      return 'text/plain'
    case 'csv':
      return 'text/csv'
    case 'zip':
      return 'application/zip'
    case 'json':
      return 'application/json'
    default:
      return 'application/octet-stream'
  }
}

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, '') || name
}

/**
 * Pick one or more files from the device — works on Android, iOS WebView, and
 * desktop/web browsers (including drag-free file dialogs on PC).
 */
export function pickLocalFiles(options?: {
  multiple?: boolean
  accept?: string
}): Promise<PickedFile[]> {
  const { multiple = true, accept = VAULT_FILE_ACCEPT } = options ?? {}
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = multiple
    input.onchange = () => {
      const files = input.files
      if (!files?.length) {
        resolve([])
        return
      }
      const picked: PickedFile[] = []
      for (const file of Array.from(files)) {
        const mimeType = file.type || mimeFromName(file.name)
        picked.push({
          blob: file,
          mimeType,
          fileName: file.name,
          size: file.size,
        })
      }
      resolve(picked)
    }
    input.click()
  })
}

/** Turn a picked file into vault-ready data (OCR on images when available). */
export async function pickedFileToScanResult(file: PickedFile): Promise<DocumentScanResult> {
  const ocrText =
    file.mimeType.startsWith('image/') ? await ocrBlobForFile(file.blob) : undefined
  return {
    blob: file.blob,
    mimeType: file.mimeType,
    fileName: file.fileName,
    ocrText,
    pageCount: file.mimeType.startsWith('image/') ? 1 : undefined,
  }
}

export function displayNameFromFile(file: PickedFile | DocumentScanResult): string {
  return baseName(file.fileName)
}
