import { NavLink } from 'react-router-dom'
import type { ComponentType, SVGProps } from 'react'
import { cn } from '@/lib/cn'
import {
  BoxIcon,
  HomeIcon,
  RadarIcon,
  SettingsIcon,
  TagIcon,
  TreeIcon,
} from '@/components/ui/Icon'

interface NavItem {
  to: string
  label: string
  icon: ComponentType<SVGProps<SVGSVGElement>>
  /** Only mark active on an exact path match (used for the index route). */
  end?: boolean
}

const ITEMS: NavItem[] = [
  { to: '/', label: 'Home', icon: HomeIcon, end: true },
  { to: '/find', label: 'Find', icon: RadarIcon },
  { to: '/items', label: 'Items', icon: TagIcon },
  { to: '/world', label: 'World', icon: TreeIcon },
  { to: '/containers', label: 'Boxes', icon: BoxIcon },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
]

export function BottomNav() {
  return (
    <nav className="sticky bottom-0 z-30 border-t border-border bg-surface/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-2xl items-stretch justify-around px-2 pb-[max(env(safe-area-inset-bottom),0.25rem)] pt-1.5">
        {ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              cn(
                'group flex flex-1 flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10px] font-medium transition-colors duration-200',
                isActive ? 'text-brand-600' : 'text-slate-400 hover:text-slate-600',
              )
            }
          >
            {({ isActive }) => (
              <>
                <span
                  className={cn(
                    'flex h-8 w-10 items-center justify-center rounded-full transition-all duration-200 ease-out',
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
