import { cn } from '@/lib/cn'

/** Curated, corporate-friendly accent palette. */
export const PALETTE = [
  '#4f46e5', // indigo
  '#0ea5e9', // sky
  '#0d9488', // teal
  '#16a34a', // green
  '#ca8a04', // amber
  '#ea580c', // orange
  '#dc2626', // red
  '#db2777', // pink
  '#7c3aed', // violet
  '#475569', // slate
] as const

export const DEFAULT_COLOR = PALETTE[0]

interface ColorPickerProps {
  value: string
  onChange: (color: string) => void
  label?: string
}

export function ColorPicker({ value, onChange, label = 'Accent colour' }: ColorPickerProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <div className="flex flex-wrap gap-2.5">
        {PALETTE.map((color) => (
          <button
            key={color}
            type="button"
            aria-label={`Select colour ${color}`}
            onClick={() => onChange(color)}
            className={cn(
              'h-9 w-9 rounded-full border-2 transition-transform',
              value === color
                ? 'scale-110 border-slate-900'
                : 'border-white shadow-sm',
            )}
            style={{ backgroundColor: color }}
          />
        ))}
      </div>
    </div>
  )
}
