import area from '@turf/area'
import kinks from '@turf/kinks'
import type { Polygon, Position } from 'geojson'

// Pure geometry, price and URL logic. No map library in here, so pages without a map stay small.

export const MIN_AREA_M2 = 100
export const MAX_AREA_M2 = 100_000_000 // 10,000 ha
const M2_PER_ACRE = 4046.8564224

export type Bbox = [west: number, south: number, east: number, north: number]
/** Where the search opens when the URL says nothing: the demo region. */
export const DEFAULT_BBOX: Bbox = [-8.06, 38.63, -7.5, 38.9]

export type BoundaryError = 'errors.boundaryMissing' | 'errors.boundaryOpen' | 'errors.boundaryCrossing' | 'errors.boundaryTooSmall' | 'errors.boundaryTooLarge'
export type BoundaryCheck = { ok: true; area: number } | { ok: false; error: BoundaryError }

/**
 * The same rules the database enforces: one closed ring that does not cross itself, between 100 m² and 10,000 ha.
 * A search area drawn on the map is not a plot: pass `sized = false` to leave the size limits out.
 */
export function validateBoundary(polygon: Polygon | null | undefined, sized = true): BoundaryCheck {
  const ring = polygon?.coordinates?.[0]
  if (!polygon || polygon.type !== 'Polygon' || polygon.coordinates.length !== 1 || !ring || ring.length < 4) return { ok: false, error: 'errors.boundaryMissing' }
  const [first, last] = [ring[0], ring[ring.length - 1]]
  if (first[0] !== last[0] || first[1] !== last[1]) return { ok: false, error: 'errors.boundaryOpen' }
  if (ring.some(([lng, lat]) => !Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 90)) return { ok: false, error: 'errors.boundaryMissing' }
  if (kinks(polygon).features.length > 0) return { ok: false, error: 'errors.boundaryCrossing' }
  const m2 = area(polygon)
  if (sized && m2 < MIN_AREA_M2) return { ok: false, error: 'errors.boundaryTooSmall' }
  if (sized && m2 > MAX_AREA_M2) return { ok: false, error: 'errors.boundaryTooLarge' }
  return { ok: true, area: m2 }
}

/** Closes a ring of positions into a polygon. */
export const polygonFrom = (ring: Position[]): Polygon => ({
  type: 'Polygon',
  coordinates: [ring.length && (ring[0][0] !== ring.at(-1)![0] || ring[0][1] !== ring.at(-1)![1]) ? [...ring, ring[0]] : ring],
})

export function bboxOf(polygon: Polygon): Bbox {
  const [xs, ys] = [polygon.coordinates[0].map((p) => p[0]), polygon.coordinates[0].map((p) => p[1])]
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

/** Grows a box by a share of its size, so a shape does not touch the edge of the map. */
export function padBbox([w, s, e, n]: Bbox, share = 0.25): Bbox {
  const [dx, dy] = [Math.max(e - w, 0.0005) * share, Math.max(n - s, 0.0005) * share]
  return [w - dx, s - dy, e + dx, n + dy]
}

// ── Price and area ────────────────────────────────────────────────────────────

export const pricePerM2 = (price: number, areaM2: number) => (price > 0 && areaM2 > 0 ? price / areaM2 : null)
export const toHectares = (m2: number) => m2 / 10_000
export const toAcres = (m2: number) => m2 / M2_PER_ACRE

export type Units = 'metric' | 'imperial'
const number = (locale: string, digits: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: digits, minimumFractionDigits: 0 })
const fine = (value: number) => (value < 10 ? 2 : value < 100 ? 1 : 0)

export const formatM2 = (m2: number, locale: string) => `${number(locale, 0).format(m2)} m²`
export function formatHectares(m2: number, locale: string) {
  const ha = toHectares(m2)
  return new Intl.NumberFormat(locale, { style: 'unit', unit: 'hectare', maximumFractionDigits: fine(ha) }).format(ha)
}
export function formatAcres(m2: number, locale: string) {
  const acres = toAcres(m2)
  return new Intl.NumberFormat(locale, { style: 'unit', unit: 'acre', maximumFractionDigits: fine(acres) }).format(acres)
}
/** One short figure for cards: m² for small plots, hectares for large ones; acres when the visitor prefers them. */
export function formatArea(m2: number, locale: string, units: Units = 'metric') {
  if (units === 'imperial') return formatAcres(m2, locale)
  return m2 < 10_000 ? formatM2(m2, locale) : formatHectares(m2, locale)
}
export const formatPrice = (eur: number, locale: string) => new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(eur)
export const formatPricePerM2 = (eur: number, locale: string) =>
  `${new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(eur)}/m²`
export function formatDistance(metres: number, locale: string) {
  return metres < 1000
    ? new Intl.NumberFormat(locale, { style: 'unit', unit: 'meter', maximumFractionDigits: 0 }).format(metres)
    : new Intl.NumberFormat(locale, { style: 'unit', unit: 'kilometer', maximumFractionDigits: 1 }).format(metres / 1000)
}

/** How a price per m² compares with the median of similar plots, as a rounded percentage. Null when there is nothing to compare with. */
export const versusMedian = (ppm: number | null, median: number | null) => (ppm && median ? Math.round((ppm / median - 1) * 100) : null)

// ── Search state in the URL ───────────────────────────────────────────────────

export const LAND_USES = ['building', 'agricultural', 'forest', 'mixed'] as const
export type LandUse = (typeof LAND_USES)[number]
export interface Filters {
  price_min?: number
  price_max?: number
  area_min?: number
  area_max?: number
  ppm_min?: number
  ppm_max?: number
  land_use?: LandUse[]
  road?: boolean
  water?: boolean
  power?: boolean
}
export interface SearchState {
  bbox: Bbox
  filters: Filters
  /** A search area the visitor drew. */
  shape?: Polygon
  /** The place text typed into the search box. */
  q?: string
}

const RANGES = ['price', 'area', 'ppm'] as const
const FLAGS = ['road', 'water', 'power'] as const
const positive = (text: string | undefined) => {
  const value = Number(text)
  return text !== undefined && text !== '' && Number.isFinite(value) && value >= 0 ? value : undefined
}
const round5 = (value: number) => Math.round(value * 1e5) / 1e5

export function parseSearch(params: URLSearchParams): SearchState {
  const filters: Filters = {}
  for (const key of RANGES) {
    const [min, max] = (params.get(key) ?? '').split('-')
    const [lo, hi] = [positive(min), positive(max)]
    if (lo !== undefined) filters[`${key}_min`] = lo
    if (hi !== undefined) filters[`${key}_max`] = hi
  }
  const uses = (params.get('use') ?? '').split(',').filter((u): u is LandUse => (LAND_USES as readonly string[]).includes(u))
  if (uses.length) filters.land_use = uses
  for (const key of FLAGS) if (params.get(key) === '1') filters[key] = true

  const box = (params.get('bbox') ?? '').split(',').map(Number)
  const validBox = box.length === 4 && box.every(Number.isFinite) && box[0] < box[2] && box[1] < box[3] && Math.abs(box[1]) <= 90 && Math.abs(box[3]) <= 90
  const ring = (params.get('shape') ?? '')
    .split(';')
    .map((pair) => pair.split(',').map(Number))
    .filter((p) => p.length === 2 && p.every(Number.isFinite))
  const shape = ring.length >= 3 ? polygonFrom(ring) : undefined
  return {
    bbox: validBox ? (box as Bbox) : DEFAULT_BBOX,
    filters,
    shape: shape && validateBoundary(shape, false).ok ? shape : undefined,
    q: params.get('q') || undefined,
  }
}

export function searchParams({ bbox, filters, shape, q }: SearchState): URLSearchParams {
  const params = new URLSearchParams()
  if (q) params.set('q', q)
  params.set('bbox', bbox.map(round5).join(','))
  for (const key of RANGES) {
    const [min, max] = [filters[`${key}_min`], filters[`${key}_max`]]
    if (min !== undefined || max !== undefined) params.set(key, `${min ?? ''}-${max ?? ''}`)
  }
  if (filters.land_use?.length) params.set('use', filters.land_use.join(','))
  for (const key of FLAGS) if (filters[key]) params.set(key, '1')
  if (shape) params.set('shape', shape.coordinates[0].slice(0, -1).map((p) => p.map(round5).join(',')).join(';'))
  return params
}

export const countFilters = (filters: Filters) =>
  RANGES.filter((key) => filters[`${key}_min`] !== undefined || filters[`${key}_max`] !== undefined).length +
  (filters.land_use?.length ? 1 : 0) +
  FLAGS.filter((key) => filters[key]).length

/** Plots that can be compared side by side. */
export const MAX_COMPARE = 3
/** The ids in a compare page's `?ids=`: well-formed, without repeats, three at most. */
export const compareIds = (text: string | null) => [...new Set((text ?? '').split(',').filter((id) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)))].slice(0, MAX_COMPARE)

// ── Other ─────────────────────────────────────────────────────────────────────

/** "Open in my maps app": the platform's own maps app where there is one, OpenStreetMap otherwise. */
export function mapsAppUrl(lat: number, lng: number, platform = navigator.userAgent) {
  const at = `${lat.toFixed(5)},${lng.toFixed(5)}`
  if (/iPhone|iPad|Macintosh/.test(platform)) return `https://maps.apple.com/?ll=${at}&q=${at}`
  if (/Android/.test(platform)) return `geo:${at}?q=${at}`
  return `https://www.openstreetmap.org/?mlat=${lat.toFixed(5)}&mlon=${lng.toFixed(5)}#map=15/${lat.toFixed(5)}/${lng.toFixed(5)}`
}

/** SVG path of polygon rings inside a box, for the still map picture (no tiles, no map library). */
export function svgProjection([w, s, e, n]: Bbox, width: number) {
  const k = Math.cos((((s + n) / 2) * Math.PI) / 180)
  const scale = width / ((e - w) * k)
  const height = (n - s) * scale
  const point = ([lng, lat]: Position) => [(lng - w) * k * scale, (n - lat) * scale] as const
  return {
    height,
    point,
    path: (polygon: Polygon) => polygon.coordinates.map((ring) => `M${ring.map((p) => point(p).map((v) => v.toFixed(1)).join(' ')).join('L')}Z`).join(''),
  }
}

/** SVG path of one polygon scaled to fit a box, north up: the small site plan on cards. */
export function fitPath(polygon: Polygon, width: number, height: number, pad = 12) {
  const box = bboxOf(polygon)
  const k = Math.cos((((box[1] + box[3]) / 2) * Math.PI) / 180)
  const [w, h] = [(box[2] - box[0]) * k || 1e-9, box[3] - box[1] || 1e-9]
  const scale = Math.min((width - 2 * pad) / w, (height - 2 * pad) / h)
  const [ox, oy] = [(width - w * scale) / 2, (height - h * scale) / 2]
  const point = ([lng, lat]: Position) => `${(ox + (lng - box[0]) * k * scale).toFixed(1)} ${(oy + (box[3] - lat) * scale).toFixed(1)}`
  return polygon.coordinates.map((ring) => `M${ring.map(point).join('L')}Z`).join('')
}
