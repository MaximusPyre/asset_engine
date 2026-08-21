import type { ContainerType } from '@/types'

export interface ContainerTypeMeta {
  /** Stable enum value stored on the container. */
  value: ContainerType
  /** Human-readable label shown in the UI. */
  label: string
  /** Emoji used as a lightweight icon (lists, future widget). */
  emoji: string
  /** Whether containers of this type are mobile by default. */
  defaultMobile: boolean
}

/**
 * Ordered catalogue of container types. `defaultMobile` seeds the mobile flag
 * when a user first picks a type (they can still override it).
 */
export const CONTAINER_TYPES: ContainerTypeMeta[] = [
  { value: 'BOX', label: 'Box', emoji: '📦', defaultMobile: false },
  { value: 'TOTE', label: 'Tote', emoji: '🧺', defaultMobile: false },
  { value: 'BACKPACK', label: 'Backpack', emoji: '🎒', defaultMobile: true },
  { value: 'TOOL_BAG', label: 'Tool bag', emoji: '🧰', defaultMobile: true },
  { value: 'SHELF', label: 'Shelf', emoji: '🗄️', defaultMobile: false },
  { value: 'DRAWER', label: 'Drawer', emoji: '🗃️', defaultMobile: false },
  { value: 'CABINET', label: 'Cabinet', emoji: '🚪', defaultMobile: false },
  { value: 'FILING_CABINET', label: 'Filing cabinet', emoji: '🗄️', defaultMobile: false },
  { value: 'HANGING_FOLDER', label: 'Hanging folder', emoji: '📁', defaultMobile: false },
  { value: 'FILE_BOX', label: 'File box', emoji: '📦', defaultMobile: false },
  { value: 'BINDER', label: 'Binder', emoji: '📒', defaultMobile: false },
  { value: 'VEHICLE', label: 'Vehicle', emoji: '🚚', defaultMobile: true },
  { value: 'SUITCASE', label: 'Suitcase', emoji: '🧳', defaultMobile: true },
  { value: 'PELICAN_CASE', label: 'Pelican case', emoji: '🧱', defaultMobile: true },
  { value: 'CUSTOM', label: 'Custom', emoji: '🔖', defaultMobile: false },
]

const META_BY_VALUE: Record<ContainerType, ContainerTypeMeta> = CONTAINER_TYPES.reduce(
  (acc, meta) => {
    acc[meta.value] = meta
    return acc
  },
  {} as Record<ContainerType, ContainerTypeMeta>,
)

export function containerTypeMeta(type: ContainerType | undefined): ContainerTypeMeta {
  return (type && META_BY_VALUE[type]) || META_BY_VALUE.BOX
}

export function containerEmoji(type: ContainerType | undefined): string {
  return containerTypeMeta(type).emoji
}

export function containerTypeLabel(type: ContainerType | undefined): string {
  return containerTypeMeta(type).label
}

export function defaultMobileFor(type: ContainerType): boolean {
  return containerTypeMeta(type).defaultMobile
}
