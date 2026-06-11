import type { TagMaterial } from '@/types'

export interface TagMaterialMeta {
  value: TagMaterial
  label: string
  emoji: string
  blurb: string
}

export const TAG_MATERIALS: TagMaterialMeta[] = [
  { value: 'sticker', label: 'Sticker', emoji: '🏷️', blurb: 'Waterproof vinyl label' },
  { value: 'keychain', label: 'Keychain', emoji: '🔑', blurb: 'Durable loop tag' },
  { value: 'magnet', label: 'Magnet', emoji: '🧲', blurb: 'Snaps onto metal' },
  { value: 'screw', label: 'Screw-mount', emoji: '🔩', blurb: 'Permanent metal plate' },
  { value: 'ziptie', label: 'Zip-tie', emoji: '🔗', blurb: 'Loops through handles' },
  { value: 'velcro', label: 'Velcro patch', emoji: '🩹', blurb: 'Sticks to fabric/gear' },
  { value: 'clip', label: 'Clip-on', emoji: '📎', blurb: 'Removable, no adhesive' },
  { value: 'hang', label: 'Hang tag', emoji: '🎫', blurb: 'Hangs from anything' },
  { value: 'nfc', label: 'NFC + QR', emoji: '📡', blurb: 'Tap or scan' },
]

const BY_VALUE = new Map(TAG_MATERIALS.map((m) => [m.value, m]))

export function tagMaterialMeta(material?: TagMaterial): TagMaterialMeta | null {
  return material ? (BY_VALUE.get(material) ?? null) : null
}

export function tagMaterialEmoji(material?: TagMaterial): string {
  return tagMaterialMeta(material)?.emoji ?? '🏷️'
}

export function tagMaterialLabel(material?: TagMaterial): string {
  return tagMaterialMeta(material)?.label ?? 'Tag'
}
