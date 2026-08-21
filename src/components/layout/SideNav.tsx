import { NavLink } from 'react-router-dom'
import { cn } from '@/lib/cn'
import { NAV_ITEMS } from './navItems'

/** Desktop sidebar — same destinations as the mobile bottom bar. */
export function SideNav() {
  return (
    <aside className="hidden w-56 shrink-0 flex-col border-r border-border bg-surface lg:flex">
      <div className="border-b border-border px-5 py-4">
        <p className="text-sm font-bold text-slate-900">Manticore</p>
        <p className="text-[11px] text-slate-500">Asset Engine</p>
      </div>
      <nav className="flex flex-1 flex-col gap-0.5 p-3">
        {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            replace
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors',
                isActive
                  ? 'bg-brand-50 text-brand-700'
                  : 'text-slate-600 hover:bg-surface-muted hover:text-slate-900',
              )
            }
          >
            <Icon width={20} height={20} className="shrink-0" />
            {label}
          </NavLink>
        ))}
      </nav>
      <p className="border-t border-border px-4 py-3 text-[10px] leading-relaxed text-slate-400">
        Local-first inventory · data stays on this device
      </p>
    </aside>
  )
}
