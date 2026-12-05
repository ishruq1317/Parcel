import type { LineString, Polygon } from 'geojson'
import type { Map } from 'maplibre-gl'
import { TerraDraw, TerraDrawLineStringMode, TerraDrawModeUndoRedo, TerraDrawPolygonMode, TerraDrawSelectMode, TerraDrawSessionUndoRedo } from 'terra-draw'
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter'

// Loaded only when someone starts to draw or measure.

export type DrawKind = 'polygon' | 'line'
export interface DrawState {
  geometry: Polygon | LineString | null
  /** False while the shape is still being drawn. */
  finished: boolean
  canUndo: boolean
  canRedo: boolean
}
export interface DrawController {
  /** Replaces whatever is drawn. */
  set(polygon: Polygon | null): void
  undo(): void
  redo(): void
  clear(): void
  destroy(): void
}

const CLAY = '#C4613B'
const MOSS = '#4F7A5B'
const WHITE = '#ffffff'
const editable = { feature: { draggable: true, coordinates: { midpoints: true, draggable: true, deletable: true } } }

/** One shape at a time: draw it, then drag its corners, add corners at the midpoints, undo, or delete. Works by touch. */
export function createDraw(map: Map, kind: DrawKind, initial: Polygon | null, onChange: (state: DrawState) => void): DrawController {
  const mode = kind === 'polygon' ? 'polygon' : 'linestring'
  const type = kind === 'polygon' ? 'Polygon' : 'LineString'
  const draw = new TerraDraw({
    adapter: new TerraDrawMapLibreGLAdapter({ map }),
    modes: [
      new TerraDrawPolygonMode({
        styles: { fillColor: MOSS, fillOpacity: 0.25, outlineColor: CLAY, outlineWidth: 2, closingPointColor: CLAY, closingPointWidth: 6, closingPointOutlineColor: WHITE, closingPointOutlineWidth: 2 },
      }),
      new TerraDrawLineStringMode({
        styles: { lineStringColor: CLAY, lineStringWidth: 3, closingPointColor: CLAY, closingPointWidth: 6, closingPointOutlineColor: WHITE, closingPointOutlineWidth: 2 },
      }),
      new TerraDrawSelectMode({
        flags: { polygon: editable, linestring: editable },
        styles: {
          selectedPolygonColor: MOSS,
          selectedPolygonFillOpacity: 0.25,
          selectedPolygonOutlineColor: CLAY,
          selectedPolygonOutlineWidth: 2,
          selectedLineStringColor: CLAY,
          selectedLineStringWidth: 3,
          selectionPointColor: WHITE,
          selectionPointWidth: 6,
          selectionPointOutlineColor: CLAY,
          selectionPointOutlineWidth: 2,
          midPointColor: CLAY,
          midPointWidth: 4,
          midPointOutlineColor: WHITE,
          midPointOutlineWidth: 1,
        },
      }),
    ],
    undoRedo: { modeLevel: new TerraDrawModeUndoRedo(), sessionLevel: new TerraDrawSessionUndoRedo() },
  })
  draw.start()

  let finished = false
  // While a shape is being replaced, the steps in between (cleared, added, selected) are not reported: only the result is.
  let replacing = false
  const shape = () => draw.getSnapshot().find((f) => f.geometry.type === type && f.properties.mode === mode)
  const report = () =>
    !replacing &&
    onChange({ geometry: (shape()?.geometry as Polygon | LineString | undefined) ?? null, finished: finished && Boolean(shape()), canUndo: draw.canUndo(), canRedo: draw.canRedo() })
  /** After the shape is closed it is edited, not redrawn: there is only ever one. */
  const edit = () => {
    const id = shape()?.id
    if (id === undefined) return
    finished = true
    if (draw.getMode() !== 'select') draw.setMode('select')
    draw.selectFeature(id)
  }
  const set = (polygon: Polygon | null) => {
    replacing = true
    try {
      draw.clear()
      finished = false
      draw.setMode(mode)
      if (polygon) {
        draw.addFeatures([{ type: 'Feature', geometry: polygon, properties: { mode } }])
        edit()
      }
    } finally {
      replacing = false
    }
    report()
  }

  draw.on('finish', () => {
    edit()
    report()
  })
  draw.on('change', report)
  draw.on('history', () => {
    // Undoing past the closing click goes back to drawing.
    if (!shape()) {
      finished = false
      if (draw.getMode() !== mode) draw.setMode(mode)
    }
    report()
  })
  set(initial)

  return {
    set,
    undo: () => void draw.undo(),
    redo: () => void draw.redo(),
    clear: () => set(null),
    destroy: () => draw.stop(),
  }
}
