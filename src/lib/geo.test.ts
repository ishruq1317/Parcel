import { expect, test } from 'vitest'
import { fixturePolygon, FIXTURE_AREA_M2, selfIntersecting, tooSmall } from '../../tests/fixtures'
import {
  bboxOf,
  compareIds,
  countFilters,
  DEFAULT_BBOX,
  formatArea,
  formatPrice,
  formatPricePerM2,
  mapsAppUrl,
  parseSearch,
  polygonFrom,
  pricePerM2,
  searchParams,
  svgProjection,
  toAcres,
  toHectares,
  validateBoundary,
  versusMedian,
  type SearchState,
} from './geo'

test('the fixture polygon measures within 1% of its known area', () => {
  const check = validateBoundary(fixturePolygon)
  expect(check.ok).toBe(true)
  if (check.ok) expect(Math.abs(check.area - FIXTURE_AREA_M2) / FIXTURE_AREA_M2).toBeLessThan(0.01)
})

test('geometry rules: one closed ring, no crossing, between 100 m² and 10,000 ha', () => {
  expect(validateBoundary(null)).toEqual({ ok: false, error: 'errors.boundaryMissing' })
  expect(validateBoundary(selfIntersecting)).toEqual({ ok: false, error: 'errors.boundaryCrossing' })
  expect(validateBoundary(tooSmall)).toEqual({ ok: false, error: 'errors.boundaryTooSmall' })
  // About 200 km by 110 km.
  const huge = polygonFrom([[-8, 38], [-6, 38], [-6, 39], [-8, 39]])
  expect(validateBoundary(huge)).toEqual({ ok: false, error: 'errors.boundaryTooLarge' })
  // A search area has no size limits, but still may not cross itself.
  expect(validateBoundary(huge, false).ok).toBe(true)
  expect(validateBoundary(selfIntersecting, false).ok).toBe(false)
  const open = { type: 'Polygon' as const, coordinates: [fixturePolygon.coordinates[0].slice(0, -1)] }
  expect(validateBoundary(open)).toEqual({ ok: false, error: 'errors.boundaryOpen' })
  const withHole = { type: 'Polygon' as const, coordinates: [fixturePolygon.coordinates[0], fixturePolygon.coordinates[0]] }
  expect(validateBoundary(withHole)).toEqual({ ok: false, error: 'errors.boundaryMissing' })
  const outOfRange = polygonFrom([[-7.7, 95], [-7.6, 95], [-7.6, 96]])
  expect(validateBoundary(outOfRange).ok).toBe(false)
  // polygonFrom closes an open ring, and leaves a closed one alone.
  expect(validateBoundary(polygonFrom(fixturePolygon.coordinates[0].slice(0, -1))).ok).toBe(true)
  expect(polygonFrom(fixturePolygon.coordinates[0]).coordinates[0]).toHaveLength(5)
})

test('price per m² and unit conversions', () => {
  expect(pricePerM2(40_000, 20_000)).toBe(2)
  expect(pricePerM2(40_000, 0)).toBeNull()
  expect(pricePerM2(0, 500)).toBeNull()
  expect(toHectares(20_000)).toBe(2)
  expect(toAcres(4046.8564224)).toBeCloseTo(1, 10)
  expect(versusMedian(2.2, 2)).toBe(10)
  expect(versusMedian(1.5, 2)).toBe(-25)
  expect(versusMedian(2, null)).toBeNull()
})

test('figures are formatted for the active locale', () => {
  expect(formatArea(850, 'en')).toBe('850 m²')
  expect(formatArea(23_500, 'en')).toBe('2.35 ha')
  expect(formatArea(23_500, 'de')).toBe('2,35 ha')
  expect(formatArea(4046.8564224 * 12, 'en', 'imperial')).toBe('12 ac')
  expect(formatPrice(125_000, 'en')).toBe('€125,000')
  expect(formatPrice(125_000, 'de').replace(/\s/g, ' ')).toBe('125.000 €')
  expect(formatPricePerM2(2.5, 'en')).toBe('€2.50/m²')
})

test('a search survives the trip through the URL', () => {
  const state: SearchState = {
    bbox: [-7.9, 38.7, -7.6, 38.85],
    filters: { price_min: 10000, price_max: 90000, area_min: 5000, ppm_max: 4.5, land_use: ['forest', 'mixed'], road: true, water: true },
    shape: fixturePolygon,
    q: 'Estremoz',
  }
  const round = parseSearch(new URLSearchParams(searchParams(state).toString()))
  expect(round.bbox).toEqual(state.bbox)
  expect(round.filters).toEqual(state.filters)
  expect(round.q).toBe('Estremoz')
  expect(bboxOf(round.shape!).map((v) => v.toFixed(4))).toEqual(bboxOf(fixturePolygon).map((v) => v.toFixed(4)))
  expect(countFilters(state.filters)).toBe(6)
})

test('a broken URL falls back to safe values instead of failing', () => {
  const state = parseSearch(new URLSearchParams('bbox=1,2,3&price=abc-&use=castle,forest&road=yes&shape=1,1;2,2&area=-5000'))
  expect(state.bbox).toEqual(DEFAULT_BBOX)
  expect(state.filters).toEqual({ land_use: ['forest'], area_max: 5000 })
  expect(state.shape).toBeUndefined()
  expect(parseSearch(new URLSearchParams('bbox=5,5,1,1')).bbox).toEqual(DEFAULT_BBOX)
  expect(countFilters({})).toBe(0)
})

test('"open in my maps app" uses the platform app where there is one', () => {
  expect(mapsAppUrl(38.75, -7.72, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)')).toBe('https://maps.apple.com/?ll=38.75000,-7.72000&q=38.75000,-7.72000')
  expect(mapsAppUrl(38.75, -7.72, 'Mozilla/5.0 (Linux; Android 15)')).toBe('geo:38.75000,-7.72000?q=38.75000,-7.72000')
  expect(mapsAppUrl(38.75, -7.72, 'Mozilla/5.0 (Windows NT 10.0)')).toContain('openstreetmap.org/?mlat=38.75000&mlon=-7.72000')
})

test('the still map projects plots into the picture', () => {
  const box = bboxOf(fixturePolygon)
  const projection = svgProjection(box, 400)
  // 200 m by 100 m: twice as wide as high, north at the top.
  expect(projection.height).toBeCloseTo(200, -1)
  const [x, y] = projection.point([box[0], box[3]])
  expect([Math.round(x), Math.round(y)]).toEqual([0, 0])
  expect(projection.path(fixturePolygon)).toMatch(/^M[\d. ]+L[\d. L]+Z$/)
})

test('a comparison takes well-formed ids from the URL, once each, three at most', () => {
  const id = (n: number) => `10000000-0000-4000-8000-00000000000${n}`
  expect(compareIds(null)).toEqual([])
  expect(compareIds(`${id(1)},nonsense,${id(1)},${id(2)},<script>,${id(3)},${id(4)}`)).toEqual([id(1), id(2), id(3)])
})
