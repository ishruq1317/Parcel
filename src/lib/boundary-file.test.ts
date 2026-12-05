import { expect, test } from 'vitest'
import { fixturePolygon } from '../../tests/fixtures'
import { boundaryFromFile } from './boundary-file'
import { validateBoundary } from './geo'

const file = (value: unknown) => boundaryFromFile('plot.geojson', JSON.stringify(value))

test('finds the plot outline in a feature, a collection or a bare geometry', async () => {
  const feature = { type: 'Feature', properties: {}, geometry: fixturePolygon }
  const point = { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [-7.7, 38.7] } }
  for (const value of [fixturePolygon, feature, { type: 'FeatureCollection', features: [point, feature] }, { type: 'MultiPolygon', coordinates: [fixturePolygon.coordinates] }]) {
    const found = await file(value)
    expect(found && validateBoundary(found).ok).toBe(true)
  }
})

test('drops heights, rounds to seven decimals and closes the ring', async () => {
  const found = await file({
    type: 'Polygon',
    coordinates: [
      [
        [-7.72000000123, 38.7495, 210],
        [-7.7177, 38.7495, 211],
        [-7.7177, 38.7504, 212],
        [-7.72, 38.7504, 212],
      ],
    ],
  })
  expect(found?.coordinates[0]).toEqual([
    [-7.72, 38.7495],
    [-7.7177, 38.7495],
    [-7.7177, 38.7504],
    [-7.72, 38.7504],
    [-7.72, 38.7495],
  ])
})

test('refuses files without one simple polygon', async () => {
  const [outer] = fixturePolygon.coordinates
  expect(await file({ type: 'Polygon', coordinates: [outer, outer] })).toBeNull() // a hole
  expect(await file({ type: 'MultiPolygon', coordinates: [[outer], [outer]] })).toBeNull() // two shapes
  expect(await file({ type: 'Point', coordinates: [-7.7, 38.7] })).toBeNull()
  expect(await file({ type: 'Polygon', coordinates: [[['a', 'b']]] })).toBeNull()
  expect(await boundaryFromFile('notes.geojson', 'not json at all')).toBeNull()
})
