import QRCode from 'qrcode'
import { registerPlugin } from '@capacitor/core'
import { Printer } from '@capgo/capacitor-printer'
import { encodeBoxPayload } from './qr'
import { isNativePlatform } from './platform'
import { getPlatform } from './platform'

/** Native label print with explicit thermal paper dimensions (Android). */
interface ManticoreLabelPrintPlugin {
  print(opts: {
    data: string
    widthMm: number
    heightMm: number
    cupsMediaId?: string
    ippMediaKeyword?: string
    name?: string
  }): Promise<void>
}
const ManticoreLabelPrint = registerPlugin<ManticoreLabelPrintPlugin>('ManticoreLabelPrint')

/** Native "Save as…" via Android's Storage Access Framework. */
interface ManticoreFilesPlugin {
  saveAs(opts: {
    sourcePath: string
    filename: string
    mimeType: string
  }): Promise<{ saved: boolean; canceled: boolean; uri?: string }>
}
const ManticoreFiles = registerPlugin<ManticoreFilesPlugin>('ManticoreFiles')

export interface LabelContent {
  code: string
  label: string
  roomName?: string
  /** Override QR payload (e.g. `mae:anchor:…`). Defaults to box code. */
  qrPayload?: string
  showLabel: boolean
  showCode: boolean
  showRoom: boolean
}

export interface RenderOptions extends LabelContent {
  widthMm: number
  heightMm: number
  /** Output resolution; 300dpi is crisp for thermal printers. */
  dpi?: number
}

const mmToPx = (mm: number, dpi: number) => Math.round((mm / 25.4) * dpi)

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

/** Render a print-ready label (QR + text) to a canvas at physical size. */
export async function renderLabelCanvas(
  opts: RenderOptions,
): Promise<HTMLCanvasElement> {
  const dpi = opts.dpi ?? 300
  const W = mmToPx(opts.widthMm, dpi)
  const H = mmToPx(opts.heightMm, dpi)
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, W, H)

  const pad = Math.max(Math.round(Math.min(W, H) * 0.07), 6)
  const contentW = W - pad * 2
  const contentH = H - pad * 2

  const qrUrl = await QRCode.toDataURL(opts.qrPayload ?? encodeBoxPayload(opts.code), {
    errorCorrectionLevel: 'M',
    margin: 1,
    scale: 10,
    color: { dark: '#000000', light: '#ffffff' },
  })
  const qrImg = await loadImage(qrUrl)

  const lines = buildLines(opts)
  const hasText = lines.length > 0
  const tiny = Math.min(opts.widthMm, opts.heightMm) <= 16

  if (!hasText || tiny) {
    // QR-centric: largest QR that fits, optional code beneath if room allows.
    const showCodeOnly = tiny && opts.showCode
    const qrMax = showCodeOnly
      ? Math.min(contentW, contentH * 0.78)
      : Math.min(contentW, contentH)
    const qrSize = qrMax
    const qx = (W - qrSize) / 2
    const qy = showCodeOnly ? pad : (H - qrSize) / 2
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(qrImg, qx, qy, qrSize, qrSize)
    if (showCodeOnly) {
      drawFitted(ctx, opts.code, {
        x: W / 2,
        y: qy + qrSize + (H - (qy + qrSize)) / 2,
        maxW: contentW,
        px: (H - (qy + qrSize)) * 0.55,
        align: 'center',
        font: 'mono',
        weight: '700',
        color: '#000000',
      })
    }
    return canvas
  }

  const landscape = W >= H * 1.08

  if (landscape) {
    const qrSize = Math.min(contentH, contentW * 0.46)
    const qx = pad
    const qy = (H - qrSize) / 2
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(qrImg, qx, qy, qrSize, qrSize)

    const gap = Math.round(pad * 0.8)
    const textX = qx + qrSize + gap
    const textW = W - textX - pad
    drawTextBlock(ctx, lines, textX, pad, textW, contentH, 'left', H)
  } else {
    const qrSize = Math.min(contentW, contentH * 0.6)
    const qx = (W - qrSize) / 2
    const qy = pad
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(qrImg, qx, qy, qrSize, qrSize)

    const gap = Math.round(pad * 0.6)
    const textY = qy + qrSize + gap
    const textH = H - textY - pad
    drawTextBlock(ctx, lines, pad, textY, contentW, textH, 'center', H)
  }

  return canvas
}

interface Line {
  text: string
  weight: string
  font: 'sans' | 'mono'
  rel: number
  color: string
}

function buildLines(opts: LabelContent): Line[] {
  const lines: Line[] = []
  if (opts.showLabel && opts.label.trim()) {
    lines.push({ text: opts.label.trim(), weight: '700', font: 'sans', rel: 0.2, color: '#000000' })
  }
  if (opts.showCode && opts.code.trim()) {
    lines.push({ text: opts.code.trim(), weight: '600', font: 'mono', rel: 0.15, color: '#111111' })
  }
  if (opts.showRoom && opts.roomName?.trim()) {
    lines.push({ text: opts.roomName.trim(), weight: '500', font: 'sans', rel: 0.13, color: '#444444' })
  }
  return lines
}

function fontString(px: number, weight: string, font: 'sans' | 'mono'): string {
  const family =
    font === 'mono'
      ? 'ui-monospace, "SF Mono", Menlo, Consolas, monospace'
      : 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
  return `${weight} ${Math.max(6, Math.round(px))}px ${family}`
}

/** Lay out a vertical stack of text lines, vertically centred in the box. */
function drawTextBlock(
  ctx: CanvasRenderingContext2D,
  lines: Line[],
  x: number,
  y: number,
  maxW: number,
  maxH: number,
  align: 'left' | 'center',
  H: number,
) {
  const totalRel = lines.reduce((s, l) => s + l.rel, 0)
  const gapRel = 0.45
  // Scale so the stack fits the available height.
  const naturalH = H * totalRel * (1 + gapRel)
  const scale = Math.min(1.2, maxH / naturalH)

  const sized = lines.map((l) => {
    let px = H * l.rel * scale
    ctx.font = fontString(px, l.weight, l.font)
    while (ctx.measureText(l.text).width > maxW && px > 6) {
      px -= 1
      ctx.font = fontString(px, l.weight, l.font)
    }
    return { ...l, px }
  })

  const gap = Math.max(2, H * 0.02 * scale)
  const stackH = sized.reduce((s, l) => s + l.px, 0) + gap * (sized.length - 1)
  let cursor = y + (maxH - stackH) / 2

  const cx = align === 'center' ? x + maxW / 2 : x
  ctx.textAlign = align
  ctx.textBaseline = 'top'
  for (const l of sized) {
    ctx.font = fontString(l.px, l.weight, l.font)
    ctx.fillStyle = l.color
    ctx.fillText(ellipsize(ctx, l.text, maxW), cx, cursor)
    cursor += l.px + gap
  }
}

function drawFitted(
  ctx: CanvasRenderingContext2D,
  text: string,
  o: {
    x: number
    y: number
    maxW: number
    px: number
    align: CanvasTextAlign
    font: 'sans' | 'mono'
    weight: string
    color: string
  },
) {
  let px = o.px
  ctx.font = fontString(px, o.weight, o.font)
  while (ctx.measureText(text).width > o.maxW && px > 6) {
    px -= 1
    ctx.font = fontString(px, o.weight, o.font)
  }
  ctx.textAlign = o.align
  ctx.textBaseline = 'middle'
  ctx.fillStyle = o.color
  ctx.fillText(text, o.x, o.y)
}

function ellipsize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number,
): string {
  if (ctx.measureText(text).width <= maxW) return text
  let t = text
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) {
    t = t.slice(0, -1)
  }
  return t + '…'
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve) =>
    canvas.toBlob((b) => resolve(b!), 'image/png'),
  )
}

/** Build a PDF sized exactly to the label. */
export async function labelPdfBlob(
  canvas: HTMLCanvasElement,
  widthMm: number,
  heightMm: number,
): Promise<Blob> {
  const { jsPDF } = await import('jspdf')
  const orientation = widthMm >= heightMm ? 'landscape' : 'portrait'
  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: [widthMm, heightMm],
  })
  doc.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, widthMm, heightMm)
  return doc.output('blob')
}

/**
 * Send the label to the system print dialog at its exact physical size.
 * On Android/iOS the WebView ignores window.print(), so we hand a PDF to the
 * native PrintManager; on the web we use a sized print iframe.
 */
export async function printLabel(
  canvas: HTMLCanvasElement,
  widthMm: number,
  heightMm: number,
  name: string,
  cupsMediaId?: string,
  ippMediaKeyword?: string,
): Promise<void> {
  const dataUrl = canvas.toDataURL('image/png')

  if (isNativePlatform()) {
    const data = dataUrl.split(',')[1]
    if (getPlatform() === 'android') {
      // CUPS/DroidPrint: PDF at exact size + PPD media id (e.g. w162h90).
      await ManticoreLabelPrint.print({
        data,
        widthMm,
        heightMm,
        cupsMediaId,
        ippMediaKeyword,
        name: `${name} label`,
      })
      return
    }
    // iOS: HTML print with exact @page dimensions.
    await Printer.printHtml({
      name: `${name} label`,
      html: labelPrintHtml(dataUrl, widthMm, heightMm),
    })
    return
  }
  printLabelImages([dataUrl], widthMm, heightMm)
}

/** Print label images via sized HTML pages (inches). Avoids Chrome PDF-plugin rotation and blank prints. */
function printLabelImages(imageDataUrls: string[], widthMm: number, heightMm: number): void {
  openPrintDocument(buildLabelPrintHtml(imageDataUrls, widthMm, heightMm))
}

function mmToIn(mm: number): string {
  return (mm / 25.4).toFixed(4)
}

function buildLabelPrintHtml(imageDataUrls: string[], widthMm: number, heightMm: number): string {
  const wIn = mmToIn(widthMm)
  const hIn = mmToIn(heightMm)
  const pages = imageDataUrls
    .map((src) => `<div class="label"><img src="${src}" alt=""></div>`)
    .join('')
  return (
    `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Manticore labels</title><style>` +
    `@page{size:${wIn}in ${hIn}in;margin:0;}` +
    `*{box-sizing:border-box;margin:0;padding:0;}` +
    `.label{width:${wIn}in;height:${hIn}in;overflow:hidden;break-after:page;page-break-after:always;}` +
    `.label:last-child{break-after:auto;page-break-after:auto;}` +
    `.label img{width:${wIn}in;height:${hIn}in;display:block;object-fit:fill;image-rendering:pixelated;}` +
    `@media print{html,body{width:${wIn}in;height:${hIn}in;}}` +
    `</style></head><body>${pages}</body></html>`
  )
}

/** Open a print window and wait for images before calling print(). */
function openPrintDocument(html: string): void {
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }))
  let cleaned = false
  const cleanup = () => {
    if (cleaned) return
    cleaned = true
    URL.revokeObjectURL(url)
  }

  const win = window.open(url, '_blank')
  if (!win) {
    cleanup()
    throw new Error('Pop-up blocked — allow pop-ups for this site, or use Download PDF.')
  }

  const pollClosed = window.setInterval(() => {
    if (win.closed) {
      cleanup()
      window.clearInterval(pollClosed)
    }
  }, 500)
  window.setTimeout(() => {
    cleanup()
    window.clearInterval(pollClosed)
  }, 10 * 60 * 1000)

  const imagesReady = () => {
    try {
      const imgs = [...win.document.images]
      return imgs.length > 0 && imgs.every((i) => i.complete && i.naturalWidth > 0)
    } catch {
      return false
    }
  }

  const runPrint = () => {
    if (win.closed) return
    if (!imagesReady()) {
      window.setTimeout(runPrint, 100)
      return
    }
    win.focus()
    win.addEventListener(
      'afterprint',
      () => {
        cleanup()
        try {
          win.close()
        } catch {
          // ignore
        }
      },
      { once: true },
    )
    win.print()
  }

  win.addEventListener('load', () => window.setTimeout(runPrint, 150))
}

/** Print many labels in one dialog (web / PC print station). */
export async function printLabelsBatch(
  items: LabelContent[],
  widthMm: number,
  heightMm: number,
): Promise<void> {
  if (items.length === 0) return
  const images: string[] = []
  for (const item of items) {
    const canvas = await renderLabelCanvas({ ...item, widthMm, heightMm, dpi: 300 })
    images.push(canvas.toDataURL('image/png'))
  }
  printLabelImages(images, widthMm, heightMm)
}

/** Multi-label PDF download. */
export async function labelsPdfBlob(
  items: LabelContent[],
  widthMm: number,
  heightMm: number,
): Promise<Blob> {
  const { jsPDF } = await import('jspdf')
  const orientation = widthMm >= heightMm ? 'landscape' : 'portrait'
  let doc: InstanceType<typeof jsPDF> | null = null
  for (const item of items) {
    const canvas = await renderLabelCanvas({ ...item, widthMm, heightMm, dpi: 300 })
    if (!doc) {
      doc = new jsPDF({ orientation, unit: 'mm', format: [widthMm, heightMm] })
    } else {
      doc.addPage([widthMm, heightMm], orientation)
    }
    doc.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, widthMm, heightMm)
  }
  return doc!.output('blob')
}

/** Share an exact-size PDF — often works better than the system print UI with CUPS Link. */
export async function shareLabelPdf(
  canvas: HTMLCanvasElement,
  widthMm: number,
  heightMm: number,
  filename: string,
  title: string,
): Promise<void> {
  const blob = await labelPdfBlob(canvas, widthMm, heightMm)
  await shareOrDownload(blob, filename, title)
}

function labelPrintHtml(dataUrl: string, widthMm: number, heightMm: number): string {
  return (
    `<!DOCTYPE html><html><head><meta charset="utf-8"><style>` +
    `@page{size:${widthMm}mm ${heightMm}mm;margin:0;}` +
    `html,body{margin:0;padding:0;width:${widthMm}mm;height:${heightMm}mm;}` +
    `img{width:100%;height:100%;display:block;object-fit:fill;}` +
    `</style></head><body><img src="${dataUrl}"></body></html>`
  )
}

/**
 * Save a file to the device's public Documents folder (Documents/Manticore).
 * Returns the human-readable location, or null when saving wasn't possible.
 */
export async function saveToDevice(blob: Blob, filename: string): Promise<string | null> {
  if (!isNativePlatform()) return null
  try {
    const { Filesystem, Directory } = await import('@capacitor/filesystem')
    await Filesystem.writeFile({
      path: `Manticore/${filename}`,
      data: await blobToBase64(blob),
      directory: Directory.Documents,
      recursive: true,
    })
    return `Documents/Manticore/${filename}`
  } catch {
    // Scoped-storage edge cases on older Android — the share path still works.
    return null
  }
}

type ExportAction = 'folder' | 'share' | 'done'

/**
 * In-app bottom sheet asking what to do with an exported file. Pure DOM (no
 * React) so any code path — labels, backups, reports, STLs — can call it.
 */
function chooseExportAction(filename: string, savedTo: string | null): Promise<ExportAction> {
  return new Promise((resolve) => {
    const overlay = document.createElement('div')
    overlay.style.cssText =
      'position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,.55);display:flex;align-items:flex-end;justify-content:center;'
    const sheet = document.createElement('div')
    sheet.style.cssText =
      'background:#fff;border-radius:20px 20px 0 0;padding:20px 16px calc(20px + env(safe-area-inset-bottom));width:100%;max-width:480px;font-family:system-ui,sans-serif;'
    const finish = (action: ExportAction) => {
      overlay.remove()
      resolve(action)
    }
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) finish('done')
    })

    const title = document.createElement('p')
    title.textContent = filename
    title.style.cssText =
      'margin:0 0 2px;font-weight:700;font-size:15px;color:#0f172a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'
    const sub = document.createElement('p')
    sub.textContent = savedTo ? `Copy saved to ${savedTo}` : 'Ready to export'
    sub.style.cssText = 'margin:0 0 14px;font-size:12px;color:#64748b;'
    sheet.append(title, sub)

    const mkBtn = (label: string, action: ExportAction, primary = false) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = label
      b.style.cssText = `display:block;width:100%;margin-bottom:8px;padding:13px;border-radius:14px;border:none;font-size:15px;font-weight:600;${
        primary ? 'background:#4f46e5;color:#fff;' : 'background:#f1f5f9;color:#0f172a;'
      }`
      b.addEventListener('click', () => finish(action))
      sheet.appendChild(b)
    }
    mkBtn('📁 Save to a folder on this device…', 'folder', true)
    mkBtn('📤 Share…', 'share')
    mkBtn(savedTo ? '✓ Done (already in Documents)' : '✕ Cancel', 'done')

    overlay.appendChild(sheet)
    document.body.appendChild(overlay)
  })
}

/**
 * Export a file. On native: a quiet permanent copy goes to
 * Documents/Manticore first, then a sheet asks whether to save it to a
 * user-picked folder (Storage Access Framework — any folder, SD card,
 * cloud drive) or hand it to the share sheet. On web: Web Share or download.
 */
export async function shareOrDownload(
  blob: Blob,
  filename: string,
  title: string,
): Promise<void> {
  // Native: the WebView can neither use the Web Share API with files nor
  // download blob: URLs, so both web paths silently no-op. Write the file to
  // app cache, then let the user choose save-as or share.
  if (isNativePlatform()) {
    const saved = await saveToDevice(blob, filename)
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([
      import('@capacitor/filesystem'),
      import('@capacitor/share'),
    ])
    const { uri } = await Filesystem.writeFile({
      path: filename,
      data: await blobToBase64(blob),
      directory: Directory.Cache,
    })

    const action = await chooseExportAction(filename, saved)
    if (action === 'folder') {
      await ManticoreFiles.saveAs({
        sourcePath: uri,
        filename,
        mimeType: blob.type || 'application/octet-stream',
      })
    } else if (action === 'share') {
      await Share.share({
        title: saved ? `${title} (saved to ${saved})` : title,
        files: [uri],
      })
    }
    return
  }

  try {
    const file = new File([blob], filename, { type: blob.type })
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title })
      return
    }
  } catch {
    // fall through to download
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = reader.result as string
      resolve(dataUrl.slice(dataUrl.indexOf(',') + 1))
    }
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
