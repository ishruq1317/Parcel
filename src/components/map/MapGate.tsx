import { MapPinned } from 'lucide-react'
import { Component, lazy, Suspense, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/lib/auth'
import { acceptExternalMedia, useConsent } from '@/lib/consent'
import { svgProjection } from '@/lib/geo'
import { L } from '@/lib/locale'
import { cn } from '@/lib/utils'
import type { MapViewProps } from './MapView'

// The map library is a separate download, fetched only when a map is really shown.
const MapView = lazy(() => import('./MapView'))

/** Signed-in people asked for the map, so it loads. Visitors get it once they allow "External media". */
export function useMapAllowed() {
  const { session } = useAuth()
  const consent = useConsent('external_media')
  return Boolean(session) || consent
}

/** Plot outlines drawn from our own data: no tiles, no map library, no request to anyone else. */
export function PlotsPicture({ label, bbox, plots, outline, shape, fill, className }: Pick<MapViewProps, 'label' | 'bbox' | 'plots' | 'outline' | 'shape' | 'className'> & { /** Fill the frame, cropping the edges, instead of fitting inside it. */ fill?: boolean }) {
  const width = 800
  const { height, path, point } = svgProjection(bbox, width)
  return (
    <svg viewBox={`0 0 ${width} ${height.toFixed(0)}`} preserveAspectRatio={fill ? 'xMidYMid slice' : 'xMidYMid meet'} className={className} role="img" aria-label={label}>
      <defs>
        <pattern id="still-grid" width="40" height="40" patternUnits="userSpaceOnUse">
          <path d="M40 0H0V40" fill="none" className="stroke-border" strokeWidth="1" />
        </pattern>
      </defs>
      <rect width={width} height={height} fill="url(#still-grid)" />
      {plots?.features.map((f) => {
        const [x, y] = point([f.properties.lng, f.properties.lat])
        return (
          <g key={f.properties.id}>
            <path d={path(f.geometry)} className="fill-moss/30 stroke-primary" strokeWidth="1.5" strokeDasharray={f.properties.approximate ? '4 3' : undefined} />
            <circle cx={x} cy={y} r="4" className="fill-clay stroke-card" strokeWidth="1.5" />
          </g>
        )
      })}
      {outline && <path d={path(outline.polygon)} className="fill-moss/30 stroke-primary" strokeWidth="2.5" strokeDasharray={outline.approximate ? '6 4' : undefined} />}
      {shape && <path d={path(shape)} fill="none" className="stroke-clay" strokeWidth="2" strokeDasharray="6 4" />}
    </svg>
  )
}

/** The still picture with the offer to load the real map. */
function StillMap(props: MapViewProps) {
  const { t } = useTranslation()
  return (
    <div className={cn('relative isolate overflow-hidden bg-muted', props.className)} data-testid="still-map">
      <PlotsPicture {...props} label={`${props.label}. ${t('map.stillAlt')}`} className="absolute inset-0 size-full" />
      <div className="absolute inset-x-3 bottom-3 mx-auto flex max-w-md flex-col items-start gap-2 rounded-xl border bg-card p-3 shadow-soft sm:flex-row sm:items-center">
        <p className="flex-1 text-sm">
          {t('map.stillNotice')}{' '}
          <L to="/cookies" className="font-medium underline underline-offset-4">
            {t('footer.cookiePolicy')}
          </L>
        </p>
        <Button onClick={acceptExternalMedia} data-testid="load-map">
          <MapPinned /> {t('map.load')}
        </Button>
      </div>
    </div>
  )
}

/** A browser without WebGL cannot draw the map. Say so instead of breaking the page. */
class MapBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError = () => ({ failed: true })
  componentDidCatch(error: unknown) {
    console.error(error)
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

/** The map where it may load, the still picture where it may not. */
export function MapGate(props: MapViewProps) {
  const allowed = useMapAllowed()
  const { t } = useTranslation()
  if (!allowed) return <StillMap {...props} />
  return (
    <MapBoundary fallback={<p className={cn('grid place-items-center bg-muted p-6 text-center text-sm text-muted-foreground', props.className)}>{t('map.unavailable')}</p>}>
      <Suspense fallback={<Skeleton className={cn('rounded-none', props.className)} />}>
        <MapView {...props} />
      </Suspense>
    </MapBoundary>
  )
}
