import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/cn'
import { Spinner } from '@/components/ui/Spinner'
import { searchAddresses, resolveSuggestion, type AddressSuggestion } from './geocoding'
import type { GeocodedAddress } from './geocoding'

interface AddressAutocompleteProps {
  value: string
  onChange: (address: string) => void
  onResolved: (result: GeocodedAddress) => void
  error?: string
}

/** Address field with autocomplete (Google Places or OpenStreetMap fallback). */
export function AddressAutocomplete({
  value,
  onChange,
  onResolved,
  error,
}: AddressAutocompleteProps) {
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([])
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const [pickError, setPickError] = useState<string>()
  const debounce = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    if (debounce.current) clearTimeout(debounce.current)
    if (value.trim().length < 3) {
      setSuggestions([])
      return
    }
    debounce.current = setTimeout(async () => {
      setLoading(true)
      try {
        const rows = await searchAddresses(value)
        setSuggestions(rows)
        setOpen(rows.length > 0)
      } catch {
        setSuggestions([])
      } finally {
        setLoading(false)
      }
    }, 350)
    return () => {
      if (debounce.current) clearTimeout(debounce.current)
    }
  }, [value])

  const pick = async (s: AddressSuggestion) => {
    setPickError(undefined)
    setOpen(false)
    setLoading(true)
    try {
      const resolved = await resolveSuggestion(s)
      onChange(resolved.formattedAddress)
      onResolved(resolved)
    } catch {
      setPickError('Could not resolve that address. Try another result.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="relative flex flex-col gap-1.5">
      <label htmlFor="address-input" className="text-sm font-medium text-slate-700">
        Address
      </label>
      <div className="relative">
        <input
          id="address-input"
          type="text"
          placeholder="Start typing an address…"
          value={value}
          onChange={(e) => {
            onChange(e.target.value)
            setOpen(true)
          }}
          onFocus={() => suggestions.length > 0 && setOpen(true)}
          className={cn(
            'w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm shadow-sm focus:outline-none focus:ring-2',
            error || pickError
              ? 'border-red-400 focus:border-red-400 focus:ring-red-100'
              : 'border-border focus:border-brand-400 focus:ring-brand-100',
          )}
        />
        {loading && (
          <Spinner className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2" />
        )}
      </div>
      {(error || pickError) && (
        <p className="text-xs text-red-600">{error || pickError}</p>
      )}
      {open && suggestions.length > 0 && (
        <ul className="absolute z-20 mt-[4.5rem] max-h-48 w-full overflow-y-auto rounded-xl border border-border bg-white shadow-lg">
          {suggestions.map((s, i) => (
            <li key={`${s.placeId ?? s.label}-${i}`}>
              <button
                type="button"
                className="w-full px-3 py-2.5 text-left text-sm text-slate-700 hover:bg-surface-muted active:bg-surface-muted"
                onClick={() => pick(s)}
              >
                {s.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
