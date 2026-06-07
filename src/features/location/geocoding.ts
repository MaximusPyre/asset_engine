import { GOOGLE_PLACES_API_KEY } from './config'

export interface GeocodedAddress {
  formattedAddress: string
  latitude: number
  longitude: number
  placeId?: string
}

export interface AddressSuggestion {
  label: string
  placeId?: string
  /** Present when suggestion came from Nominatim (no place id). */
  latitude?: number
  longitude?: number
}

const NOMINATIM_HEADERS = {
  Accept: 'application/json',
  'User-Agent': 'ManticoreAssetEngine/1.0',
}

/** Autocomplete: Google Places when configured, otherwise OpenStreetMap Nominatim. */
export async function searchAddresses(query: string): Promise<AddressSuggestion[]> {
  const q = query.trim()
  if (q.length < 3) return []
  if (GOOGLE_PLACES_API_KEY) {
    try {
      return await googleAutocomplete(q)
    } catch {
      // fall through to Nominatim
    }
  }
  return nominatimSearch(q)
}

/** Resolve a suggestion to coordinates + formatted address. */
export async function resolveSuggestion(suggestion: AddressSuggestion): Promise<GeocodedAddress> {
  if (suggestion.placeId && GOOGLE_PLACES_API_KEY) {
    return googlePlaceDetails(suggestion.placeId)
  }
  if (suggestion.latitude != null && suggestion.longitude != null) {
    const rev = await reverseGeocode(suggestion.latitude, suggestion.longitude)
    return {
      formattedAddress: rev?.formattedAddress ?? suggestion.label,
      latitude: suggestion.latitude,
      longitude: suggestion.longitude,
    }
  }
  const results = await nominatimSearch(suggestion.label)
  const hit = results.find((r) => r.label === suggestion.label) ?? results[0]
  if (!hit?.latitude || hit.longitude == null) {
    throw new Error('Could not resolve that address.')
  }
  return {
    formattedAddress: hit.label,
    latitude: hit.latitude,
    longitude: hit.longitude,
  }
}

export async function reverseGeocode(
  latitude: number,
  longitude: number,
): Promise<GeocodedAddress | null> {
  if (GOOGLE_PLACES_API_KEY) {
    try {
      const url = new URL('https://maps.googleapis.com/maps/api/geocode/json')
      url.searchParams.set('latlng', `${latitude},${longitude}`)
      url.searchParams.set('key', GOOGLE_PLACES_API_KEY)
      const res = await fetch(url.toString())
      const data = (await res.json()) as {
        results?: { formatted_address: string; place_id: string; geometry: { location: { lat: number; lng: number } } }[]
      }
      const top = data.results?.[0]
      if (top) {
        return {
          formattedAddress: top.formatted_address,
          latitude: top.geometry.location.lat,
          longitude: top.geometry.location.lng,
          placeId: top.place_id,
        }
      }
    } catch {
      // fall through
    }
  }
  const url = new URL('https://nominatim.openstreetmap.org/reverse')
  url.searchParams.set('lat', String(latitude))
  url.searchParams.set('lon', String(longitude))
  url.searchParams.set('format', 'json')
  const res = await fetch(url.toString(), { headers: NOMINATIM_HEADERS })
  if (!res.ok) return null
  const data = (await res.json()) as { display_name?: string }
  if (!data.display_name) return null
  return { formattedAddress: data.display_name, latitude, longitude }
}

async function googleAutocomplete(input: string): Promise<AddressSuggestion[]> {
  const url = new URL('https://maps.googleapis.com/maps/api/place/autocomplete/json')
  url.searchParams.set('input', input)
  url.searchParams.set('key', GOOGLE_PLACES_API_KEY!)
  const res = await fetch(url.toString())
  const data = (await res.json()) as {
    predictions?: { description: string; place_id: string }[]
    status?: string
  }
  if (data.status && data.status !== 'OK' && data.status !== 'ZERO_RESULTS') {
    throw new Error(data.status)
  }
  return (data.predictions ?? []).map((p) => ({
    label: p.description,
    placeId: p.place_id,
  }))
}

async function googlePlaceDetails(placeId: string): Promise<GeocodedAddress> {
  const url = new URL('https://maps.googleapis.com/maps/api/place/details/json')
  url.searchParams.set('place_id', placeId)
  url.searchParams.set('fields', 'formatted_address,geometry,place_id')
  url.searchParams.set('key', GOOGLE_PLACES_API_KEY!)
  const res = await fetch(url.toString())
  const data = (await res.json()) as {
    result?: {
      formatted_address: string
      place_id: string
      geometry: { location: { lat: number; lng: number } }
    }
  }
  const r = data.result
  if (!r) throw new Error('Place not found')
  return {
    formattedAddress: r.formatted_address,
    latitude: r.geometry.location.lat,
    longitude: r.geometry.location.lng,
    placeId: r.place_id,
  }
}

async function nominatimSearch(query: string): Promise<AddressSuggestion[]> {
  const url = new URL('https://nominatim.openstreetmap.org/search')
  url.searchParams.set('q', query)
  url.searchParams.set('format', 'json')
  url.searchParams.set('addressdetails', '0')
  url.searchParams.set('limit', '6')
  const res = await fetch(url.toString(), { headers: NOMINATIM_HEADERS })
  if (!res.ok) return []
  const rows = (await res.json()) as { display_name: string; lat: string; lon: string }[]
  return rows.map((r) => ({
    label: r.display_name,
    latitude: Number.parseFloat(r.lat),
    longitude: Number.parseFloat(r.lon),
  }))
}
