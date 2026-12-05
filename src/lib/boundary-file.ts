import type { Polygon, Position } from 'geojson'

export const MAX_BOUNDARY_FILE_BYTES = 1024 * 1024
const round7 = (n: number) => Math.round(n * 1e7) / 1e7

/** The first polygon anywhere in a GeoJSON value. A multi-polygon counts only when it is a single shape. */
function findRings(node: unknown): unknown {
  if (!node || typeof node !== 'object') return null
  const g = node as { type?: string; features?: unknown[]; geometry?: unknown; geometries?: unknown[]; coordinates?: unknown[] }
  if (g.type === 'Polygon') return g.coordinates
  if (g.type === 'MultiPolygon') return g.coordinates?.length === 1 ? g.coordinates[0] : null
  for (const child of [...(Array.isArray(g.features) ? g.features : []), g.geometry, ...(Array.isArray(g.geometries) ? g.geometries : [])]) {
    const found = findRings(child)
    if (found) return found
  }
  return null
}

/** Longitude and latitude only (a height is dropped), seven decimals (about a centimetre), closed. */
export function tidyPolygon(polygon: Polygon): Polygon {
  const ring: Position[] = []
  for (const [lng, lat] of polygon.coordinates[0]) {
    const point = [round7(lng), round7(lat)]
    const last = ring.at(-1)
    if (!last || last[0] !== point[0] || last[1] !== point[1]) ring.push(point)
  }
  if (ring.length && (ring[0][0] !== ring.at(-1)![0] || ring[0][1] !== ring.at(-1)![1])) ring.push(ring[0])
  return { type: 'Polygon', coordinates: [ring] }
}

/**
 * The plot outline from the text of a GeoJSON or KML file, or null when the file has no single,
 * simple polygon (none at all, several separate shapes, or a shape with holes).
 * The result still has to pass `validateBoundary`.
 */
export async function boundaryFromFile(name: string, text: string): Promise<Polygon | null> {
  try {
    let data: unknown
    if (/\.kml$/i.test(name) || text.trimStart().startsWith('<')) {
      const { kml } = await import('@tmcw/togeojson')
      data = kml(new DOMParser().parseFromString(text, 'text/xml'))
    } else data = JSON.parse(text)
    const rings = findRings(data)
    if (!Array.isArray(rings) || rings.length !== 1 || !Array.isArray(rings[0])) return null
    const ring = rings[0] as unknown[]
    if (!ring.every((p) => Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number')) return null
    return tidyPolygon({ type: 'Polygon', coordinates: [ring as Position[]] })
  } catch {
    return null
  }
}
