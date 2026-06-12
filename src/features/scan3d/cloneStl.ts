import { shareOrDownload } from '@/lib/labelRender'

/**
 * "Clone Item": convert a scanned GLB mesh into a binary STL and hand it to
 * the share sheet. STL is the universal 3D-print format — Bambu Handy /
 * Bambu Studio / any slicer opens it, slices it, and sends it to the
 * printer. (Printers only accept sliced G-code/3MF, so slicing has to happen
 * in the vendor's slicer — this gets the model one tap away from that.)
 *
 * three.js is imported dynamically so this stays out of the startup bundle.
 */
export async function exportCloneStl(glb: Blob, name: string): Promise<void> {
  const [{ GLTFLoader }, { STLExporter }] = await Promise.all([
    import('three/examples/jsm/loaders/GLTFLoader.js'),
    import('three/examples/jsm/exporters/STLExporter.js'),
  ])

  const buffer = await glb.arrayBuffer()
  const gltf = await new Promise<{ scene: import('three').Group }>((resolve, reject) => {
    new GLTFLoader().parse(buffer, '', resolve, reject)
  })

  gltf.scene.updateMatrixWorld(true)
  const stl = new STLExporter().parse(gltf.scene, { binary: true })
  const blob = new Blob([stl as DataView<ArrayBuffer>], { type: 'model/stl' })

  const safe = name.replace(/[^\w-]+/g, '_').slice(0, 40) || 'clone'
  await shareOrDownload(blob, `${safe}.stl`, 'Clone Item — 3D print file')
}
