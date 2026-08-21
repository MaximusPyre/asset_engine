import type { ComponentType, SVGProps } from 'react'
import {
  BoxIcon,
  HomeIcon,
  RadarIcon,
  SettingsIcon,
  TagIcon,
} from '@/components/ui/Icon'
import { isSurfaceEnabled } from '@/features/product/surface'

export interface NavItem {
  to: string
  label: string
  icon: ComponentType<SVGProps<SVGSVGElement>>
  end?: boolean
}

const ALL_NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Home', icon: HomeIcon, end: true },
  { to: '/find', label: 'Find', icon: RadarIcon },
  { to: '/items', label: 'Items', icon: TagIcon },
  { to: '/containers', label: 'Containers', icon: BoxIcon },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
]

/** Primary chrome — lean inventory surface only. */
export const NAV_ITEMS: NavItem[] = ALL_NAV_ITEMS.filter(() => true)

// Keep helper for optional surfaces if re-enabled later.
export function buildNavItems(): NavItem[] {
  void isSurfaceEnabled
  return ALL_NAV_ITEMS
}
