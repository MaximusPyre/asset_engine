/** Shape Detection API — Chrome/Edge desktop QR scanning. */
interface BarcodeDetectorOptions {
  formats?: string[]
}

declare class BarcodeDetector {
  constructor(options?: BarcodeDetectorOptions)
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue?: string }>>
}
