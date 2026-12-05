import 'maplibre-gl/dist/maplibre-gl.css'
import type { FeatureCollection, Polygon } from 'geojson'
import { Redo2, Trash2, Undo2 } from 'lucide-react'
import { Map as MapLibre, NavigationControl, setWorkerUrl, type ExpressionSpecification, type GeoJSONSource, type MapGeoJSONFeature } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { env } from '@/env'
import type { Plots } from '@/lib/api'
import type { Bbox } from '@/lib/geo'
import { useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'
import type { DrawController, DrawKind, DrawState } from './draw'

setWorkerUrl(workerUrl)

export interface MapViewProps {
  /** Accessible name of the map. */
  label: string
  /** The area to show. The map fits it again whenever it changes. */
  bbox: Bbox
  /** Search results: clusters when zoomed out, boundaries when zoomed in. */
  plots?: Plots
  /** One boundary, drawn on its own (the plot page). */
  outline?: { polygon: Polygon; approximate?: boolean }
  /** A search area the visitor drew. */
  shape?: Polygon
  highlightId?: string | null
  onHover?: (id: string | null) => void
  onSelect?: (id: string) => void
  onMove?: (bbox: Bbox, byUser: boolean) => void
  /** Fly to a point; change `key` to fly again. */
  flyTo?: { lng: number; lat: number; key: number } | null
  /** Draw a polygon or measure a line. Change `resetKey` to replace what is drawn with `initial`. */
  draw?: {
    kind: DrawKind
    initial?: Polygon | null
    resetKey?: number
    onChange: (state: DrawState) => void
  } | null
  /** Inside a scrolling page: zooming needs Ctrl or two fingers, so the page still scrolls. */
  embedded?: boolean
  className?: string
}

type Camera = { center: [number, number]; zoom: number }
const empty: FeatureCollection = { type: 'FeatureCollection', features: [] }
const styleUrl = (dark: boolean) =>
  env.maptilerKey ? `https://api.maptiler.com/maps/${dark ? 'dataviz-dark' : 'dataviz'}/style.json?key=${env.maptilerKey}` : `https://tiles.openfreemap.org/styles/${dark ? 'dark' : 'positron'}`

function addLayers(map: MapLibre, dark: boolean) {
  const c = dark
    ? {
        line: '#A9CDB3',
        fill: '#A9CDB3',
        accent: '#EB9A78',
        halo: '#101713',
        count: '#12251C',
      }
    : {
        line: '#1E3A2F',
        fill: '#4F7A5B',
        accent: '#C4613B',
        halo: '#FFFFFF',
        count: '#FFFFFF',
      }
  const hover: ExpressionSpecification = ['boolean', ['feature-state', 'hover'], false]
  map.addSource('plots', { type: 'geojson', data: empty, promoteId: 'id' })
  // MapLibre's built-in clustering: fine up to a few thousand listings.
  // Beyond that, move to vector tiles built in the database (ST_AsMVT).
  map.addSource('points', {
    type: 'geojson',
    data: empty,
    promoteId: 'id',
    cluster: true,
    clusterRadius: 44,
    clusterMaxZoom: 11,
  })
  map.addSource('outline', { type: 'geojson', data: empty })
  map.addSource('shape', { type: 'geojson', data: empty })

  for (const source of ['plots', 'outline']) {
    map.addLayer({
      id: `${source}-fill`,
      type: 'fill',
      source,
      paint: {
        'fill-color': ['case', hover, c.accent, c.fill],
        'fill-opacity': 0.28,
      },
    })
    map.addLayer({
      id: `${source}-line`,
      type: 'line',
      source,
      filter: ['!', ['to-boolean', ['get', 'approximate']]],
      paint: {
        'line-color': ['case', hover, c.accent, c.line],
        'line-width': ['case', hover, 3, 1.75],
      },
    })
    // An approximate location is drawn dashed: it is a circle, not the plot.
    map.addLayer({
      id: `${source}-line-approximate`,
      type: 'line',
      source,
      filter: ['to-boolean', ['get', 'approximate']],
      paint: {
        'line-color': ['case', hover, c.accent, c.line],
        'line-width': ['case', hover, 3, 1.75],
        'line-dasharray': [2, 2],
      },
    })
  }
  map.addLayer({
    id: 'shape-line',
    type: 'line',
    source: 'shape',
    paint: {
      'line-color': c.accent,
      'line-width': 2,
      'line-dasharray': [3, 2],
    },
  })
  map.addLayer({
    id: 'clusters',
    type: 'circle',
    source: 'points',
    filter: ['has', 'point_count'],
    paint: {
      'circle-color': c.line,
      'circle-radius': ['step', ['get', 'point_count'], 16, 10, 20, 30, 26],
      'circle-stroke-color': c.halo,
      'circle-stroke-width': 2,
    },
  })
  map.addLayer({
    id: 'cluster-count',
    type: 'symbol',
    source: 'points',
    filter: ['has', 'point_count'],
    layout: {
      'text-field': ['get', 'point_count_abbreviated'],
      'text-font': ['Noto Sans Regular'],
      'text-size': 13,
      'text-allow-overlap': true,
    },
    paint: { 'text-color': c.count },
  })
  map.addLayer({
    id: 'points',
    type: 'circle',
    source: 'points',
    filter: ['!', ['has', 'point_count']],
    paint: {
      'circle-color': c.accent,
      'circle-radius': ['case', hover, 8, 5.5],
      'circle-stroke-color': c.halo,
      'circle-stroke-width': 2,
    },
  })
}

function MapCanvas({
  dark,
  camera,
  label,
  bbox,
  plots,
  outline,
  shape,
  highlightId,
  onHover,
  onSelect,
  onMove,
  flyTo,
  draw,
  embedded,
  className,
}: MapViewProps & { dark: boolean; camera: RefObject<Camera | null> }) {
  const { t } = useTranslation()
  const container = useRef<HTMLDivElement>(null)
  // Set once the style has loaded and the layers exist.
  const [map, setMap] = useState<MapLibre | null>(null)
  const [controller, setController] = useState<DrawController | null>(null)
  const [drawState, setDrawState] = useState<DrawState | null>(null)
  // The newest callbacks, for listeners that are registered once.
  const latest = useRef({
    onHover,
    onSelect,
    onMove,
    drawing: Boolean(draw),
    onDraw: draw?.onChange,
  })
  useEffect(() => {
    latest.current = {
      onHover,
      onSelect,
      onMove,
      drawing: Boolean(draw),
      onDraw: draw?.onChange,
    }
  })

  useEffect(() => {
    const el = container.current!
    // Without WebGL this throws; the boundary in MapGate then says so, and the list still has everything.
    const m = new MapLibre({
      container: el,
      style: styleUrl(dark),
      ...(camera.current ?? { bounds: bbox }),
      attributionControl: { compact: false },
      cooperativeGestures: embedded,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      locale: {
        'Map.Title': label,
        'NavigationControl.ZoomIn': t('map.zoomIn'),
        'NavigationControl.ZoomOut': t('map.zoomOut'),
        'AttributionControl.ToggleAttribution': t('map.attribution'),
        'CooperativeGesturesHandler.WindowsHelpText': t('map.gestureCtrl'),
        'CooperativeGesturesHandler.MacHelpText': t('map.gestureCmd'),
        'CooperativeGesturesHandler.MobileHelpText': t('map.gestureTouch'),
      },
    })
    m.touchZoomRotate.disableRotation()
    m.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    // For the end-to-end tests, which need to turn coordinates into pixels.
    Object.assign(el, { __map: m })

    const idAt = (features?: MapGeoJSONFeature[]) => (features?.[0]?.properties.id as string | undefined) ?? null
    m.on('load', () => {
      addLayers(m, dark)
      for (const layer of ['plots-fill', 'points']) {
        m.on('mousemove', layer, (e) => {
          if (latest.current.drawing) return
          m.getCanvas().style.cursor = 'pointer'
          latest.current.onHover?.(idAt(e.features))
        })
        m.on('mouseleave', layer, () => {
          if (latest.current.drawing) return
          m.getCanvas().style.cursor = ''
          latest.current.onHover?.(null)
        })
        m.on('click', layer, (e) => {
          const id = idAt(e.features)
          if (id && !latest.current.drawing) latest.current.onSelect?.(id)
        })
      }
      m.on('click', 'clusters', (e) => {
        const feature = e.features?.[0]
        if (!feature || feature.geometry.type !== 'Point') return
        const center = feature.geometry.coordinates as [number, number]
        void (m.getSource('points') as GeoJSONSource).getClusterExpansionZoom(feature.properties.cluster_id as number).then((zoom) => m.easeTo({ center, zoom }))
      })
      m.on('mouseenter', 'clusters', () => (m.getCanvas().style.cursor = 'pointer'))
      m.on('mouseleave', 'clusters', () => (m.getCanvas().style.cursor = ''))
      setMap(m)
    })
    const moved = (byUser: boolean) => {
      const b = m.getBounds()
      const box: Bbox = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]
      camera.current = { center: m.getCenter().toArray(), zoom: m.getZoom() }
      el.dataset.bbox = box.map((v) => v.toFixed(7)).join(',')
      latest.current.onMove?.(box, byUser)
    }
    m.on('moveend', (e) => moved(Boolean((e as { originalEvent?: unknown }).originalEvent)))
    m.once('idle', () => moved(false))
    return () => {
      setMap(null)
      m.remove()
    }
    // The map is created once; later changes arrive through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Fit a new area (not the first one: the map was created on it).
  const fitted = useRef(bbox.join())
  useEffect(() => {
    if (!map || fitted.current === bbox.join()) return
    fitted.current = bbox.join()
    map.fitBounds(bbox, { duration: 500 })
  }, [map, bbox])

  useEffect(() => {
    if (!map || !flyTo) return
    map.flyTo({
      center: [flyTo.lng, flyTo.lat],
      zoom: Math.max(map.getZoom(), 14.5),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, flyTo?.key])

  useEffect(() => {
    if (!map) return
    ;(map.getSource('plots') as GeoJSONSource).setData(plots ?? empty)
    ;(map.getSource('points') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: (plots?.features ?? []).map((f) => ({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [f.properties.lng, f.properties.lat],
        },
        properties: { id: f.properties.id },
      })),
    })
  }, [map, plots])

  useEffect(() => {
    if (!map) return
    ;(map.getSource('outline') as GeoJSONSource).setData(
      outline
        ? {
            type: 'Feature',
            geometry: outline.polygon,
            properties: { approximate: Boolean(outline.approximate) },
          }
        : empty,
    )
  }, [map, outline])

  useEffect(() => {
    if (map) (map.getSource('shape') as GeoJSONSource).setData(shape ?? empty)
  }, [map, shape])

  useEffect(() => {
    if (!map || !highlightId) return
    for (const source of ['plots', 'points']) map.setFeatureState({ source, id: highlightId }, { hover: true })
    return () => {
      // The map may already be gone when the theme changed.
      try {
        for (const source of ['plots', 'points']) map.removeFeatureState({ source, id: highlightId })
      } catch {
        // nothing to undo
      }
    }
  }, [map, highlightId, plots])

  // Drawing tools are loaded on demand.
  const kind = draw?.kind
  useEffect(() => {
    if (!map || !kind) return
    let live = true
    let created: DrawController | undefined
    void import('./draw').then(({ createDraw }) => {
      if (!live) return
      created = createDraw(map, kind, draw.initial ?? null, (state) => {
        setDrawState(state)
        latest.current.onDraw?.(state)
      })
      setController(created)
    })
    return () => {
      live = false
      setController(null)
      setDrawState(null)
      try {
        created?.destroy()
      } catch {
        // the map was removed first
      }
    }
    // `draw.initial` is read when the tools start and when `resetKey` changes, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, kind])

  const resetKey = draw?.resetKey
  const lastReset = useRef(resetKey)
  useEffect(() => {
    if (!controller || lastReset.current === resetKey) return
    lastReset.current = resetKey
    controller.set(draw?.initial ?? null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controller, resetKey])

  return (
    <div className={cn('relative isolate overflow-hidden bg-muted', className)}>
      {/* Sized by height, not inset: the map library sets its own position on this element. */}
      <div ref={container} data-map className="size-full" role="region" aria-label={label} />
      {controller && (
        <div className="absolute top-2 left-2 z-10 flex gap-1 rounded-lg border bg-card p-1 shadow-soft" role="toolbar" aria-label={t('map.drawTools')}>
          <Button variant="ghost" size="icon-sm" onClick={controller.undo} disabled={!drawState?.canUndo} aria-label={t('map.undo')} title={t('map.undo')} data-testid="draw-undo">
            <Undo2 />
          </Button>
          <Button variant="ghost" size="icon-sm" onClick={controller.redo} disabled={!drawState?.canRedo} aria-label={t('map.redo')} title={t('map.redo')}>
            <Redo2 />
          </Button>
          <Button variant="ghost" size="icon-sm" onClick={controller.clear} disabled={!drawState?.geometry} aria-label={t('map.delete')} title={t('map.delete')} data-testid="draw-delete">
            <Trash2 />
          </Button>
        </div>
      )}
    </div>
  )
}

/** The interactive map. Imported lazily, so pages without a map never download it. */
export default function MapView(props: MapViewProps) {
  const dark = useTheme() === 'dark'
  // A new basemap style means a new map; the camera is kept so the view does not jump.
  const camera = useRef<Camera | null>(null)
  return <MapCanvas key={String(dark)} dark={dark} camera={camera} {...props} />
}
