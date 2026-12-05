import type { Polygon } from 'geojson'

/** The demo region (Alentejo Central). All seeded plots lie inside. */
export const REGION = { west: -8.2, south: 38.5, east: -7.3, north: 39.0 }

// A rectangle of 200 m (east-west) by 100 m (north-south) at 38.75° N, built from the WGS84 lengths of a degree
// at that latitude (86,929.89 m per degree of longitude, 111,010.69 m per degree of latitude).
const [west, south] = [-7.72, 38.7495]
const [east, north] = [west + 200 / 86929.89, south + 100 / 111010.69]

/** The known fixture: its area is 20,000 m² (2 ha) and its perimeter 600 m. */
export const FIXTURE_AREA_M2 = 20_000
export const fixturePolygon: Polygon = {
  type: 'Polygon',
  coordinates: [
    [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ],
  ],
}

/** A bow-tie: the ring crosses itself. */
export const selfIntersecting: Polygon = {
  type: 'Polygon',
  coordinates: [
    [
      [west, south],
      [east, north],
      [east, south],
      [west, north],
      [west, south],
    ],
  ],
}

/** About 5 m by 5 m: below the 100 m² minimum. */
export const tooSmall: Polygon = {
  type: 'Polygon',
  coordinates: [
    [
      [west, south],
      [west + 0.00006, south],
      [west + 0.00006, south + 0.000045],
      [west, south + 0.000045],
      [west, south],
    ],
  ],
}

/** The fixture moved by a number of metres, so tests do not sit on top of each other. */
export function fixtureAt(eastMetres: number, northMetres: number): Polygon {
  return {
    type: 'Polygon',
    coordinates: [fixturePolygon.coordinates[0].map(([lng, lat]) => [lng + eastMetres / 86929.89, lat + northMetres / 111010.69])],
  }
}
