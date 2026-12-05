import { Search } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Input } from '@/components/ui/input'
import type { Bbox } from '@/lib/geo'
import { useLocale } from '@/lib/locale'

interface Place {
  name: string
  bbox: Bbox
}
interface PhotonFeature {
  geometry: { coordinates: [number, number] }
  properties: { name?: string; city?: string; county?: string; state?: string; country?: string; extent?: [number, number, number, number] }
}

/**
 * Place search as you type. Photon permits autocomplete (the public Nominatim service does not).
 * Rendered only where the map may load, because it contacts an external provider.
 */
export function PlaceSearch({ initial = '', onPick }: { initial?: string; onPick: (place: Place) => void }) {
  const { t } = useTranslation()
  const locale = useLocale()
  const id = useId()
  const [query, setQuery] = useState(initial)
  const [places, setPlaces] = useState<Place[] | 'failed' | null>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)

  useEffect(() => {
    const q = query.trim()
    if (q.length < 3) return
    const abort = new AbortController()
    const timer = setTimeout(() => {
      // Photon answers in these languages only; otherwise it uses local names.
      const lang = ['en', 'de', 'fr'].includes(locale) ? `&lang=${locale}` : ''
      fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=5${lang}`, { signal: abort.signal })
        .then((r) => (r.ok ? (r.json() as Promise<{ features: PhotonFeature[] }>) : Promise.reject(new Error(String(r.status)))))
        .then(({ features }) => {
          setActive(0)
          setPlaces(
            features.map(({ geometry: { coordinates: c }, properties: p }) => ({
              name: [...new Set([p.name, p.city ?? p.county, p.state, p.country])].filter(Boolean).join(', '),
              // Photon gives west, north, east, south. A place without an extent gets a few kilometres around it.
              bbox: p.extent ? [p.extent[0], p.extent[3], p.extent[2], p.extent[1]] : [c[0] - 0.04, c[1] - 0.03, c[0] + 0.04, c[1] + 0.03],
            })),
          )
        })
        .catch((error: Error) => error.name !== 'AbortError' && setPlaces('failed'))
    }, 300)
    return () => {
      clearTimeout(timer)
      abort.abort()
    }
  }, [query, locale])

  // Fewer than three letters: nothing is asked, and old answers are not shown.
  const answer = query.trim().length < 3 ? null : places
  const list = Array.isArray(answer) ? answer : []
  const pick = (place: Place) => {
    setQuery(place.name)
    setOpen(false)
    onPick(place)
  }
  const expanded = open && answer !== null
  return (
    <div className="relative min-w-0 flex-1" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <label htmlFor={id} className="sr-only">
        {t('search.place')}
      </label>
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <Input
        id={id}
        type="search"
        role="combobox"
        aria-expanded={expanded}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={expanded && list[active] ? `${id}-${active}` : undefined}
        autoComplete="off"
        placeholder={t('search.placeHint')}
        className="pl-9"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false)
          else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setOpen(true)
            if (list.length) setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length)
          } else if (e.key === 'Enter' && expanded && list[active]) {
            e.preventDefault()
            pick(list[active])
          }
        }}
        data-testid="place-search"
      />
      <ul id={`${id}-list`} role="listbox" aria-label={t('search.place')} hidden={!expanded} className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-lg border bg-card py-1 shadow-soft">
        {list.map((place, i) => (
          <li
            key={`${place.name}${i}`}
            id={`${id}-${i}`}
            role="option"
            aria-selected={i === active}
            className="cursor-pointer px-3 py-2.5 text-sm aria-selected:bg-secondary"
            onMouseEnter={() => setActive(i)}
            // mousedown, so the choice lands before the input loses focus
            onMouseDown={(e) => {
              e.preventDefault()
              pick(place)
            }}
          >
            {place.name}
          </li>
        ))}
        {answer !== null && !list.length && (
          <li role="presentation" className="px-3 py-2.5 text-sm text-muted-foreground">
            {t(answer === 'failed' ? 'search.placeFailed' : 'search.placeNone')}
          </li>
        )}
      </ul>
    </div>
  )
}
