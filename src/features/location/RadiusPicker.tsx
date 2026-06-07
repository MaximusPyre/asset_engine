import { useState } from 'react'
import { cn } from '@/lib/cn'
import { DEFAULT_ARRIVAL_RADIUS_METERS, RADIUS_PRESETS } from './config'

interface RadiusPickerProps {
  value: number
  onChange: (meters: number) => void
}

/** Preset + custom arrival geofence radius (meters). */
export function RadiusPicker({ value, onChange }: RadiusPickerProps) {
  const isPreset = (RADIUS_PRESETS as readonly number[]).includes(value)
  const [custom, setCustom] = useState(isPreset ? '' : String(value))

  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium text-slate-700">Arrival radius</span>
      <p className="text-xs text-slate-400">
        GPS notifies you when you enter this area (default{' '}
        {DEFAULT_ARRIVAL_RADIUS_METERS} m). You must leave by 1.5× the radius
        before another alert.
      </p>
      <div className="flex flex-wrap gap-2">
        {RADIUS_PRESETS.map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => {
              onChange(m)
              setCustom('')
            }}
            className={cn(
              'rounded-full border px-3 py-1.5 text-sm font-medium transition-colors',
              value === m && custom === ''
                ? 'border-brand-500 bg-brand-50 text-brand-700'
                : 'border-border bg-white text-slate-600',
            )}
          >
            {m} m
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-600">
        <span className="shrink-0">Custom</span>
        <input
          type="number"
          inputMode="numeric"
          min={10}
          max={5000}
          placeholder="meters"
          value={custom}
          onChange={(e) => {
            setCustom(e.target.value)
            const n = Number.parseInt(e.target.value, 10)
            if (Number.isFinite(n) && n >= 10) onChange(n)
          }}
          className="w-24 rounded-lg border border-border px-2 py-1.5 text-sm focus:border-brand-400 focus:outline-none"
        />
        <span>m</span>
      </label>
    </div>
  )
}
