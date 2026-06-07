import { NavLink } from 'react-router-dom'
import type { ComponentType, SVGProps } from 'react'
import { cn } from '@/lib/cn'
import {
  BoxIcon,
  BuildingIcon,
  RoomsIcon,
  ScanIcon,
  SettingsIcon,
} from '@/components/ui/Icon'

interface NavItem {
  to: string
  label: string
  icon: ComponentType<SVGProps<SVGSVGElement>>
}

const ITEMS: NavItem[] = [
  { to: '/buildings', label: 'Buildings', icon: BuildingIcon },
  { to: '/rooms', label: 'Rooms', icon: RoomsIcon },
  { to: '/containers', label: 'Containers', icon: BoxIcon },
  { to: '/scan', label: 'Scan', icon: ScanIcon },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
]

export function BottomNav() {
  return (
    <nav className="sticky bottom-0 z-30 border-t border-border bg-surface/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-2xl items-stretch justify-around px-2 pb-[max(env(safe-area-inset-bottom),0.25rem)] pt-1.5">
        {ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              cn(
                'group flex flex-1 flex-col items-center gap-1 rounded-xl py-1.5 text-xs font-medium transition-colors duration-200',
                isActive ? 'text-brand-600' : 'text-slate-400 hover:text-slate-600',
              )
            }
          >
            {({ isActive }) => (
              <>
                <span
                  className={cn(
                    'flex h-8 w-12 items-center justify-center rounded-full transition-all duration-200 ease-out',
                    isActive ? 'bg-brand-50' : 'bg-transparent',
                  )}
                >
                  <Icon
                    width={22}
                    height={22}
                    className={cn(
                      'transition-transform duration-200 ease-out',
                      isActive ? 'scale-110' : 'scale-100 group-active:scale-90',
                    )}
                  />
                </span>
                {label}
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  )
}
