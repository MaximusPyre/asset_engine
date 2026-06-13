/**
 * Multi-image 3D capture guidance aligned with Meshy & Fal.ai best practices:
 * distinct side views matter more than perfect camera tilt.
 */

export const CAPTURE_ANGLES = [
  { emoji: '⬆️', label: 'Front' },
  { emoji: '➡️', label: 'Right' },
  { emoji: '⬇️', label: 'Back' },
  { emoji: '⬅️', label: 'Left' },
] as const

export function captureGuide(subject: 'item' | 'furniture', mode: 'auto' | 'manual'): string {
  const base =
    subject === 'furniture'
      ? 'Shoot from slightly above (~45°) so tops and legs are visible.'
      : 'Stay at chest height, level with the object.'

  if (mode === 'auto') {
    return `${base} Plain background, even lighting, object fills most of the frame. Tap Start, then walk slowly around it at a steady distance and height — one full circle in about 10 seconds. Meshy & Fal need different sides (front → right → back → left), not the same angle repeated.`
  }

  return `${base} Tap the shutter from every side you can reach — front, right, back, left. Even 4 angles works; more sides = better geometry. Can't get behind it? Front corners beat nothing. Keep the same zoom and lighting across every shot.`
}
